import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';

const tempUserDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ghost-writer-prompt-test-'));

vi.mock('electron', () => ({
    app: {
        getPath: (name: string) => (name === 'userData' ? tempUserDataDir : os.tmpdir()),
    },
    safeStorage: {
        isEncryptionAvailable: () => false,
        encryptString: (value: string) => Buffer.from(value, 'utf8'),
        decryptString: (value: Buffer) => value.toString('utf8'),
    },
}));

import { buildPromptForMode, getDefaultPromptSettings } from '../../electron/llm/promptRegistry';
import {
    GEMINI_FLASH_MODEL,
    GEMINI_PRO_MODEL,
    GROQ_FOLLOWUP_EMAIL_PROMPT,
    UNIVERSAL_WHAT_TO_ANSWER_PROMPT,
} from '../../electron/llm/prompts/index';
import { postProcessForInterview } from '../../electron/llm/postProcessor';
import {
    buildGroundingRetryInstruction,
    buildInterviewGroundingProfile,
    validateInterviewAnswerGrounding,
} from '../../electron/llm/InterviewGrounding';
import { InterviewCopilot } from '../../electron/llm/services/InterviewCopilot';
import { ContextDocumentManager } from '../../electron/services/ContextDocumentManager';
import type { LLMHelper } from '../../electron/LLMHelper';

afterAll(() => {
    try {
        fs.rmSync(tempUserDataDir, { recursive: true, force: true });
    } catch {
        // Ignore Windows SQLite file lock held by singleton DatabaseManager in worker exit.
    }
});

describe('prompt generalization and grounding', () => {
    it('strips Oracle Health and personal-stack hardcoding from built interview prompts', () => {
        const settings = getDefaultPromptSettings();
        const whatToAnswerPrompt = buildPromptForMode({
            mode: 'whatToAnswer',
            settings,
            resumeText: 'Frontend Engineer building accessible TypeScript design systems.',
            jdText: 'Looking for a Product-minded Frontend Engineer skilled in React and Figma.',
            projectKnowledge: '',
            agendaText: '',
            sessionMode: 'interview',
        });
        const answerPrompt = buildPromptForMode({
            mode: 'answer',
            settings,
            resumeText: 'Junior Financial Analyst experienced in Excel and SQL.',
            jdText: 'Financial Analyst supporting SaaS revenue forecasting.',
            projectKnowledge: '',
            agendaText: '',
            sessionMode: 'interview',
        });

        for (const prompt of [whatToAnswerPrompt, answerPrompt]) {
            expect(prompt).not.toMatch(/Oracle Health/i);
            expect(prompt).not.toMatch(/\bFHIR\b/);
            expect(prompt).not.toMatch(/ICD-10/);
            expect(prompt).not.toMatch(/Own without Ego/);
            expect(prompt).not.toMatch(/Put Customers First/);
            expect(prompt).not.toMatch(/\bCP-DP\b/);
            expect(prompt).not.toMatch(/Databricks Model Serving/);
            expect(prompt).not.toMatch(/Pythonic Solution/);
            expect(prompt).not.toMatch(/senior\/staff engineer/i);
        }

        expect(whatToAnswerPrompt).not.toContain('Use bullet points and short sentences');
        expect(whatToAnswerPrompt).toContain('<user_context>');
    });

    it('exports real prompts and model constants from prompts/index.ts', () => {
        expect(GEMINI_PRO_MODEL).toBe('gemini-1.5-pro');
        expect(GEMINI_FLASH_MODEL).toBe('gemini-1.5-flash');
        expect(GROQ_FOLLOWUP_EMAIL_PROMPT).toContain('90-130 words');
        expect(UNIVERSAL_WHAT_TO_ANSWER_PROMPT.length).toBeGreaterThan(500);
        expect(UNIVERSAL_WHAT_TO_ANSWER_PROMPT).not.toBe('You are an expert Ghost Writer interview copilot...');
    });

    it('enforces dynamic JD-only tool boundaries across domains without hardcoded ML lists', () => {
        const infraProfile = buildInterviewGroundingProfile({
            transcript: '[INTERVIEWER]: Have you used Terraform?',
            currentQuestion: 'Have you used Terraform?',
            intent: 'platform_tooling',
            resumeText: 'Managed Docker containers and GitHub Actions pipelines.',
            jdText: 'Requires Kubernetes and Terraform infrastructure provisioning.',
            projectKnowledge: '',
        });

        expect(infraProfile.unsupportedJdTerms).toContain('Terraform');
        expect(infraProfile.unsupportedJdTerms).toContain('Kubernetes');

        const overclaimingValidation = validateInterviewAnswerGrounding(
            'I used Terraform to provision all of our multi-region infrastructure.',
            infraProfile
        );
        expect(overclaimingValidation.valid).toBe(false);

        const retryInstruction = buildGroundingRetryInstruction(infraProfile, overclaimingValidation);
        expect(retryInstruction).toContain('Terraform');
        expect(retryInstruction).not.toContain('Databricks Model Serving, ChromaDB, LangChain, or LangGraph');

        const designProfile = buildInterviewGroundingProfile({
            transcript: '[INTERVIEWER]: Tell me about your design tooling experience.',
            currentQuestion: 'Tell me about your design tooling experience.',
            intent: 'platform_tooling',
            resumeText: 'Created user flows and prototypes in Figma.',
            jdText: 'Must know Figma and Storybook.',
            projectKnowledge: '',
        });
        expect(
            validateInterviewAnswerGrounding(
                'I used Figma to build reusable design tokens for our product team.',
                designProfile
            ).valid
        ).toBe(true);
    });

    it('strips coaching labels and source disclosure trailers in postProcessForInterview', () => {
        const cleaned = postProcessForInterview(
            '**Say this:** I reduced checkout latency by 35% by caching repeat queries.\n__SOURCES__: [Resume, Job Description]',
            'behavioral',
            []
        );
        expect(cleaned).toBe('I reduced checkout latency by 35% by caching repeat queries.');
    });

    it('streams chunks live when no experience conflict exists and includes resume/JD context', async () => {
        const contextManager = ContextDocumentManager.getInstance();
        await contextManager.saveResumeText('Built Rust and TypeScript desktop tools at BetaCorp.');
        await contextManager.saveJDText('Seeking a Systems Engineer with Rust and C++ skills.');
        await contextManager.saveProjectKnowledgeText('Developed an audio capture pipeline.');

        let capturedSystemPrompt = '';
        const fakeLlmHelper = {
            streamChat: (payload: { systemPrompt?: string }) => {
                capturedSystemPrompt = payload.systemPrompt || '';
                async function* gen(): AsyncGenerator<string> {
                    yield 'I built ';
                    yield 'desktop tools at BetaCorp.';
                }
                return gen();
            },
            getCurrentModel: () => 'qwen3.5:9b',
            getCurrentProvider: () => 'ollama',
        } as unknown as LLMHelper;

        const copilot = new InterviewCopilot(fakeLlmHelper);
        const chunks: string[] = [];
        for await (const chunk of copilot.generateAnswerStream(
            '[INTERVIEWER]: Tell me about your background.'
        )) {
            chunks.push(chunk);
        }

        expect(chunks).toEqual(['I built ', 'desktop tools at BetaCorp.']);
        expect(capturedSystemPrompt).toContain('BetaCorp');
        expect(capturedSystemPrompt).toContain('Rust and C++');
        expect(capturedSystemPrompt).toContain('audio capture pipeline');
    });
});
