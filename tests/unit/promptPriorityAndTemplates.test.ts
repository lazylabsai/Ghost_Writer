import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const tempUserDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ghost-writer-prompt-priority-'));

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

import { buildPromptForMode, getDefaultPromptSettings } from '../../electron/llm/promptRegistry';
import { classifyIntent } from '../../electron/llm/IntentClassifier';
import { getAnswerShapeGuidance } from '../../electron/llm/answerShapeGuidance';
import { MeetingSummarizer } from '../../electron/llm/services/MeetingSummarizer';
import { CredentialsManager } from '../../electron/services/CredentialsManager';
import type { LLMHelper } from '../../electron/LLMHelper';

afterAll(() => {
    try {
        fs.rmSync(tempUserDataDir, { recursive: true, force: true });
    } catch {
        // Ignore cleanup errors on exit.
    }
});

beforeEach(() => {
    CredentialsManager.getInstance().init();
});

describe('prompt priority, system design triggers, and meeting summary templates', () => {
    it('gives explicit priority to user extra instructions over default intent shapes', () => {
        const settings = getDefaultPromptSettings();
        settings.whatToAnswer.extraInstructions = 'Always reply in 2 crisp bullet points max.';

        const prompt = buildPromptForMode({
            mode: 'whatToAnswer',
            settings,
            resumeText: 'Backend engineer',
            jdText: 'Distributed systems role',
            sessionMode: 'interview',
        });

        expect(prompt).toContain('<user_extra_instructions>');
        expect(prompt).toContain('higher priority than default length, tone, or answer-shape guidance');
        expect(prompt).toContain('Always reply in 2 crisp bullet points max.');
    });

    it('classifies open-ended architecture prompts as system_design and enables the 6-step shape', () => {
        const whatsapp = classifyIntent('How would you design WhatsApp?', '[INTERVIEWER]: How would you design WhatsApp?', 0);
        const rateLimiter = classifyIntent('Design a Redis-backed rate limiter', '[INTERVIEWER]: Design a Redis-backed rate limiter', 0);

        expect(whatsapp.intent).toBe('system_design');
        expect(rateLimiter.intent).toBe('system_design');

        const shape = getAnswerShapeGuidance('system_design');
        expect(shape).toContain('Design WhatsApp');
        expect(shape).toContain('### Step 1: Requirements Clarification');
        expect(shape).toContain('### Step 6: Bottlenecks & Monitoring');
        expect(shape).not.toContain('If and ONLY if');
    });

    it('wires templates, custom recap instructions, and human scratchpad notes into MeetingSummarizer', async () => {
        const creds = CredentialsManager.getInstance();
        creds.updateGlobalInstructions('meeting', 'Always mention team ownership clearly.');
        creds.updatePromptSetting('recap', {
            extraInstructions: 'Highlight P0 deadlines prominently.',
        });

        let capturedSystemPrompt = '';
        const fakeLlmHelper = {
            chat: async (payload: { systemPrompt: string }) => {
                capturedSystemPrompt = payload.systemPrompt;
                return JSON.stringify({
                    context: 'Reviewed API latency and migration budget with Sam.',
                    actionItems: ['Sam to cut P0 tail latency by Friday'],
                    decisions: ['Keep SQLite local cache; cap GPU spend at $4,500'],
                });
            },
            cleanJsonResponse: (text: string) => text,
        } as unknown as LLMHelper;

        const summarizer = new MeetingSummarizer(fakeLlmHelper);
        const result = await summarizer.summarize(
            [
                { speaker: 'user', text: 'Let us review the caching architecture.', timestamp: 1000, final: true },
                { speaker: 'interviewer', text: 'Sam will own the latency fix.', timestamp: 2000, final: true },
            ],
            {
                sessionMode: 'meeting',
                templateId: 'tech_review',
                userNotes: 'budget cap $4,500\nSam owns p99 latency',
            }
        );

        expect(result).not.toBeNull();
        expect(result?.templateId).toBe('tech_review');
        expect(result?.actionItemsTitle).toBe('Engineering Action Items');
        expect(result?.keyPointsTitle).toBe('Architecture Decisions & Trade-Offs');
        expect(capturedSystemPrompt).toContain('SELECTED NOTE TEMPLATE: Architecture & Tech Review');
        expect(capturedSystemPrompt).toContain('<human_scratchpad_notes>');
        expect(capturedSystemPrompt).toContain('budget cap $4,500');
        expect(capturedSystemPrompt).toContain('<user_custom_summary_instructions>');
        expect(capturedSystemPrompt).toContain('Always mention team ownership clearly.');
        expect(capturedSystemPrompt).toContain('Highlight P0 deadlines prominently.');
    });
});
