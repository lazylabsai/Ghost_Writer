import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const tempUserDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ghost-writer-rag-test-'));

vi.mock('electron', () => ({
    app: {
        getPath: (name: string) => (name === 'userData' ? tempUserDataDir : os.tmpdir()),
    },
    safeStorage: {
        isEncryptionAvailable: () => true,
        encryptString: (value: string) => Buffer.from(value, 'utf8'),
        decryptString: (value: Buffer) => value.toString('utf8'),
    },
}));

const TEST_EMBEDDING: number[] = Array.from({ length: 384 }, (_, idx) => (idx === 0 ? 1 : 0));

vi.mock('../../electron/rag/LocalEmbeddingManager', () => ({
    LocalEmbeddingManager: {
        getInstance: () => ({
            isReady: () => true,
            initialize: async () => undefined,
            getEmbedding: async () => TEST_EMBEDDING,
        }),
    },
}));

import { migrateDatabase } from '../../electron/db/migrations/DatabaseMigrator';
import { VectorStore } from '../../electron/rag/VectorStore';
import { EmbeddingPipeline } from '../../electron/rag/EmbeddingPipeline';
import { RAGRetriever } from '../../electron/rag/RAGRetriever';
import { RAGManager } from '../../electron/rag/RAGManager';
import { MeetingCopilot } from '../../electron/llm/services/MeetingCopilot';
import { CredentialsManager } from '../../electron/services/CredentialsManager';
import { ContextDocumentManager } from '../../electron/services/ContextDocumentManager';
import type { LLMHelper } from '../../electron/LLMHelper';

function createTestDb(): Database.Database {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    migrateDatabase(db, ':memory:', {
        info: () => undefined,
        error: () => undefined,
    });
    return db;
}

function seedMeetingWithChunks(
    db: Database.Database,
    vectorStore: VectorStore,
    params: { id: string; title: string; date: string; text: string; embedding: number[] }
): void {
    db.prepare(`
        INSERT INTO meetings (id, title, start_time, duration_ms, created_at)
        VALUES (?, ?, ?, ?, ?)
    `).run(params.id, params.title, Date.now() - 3600_000, 120_000, params.date);

    const ids = vectorStore.saveChunks([
        {
            meetingId: params.id,
            chunkIndex: 0,
            speaker: 'user',
            startMs: Date.now() - 3600_000,
            endMs: Date.now() - 3500_000,
            text: params.text,
            tokenCount: 16,
        },
    ]);

    if (ids[0]) {
        vectorStore.storeEmbedding(ids[0], params.embedding);
    }
}

afterAll(() => {
    try {
        fs.rmSync(tempUserDataDir, { recursive: true, force: true });
    } catch {
        // Ignore cleanup errors on exit.
    }
});

beforeEach(() => {
    CredentialsManager.getInstance().init();
    CredentialsManager.getInstance().setLiveCrossMeetingMemoryEnabled(true);
});

describe('provider-agnostic RAG and live cross-meeting memory', () => {
    it('routes queryMeeting and queryGlobal through streamChat instead of streamChatWithGemini', async () => {
        const db = createTestDb();
        try {
            const vectorStore = new VectorStore(db);
            seedMeetingWithChunks(db, vectorStore, {
                id: 'm-1',
                title: 'Architecture Sync',
                date: '2026-12-10T10:00:00.000Z',
                text: 'We decided to keep SQLite local and use Qwen via Ollama.',
                embedding: TEST_EMBEDDING,
            });

            const ragManager = new RAGManager({ db });
            const streamChatCalls: string[] = [];
            const geminiCalls: string[] = [];

            const fakeLlmHelper = {
                streamChat: (payload: { message: string }) => {
                    streamChatCalls.push(payload.message);
                    async function* gen(): AsyncGenerator<string> {
                        yield 'Provider-agnostic answer';
                    }
                    return gen();
                },
                streamChatWithGemini: (payload: { message: string }) => {
                    geminiCalls.push(payload.message);
                    async function* gen(): AsyncGenerator<string> {
                        yield 'Should not be called';
                    }
                    return gen();
                },
            } as unknown as LLMHelper;

            ragManager.setLLMHelper(fakeLlmHelper);

            const meetingChunks: string[] = [];
            for await (const chunk of ragManager.queryMeeting('m-1', 'What did we decide?')) {
                meetingChunks.push(chunk);
            }

            const globalChunks: string[] = [];
            for await (const chunk of ragManager.queryGlobal('What did we decide across meetings?')) {
                globalChunks.push(chunk);
            }

            expect(meetingChunks.join('')).toBe('Provider-agnostic answer');
            expect(globalChunks.join('')).toBe('Provider-agnostic answer');
            expect(streamChatCalls).toHaveLength(2);
            expect(geminiCalls).toHaveLength(0);
        } finally {
            db.close();
        }
    });

    it('excludes active meeting and formats meeting headers in retrieveGlobal and retrieveLiveMeetingMemory', async () => {
        const db = createTestDb();
        try {
            const vectorStore = new VectorStore(db);
            const pipeline = new EmbeddingPipeline(db, vectorStore);
            const retriever = new RAGRetriever(vectorStore, pipeline);

            seedMeetingWithChunks(db, vectorStore, {
                id: 'past-1',
                title: 'Q1 Budget Planning',
                date: '2026-12-01T15:30:00.000Z',
                text: 'We capped cloud GPU spend at $4,500 per month.',
                embedding: TEST_EMBEDDING,
            });
            seedMeetingWithChunks(db, vectorStore, {
                id: 'current-1',
                title: 'Current Sync',
                date: '2026-12-13T12:00:00.000Z',
                text: 'Checking current call budget numbers.',
                embedding: TEST_EMBEDDING,
            });

            const globalResult = await retriever.retrieveGlobal('cloud GPU spend budget', {
                excludeMeetingId: 'current-1',
                formatMeetingHeader: (id) => `[Custom Header ${id}]`,
            });

            expect(globalResult.meetingIds).toEqual(['past-1']);
            expect(globalResult.formattedContext).toContain('[Custom Header past-1]');
            expect(globalResult.formattedContext).not.toContain('current-1');

            const ragManager = new RAGManager({ db });
            const liveMemory = await ragManager.retrieveLiveMeetingMemory('What was our GPU budget cap?', {
                excludeMeetingId: 'current-1',
            });

            expect(liveMemory.chunkCount).toBe(1);
            expect(liveMemory.meetingTitles).toEqual(['Q1 Budget Planning']);
            expect(liveMemory.formattedContext).toContain('[Past Meeting: "Q1 Budget Planning" (2026-12-01)]');
            expect(liveMemory.formattedContext).toContain('$4,500');
        } finally {
            db.close();
        }
    });

    it('injects past_meetings_memory in MeetingCopilot, respects toggle, and handles provider errors gracefully', async () => {
        const contextManager = ContextDocumentManager.getInstance();
        await contextManager.saveProjectKnowledgeText('Ghost Writer desktop app');
        await contextManager.saveAgendaText('Review latency and budget');

        let lastMessageSent = '';
        const fakeLlmHelper = {
            streamChat: (payload: { message: string }) => {
                lastMessageSent = payload.message;
                async function* gen(): AsyncGenerator<string> {
                    yield 'In our Q1 Budget Planning meeting, we set the cap to $4,500.';
                }
                return gen();
            },
            getCurrentModel: () => 'llama3.2',
            getCurrentProvider: () => 'ollama',
        } as unknown as LLMHelper;

        const copilot = new MeetingCopilot(fakeLlmHelper);
        copilot.setPastMeetingMemoryProvider(async (_query, excludeId) => {
            expect(excludeId).toBe('active-session');
            return {
                formattedContext: '[Past Meeting: "Q1 Budget Planning" (2026-12-01)]\nCapped spend at $4,500.',
                meetingTitles: ['Q1 Budget Planning'],
            };
        });

        const chunks: string[] = [];
        for await (const chunk of copilot.generateAnswerStream(
            '[OTHER]: What budget cap did we agree on last week?',
            undefined,
            undefined,
            undefined,
            undefined,
            'active-session'
        )) {
            chunks.push(chunk);
        }

        expect(chunks.join('')).toContain('$4,500');
        expect(lastMessageSent).toContain('<past_meetings_memory>');
        expect(lastMessageSent).toContain('Q1 Budget Planning');

        // Disabled toggle skips memory injection
        CredentialsManager.getInstance().setLiveCrossMeetingMemoryEnabled(false);
        for await (const _chunk of copilot.generateAnswerStream(
            '[OTHER]: What budget cap did we agree on last week?',
            undefined,
            undefined,
            undefined,
            undefined,
            'active-session'
        )) {
            // drain
        }
        expect(lastMessageSent).not.toContain('<past_meetings_memory>');

        // Provider error degrades safely without aborting live answer
        CredentialsManager.getInstance().setLiveCrossMeetingMemoryEnabled(true);
        copilot.setPastMeetingMemoryProvider(async () => {
            throw new Error('Vector store busy');
        });
        const fallbackChunks: string[] = [];
        for await (const chunk of copilot.generateAnswerStream('[OTHER]: Any blockers on latency?')) {
            fallbackChunks.push(chunk);
        }
        expect(fallbackChunks.length).toBeGreaterThan(0);
        expect(lastMessageSent).not.toContain('<past_meetings_memory>');
    });
});
