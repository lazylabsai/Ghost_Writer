// electron/rag/RAGManager.ts
// Central orchestrator for RAG pipeline
// Coordinates preprocessing, chunking, embedding, and retrieval

import Database from 'better-sqlite3';
import { LLMHelper } from '../LLMHelper';
import { preprocessTranscript, RawSegment } from './TranscriptPreprocessor';
import { chunkTranscript } from './SemanticChunker';
import { VectorStore } from './VectorStore';
import { EmbeddingPipeline } from './EmbeddingPipeline';
import { RAGRetriever } from './RAGRetriever';
import { buildRAGPrompt, NO_GLOBAL_CONTEXT_FALLBACK } from './prompts';
import { logger } from '../utils/logger';
const log = logger.createChild('RAGManager');

export interface RAGManagerConfig {
    db: Database.Database;
}

/**
 * RAGManager - Central orchestrator for RAG operations
 * 
 * Lifecycle:
 * 1. Initialize with database and API key
 * 2. When meeting ends: processMeeting() -> chunks + queue embeddings
 * 3. When user queries: query() -> retrieve + stream response
 */
export class RAGManager {
    private db: Database.Database;
    private vectorStore: VectorStore;
    private embeddingPipeline: EmbeddingPipeline;
    private retriever: RAGRetriever;
    private llmHelper: LLMHelper | null = null;

    constructor(config: RAGManagerConfig) {
        this.db = config.db;
        this.vectorStore = new VectorStore(config.db);
        this.embeddingPipeline = new EmbeddingPipeline(config.db, this.vectorStore);
        this.retriever = new RAGRetriever(this.vectorStore, this.embeddingPipeline);

        // Auto-initialize local embeddings (zero-config)
        this.embeddingPipeline.initialize();
    }

    /**
     * Set LLM helper for generating responses
     */
    setLLMHelper(llmHelper: LLMHelper): void {
        this.llmHelper = llmHelper;
    }

    /**
     * Initialize embedding pipeline
     */
    initializeEmbeddings(): void {
        this.embeddingPipeline.initialize();
    }

    /**
     * Check if RAG is ready for queries
     */
    isReady(): boolean {
        return this.embeddingPipeline.isReady() && this.llmHelper !== null;
    }

    /**
     * Process a meeting after it ends
     * Creates chunks and queues them for embedding
     */
    async processMeeting(
        meetingId: string,
        transcript: RawSegment[],
        summary?: string
    ): Promise<{ chunkCount: number }> {

        // 1. Preprocess transcript
        const cleaned = preprocessTranscript(transcript);

        // 2. Chunk the transcript
        const chunks = chunkTranscript(meetingId, cleaned);

        if (chunks.length === 0) {
            log.info(`No chunks to save for meeting ${meetingId}`);
            return { chunkCount: 0 };
        }

        // 3. Save chunks to database
        this.vectorStore.saveChunks(chunks);

        // 4. Save summary if provided
        if (summary) {
            this.vectorStore.saveSummary(meetingId, summary);
        }

        // 5. Queue for embedding (background processing)
        if (this.embeddingPipeline.isReady()) {
            await this.embeddingPipeline.queueMeeting(meetingId);
        } else {
            log.info(`Embeddings not ready, chunks saved without embeddings`);
        }

        return { chunkCount: chunks.length };
    }

    /**
     * Query meeting with RAG
     * Returns streaming generator for response
     */
    async *queryMeeting(
        meetingId: string,
        query: string,
        abortSignal?: AbortSignal
    ): AsyncGenerator<string, void, unknown> {
        if (!this.llmHelper) {
            throw new Error('LLM helper not initialized');
        }

        // Check if meeting has embeddings
        const hasEmbeddings = this.vectorStore.hasEmbeddings(meetingId);

        if (!hasEmbeddings) {
            // Fallback: no embeddings available yet - trigger wrapper fallback
            throw new Error('NO_MEETING_EMBEDDINGS');
        }

        // Retrieve relevant context
        const context = await this.retriever.retrieve(query, { meetingId });

        if (context.chunks.length === 0) {
            // No context relevant to query - trigger wrapper fallback to use context window
            throw new Error('NO_RELEVANT_CONTEXT_FOUND');
        }

        // Build prompt with intent hint
        const prompt = buildRAGPrompt(query, context.formattedContext, 'meeting', context.intent);

        // Stream response (provider-agnostic)
        const stream = this.llmHelper.streamChat({
            message: query,
            context: context.formattedContext,
            systemPrompt: prompt,
            signal: abortSignal,
        });

        for await (const chunk of stream) {
            if (abortSignal?.aborted) break;
            yield chunk;
        }
    }

    /**
     * Query across all meetings (global search)
     */
    async *queryGlobal(
        query: string,
        abortSignal?: AbortSignal
    ): AsyncGenerator<string, void, unknown> {
        if (!this.llmHelper) {
            throw new Error('LLM helper not initialized');
        }

        // Retrieve from all meetings
        const context = await this.retriever.retrieveGlobal(query);

        if (context.chunks.length === 0) {
            yield NO_GLOBAL_CONTEXT_FALLBACK;
            return;
        }

        // Build prompt with intent hint
        const prompt = buildRAGPrompt(query, context.formattedContext, 'global', context.intent);

        // Stream response (provider-agnostic)
        const stream = this.llmHelper.streamChat({
            message: query,
            context: context.formattedContext,
            systemPrompt: prompt,
            signal: abortSignal,
        });

        for await (const chunk of stream) {
            if (abortSignal?.aborted) break;
            yield chunk;
        }
    }

    /**
     * Smart query - auto-detects scope
     */
    async *query(
        query: string,
        currentMeetingId?: string,
        abortSignal?: AbortSignal
    ): AsyncGenerator<string, void, unknown> {
        const scope = this.retriever.detectScope(query, currentMeetingId);

        if (scope === 'meeting' && currentMeetingId) {
            yield* this.queryMeeting(currentMeetingId, query, abortSignal);
        } else {
            yield* this.queryGlobal(query, abortSignal);
        }
    }

    /**
     * Retrieve lightweight cross-meeting memory snippets for live calls within a strict latency budget.
     */
    async retrieveLiveMeetingMemory(
        query: string,
        options: {
            excludeMeetingId?: string;
            maxTokens?: number;
            topK?: number;
            timeoutMs?: number;
        } = {}
    ): Promise<{ formattedContext: string; meetingTitles: string[]; chunkCount: number }> {
        const emptyResult: { formattedContext: string; meetingTitles: string[]; chunkCount: number } = {
            formattedContext: '',
            meetingTitles: [],
            chunkCount: 0,
        };
        const trimmedQuery = query.trim();
        if (!this.embeddingPipeline.isReady() || trimmedQuery.length < 6) {
            return emptyResult;
        }

        const timeoutMs = options.timeoutMs ?? 450;
        const metadataCache = new Map<string, { title: string; dateLabel: string }>();

        const lookupMeetingMeta = (meetingId: string): { title: string; dateLabel: string } => {
            const cached = metadataCache.get(meetingId);
            if (cached) return cached;

            let title = 'Previous Meeting';
            let dateLabel = '';
            try {
                const row = this.db
                    .prepare('SELECT id, title, created_at FROM meetings WHERE id = ?')
                    .get(meetingId) as { id: string; title?: string | null; created_at?: string | null } | undefined;
                if (row?.title?.trim()) {
                    title = row.title.trim();
                }
                if (row?.created_at) {
                    const parsedDate = new Date(row.created_at);
                    if (!Number.isNaN(parsedDate.getTime())) {
                        dateLabel = parsedDate.toISOString().slice(0, 10);
                    }
                }
            } catch (error) {
                log.warn('Failed to look up meeting metadata for live memory header:', error);
            }

            const resolved = { title, dateLabel };
            metadataCache.set(meetingId, resolved);
            return resolved;
        };

        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            const retrievalPromise = this.retriever.retrieveGlobal(trimmedQuery, {
                excludeMeetingId: options.excludeMeetingId,
                maxTokens: options.maxTokens ?? 700,
                topK: options.topK ?? 4,
                minSimilarity: 0.35,
                formatMeetingHeader: (meetingId) => {
                    const meta = lookupMeetingMeta(meetingId);
                    return meta.dateLabel
                        ? `[Past Meeting: "${meta.title}" (${meta.dateLabel})]`
                        : `[Past Meeting: "${meta.title}"]`;
                },
            });

            const timeoutPromise = new Promise<null>((resolve) => {
                timer = setTimeout(() => resolve(null), timeoutMs);
            });

            const context = await Promise.race([retrievalPromise, timeoutPromise]);
            if (!context || context.chunks.length === 0 || !context.formattedContext.trim()) {
                return emptyResult;
            }

            const meetingTitles = [...new Set(context.meetingIds.map((id) => lookupMeetingMeta(id).title))];
            return {
                formattedContext: context.formattedContext,
                meetingTitles,
                chunkCount: context.chunks.length,
            };
        } catch (error) {
            log.warn('Live cross-meeting memory retrieval failed gracefully:', error);
            return emptyResult;
        } finally {
            if (timer) {
                clearTimeout(timer);
            }
        }
    }

    /**
     * Get embedding queue status
     */
    getQueueStatus(): { pending: number; processing: number; completed: number; failed: number } {
        return this.embeddingPipeline.getQueueStatus();
    }

    /**
     * Retry pending embeddings
     */
    async retryPendingEmbeddings(): Promise<void> {
        await this.embeddingPipeline.processQueue();
    }

    /**
     * Check if a meeting has been processed for RAG
     */
    isMeetingProcessed(meetingId: string): boolean {
        return this.vectorStore.hasEmbeddings(meetingId);
    }

    /**
     * Delete RAG data for a meeting
     */
    deleteMeetingData(meetingId: string): void {
        this.vectorStore.deleteChunksForMeeting(meetingId);
    }

    /**
     * Manually trigger processing for a meeting
     * Useful for demo meetings or reprocessing failed ones
     */
    async reprocessMeeting(meetingId: string): Promise<void> {

        // delete existing RAG data first to avoid duplicates
        this.deleteMeetingData(meetingId);

        // Fetch meeting details from DB
        const { DatabaseManager } = require('../db/DatabaseManager');
        const meeting = DatabaseManager.getInstance().getMeetingDetails(meetingId);

        if (!meeting) {
            log.error(`Meeting ${meetingId} not found for reprocessing`);
            return;
        }

        if (!meeting.transcript || meeting.transcript.length === 0) {
            log.info(`Meeting ${meetingId} has no transcript, skipping`);
            return;
        }

        // Convert to RawSegment format
        const segments = meeting.transcript.map((t: { speaker: string; text: string; timestamp: number }) => ({
            speaker: t.speaker,
            text: t.text,
            timestamp: t.timestamp
        }));

        // Get summary if available
        let summary: string | undefined;
        if (meeting.detailedSummary) {
            summary = [
                ...(meeting.detailedSummary.overview ? [meeting.detailedSummary.overview] : []),
                ...(meeting.detailedSummary.keyPoints || []),
                ...(meeting.detailedSummary.actionItems || []).map((a: string) => `Action: ${a}`)
            ].join('. ');
        } else if (meeting.summary) {
            summary = meeting.summary;
        }

        await this.processMeeting(meetingId, segments, summary);
    }

    /**
     * Ensure demo meeting is processed
     * Checks if demo meeting exists but has no chunks, then processes it
     */
    async ensureDemoMeetingProcessed(): Promise<void> {
        const demoId = 'demo-meeting'; // Corrected ID to match DatabaseManager

        // Check if demo meeting exists in DB
        const { DatabaseManager } = require('../db/DatabaseManager');
        const meeting = DatabaseManager.getInstance().getMeetingDetails(demoId);

        if (!meeting) {
            // console.log('[RAGManager] Demo meeting not found in DB, skipping RAG processing');
            return;
        }

        // Check if already processed (has embeddings)
        if (this.isMeetingProcessed(demoId)) {
            // console.log('[RAGManager] Demo meeting already processed');
            return;
        }

        // Double check queue to avoid double-queueing
        this.getQueueStatus();
        // This is a naive check (checks total pending), but good enough for now. 
        // Ideally we check if *this* meeting is in queue. 
        // For now, relies on isMeetingProcessed check mostly.

        // console.log('[RAGManager] Demo meeting found but not processed. Processing now...');
        await this.reprocessMeeting(demoId);
    }

    /**
     * Backfill recent saved sessions so global memory search covers older meetings/interviews.
     * Runs in the background and skips meetings that already have embeddings.
     */
    async processUnindexedRecentMeetings(limit: number = 100): Promise<{ processed: number; skipped: number }> {
        if (!this.embeddingPipeline.isReady()) {
            log.info('Embeddings not ready; skipping recent meeting backfill for now');
            return { processed: 0, skipped: 0 };
        }

        const { DatabaseManager } = require('../db/DatabaseManager');
        const meetings = DatabaseManager.getInstance().getRecentMeetings(limit);
        let processed = 0;
        let skipped = 0;

        for (const meeting of meetings) {
            if (this.isMeetingProcessed(meeting.id)) {
                skipped += 1;
                continue;
            }

            await this.reprocessMeeting(meeting.id);
            processed += 1;
        }

        return { processed, skipped };
    }

    /**
     * Cleanup stale queue items for meetings that no longer exist
     */
    public cleanupStaleQueueItems(): void {
        try {
            const info = this.db.prepare(`
                DELETE FROM embedding_queue 
                WHERE meeting_id NOT IN (SELECT id FROM meetings)
            `).run();
            if (info.changes > 0) {
                // console.log(`[RAGManager] Cleaned up ${info.changes} stale queue items`);
            }
        } catch (error) {
            log.error('Failed to cleanup stale queue items:', error);
        }
    }
}
