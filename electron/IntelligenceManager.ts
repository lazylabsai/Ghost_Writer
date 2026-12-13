// IntelligenceManager.ts
// Central orchestrator for the 5-mode intelligence layer
// Uses mode-specific LLMs for Ghost Writer-style interview copilot

import { EventEmitter } from 'events';
import { LLMHelper } from './LLMHelper';
import fs from 'fs';
import path from 'path';
import { logger, ModuleLogger } from './utils/logger';
import { AnalyticsManager } from './services/AnalyticsManager';
import type {
    AnswerRequest,
    AnswerStreamEvent,
    AudioSource,
    SpeakerRole,
} from '../shared/meetingTypes';
import { validateSpeakableAnswer } from '../shared/answerValidation';

export interface TranscriptSegment {
    marker?: string;
    segmentId?: string;
    speaker: SpeakerRole | 'assistant' | string;
    text: string;
    timestamp: number;
    startTimestamp?: number;
    endTimestamp?: number;
    source?: AudioSource;
    sttProvider?: string;
    diarizationProvider?: string | null;
    speakerId?: string | null;
    speakerConfidence?: number | null;
    overlap?: boolean;
    final: boolean;
    confidence?: number;
}

export interface SuggestionTrigger {
    context: string;
    lastQuestion: string;
    confidence: number;
}

import { 
    InterviewCopilot, 
    MeetingCopilot, 
    MeetingSummarizer, 
    AssistLLM,
    FollowUpLLM,
    RecapLLM,
    FollowUpQuestionsLLM,
    SessionAnswerOrchestrator,
    prepareTranscriptForWhatToAnswer, 
    buildTemporalContext, 
    AssistantResponse, 
    classifyIntent, 
    getScreenshotAnswerShapeGuidance,
    resolveActiveSessionMode,
    resolveSavedSessionMode,
    postProcessForInterview 
} from './llm';
import type { SummarySessionMode, SessionMode } from './llm';
import { DatabaseManager, Meeting } from './db/DatabaseManager';
import { ContextDocumentManager } from './services/ContextDocumentManager';
import { CredentialsManager } from './services/CredentialsManager';
import type { RAGManager } from './rag/RAGManager';
import {
    MeetingSummaryTemplateId,
    normalizeSummaryTemplateId,
} from '../shared/meetingTemplates';
const crypto = require('crypto');
import { app } from 'electron';
const log = logger.createChild('IntelligenceManager');


export const GEMINI_FLASH_MODEL = "gemini-3-flash-preview";
export const GEMINI_PRO_MODEL = "gemini-3-pro-preview";

// Context item matching Swift ContextManager structure
export interface ContextItem {
    segmentId?: string;
    role: 'interviewer' | 'user' | 'assistant';
    text: string;
    timestamp: number;
    speaker?: string; // Original speaker label (e.g. "Person 1")
}

// Mode types
export type IntelligenceMode = 'idle' | 'assist' | 'what_to_say' | 'follow_up' | 'recap' | 'manual' | 'follow_up_questions';

// Events emitted by IntelligenceManager
export interface IntelligenceModeEvents {
    'assist_update': (insight: string) => void;
    'suggested_answer': (event: AnswerStreamEvent) => void;
    'suggested_answer_token': (event: AnswerStreamEvent) => void;
    'refined_answer': (answer: string, intent: string) => void;
    'refined_answer_token': (token: string, intent: string) => void;
    'recap': (summary: string) => void;
    'recap_token': (token: string) => void;
    'follow_up_questions_update': (questions: string) => void;
    'follow_up_questions_token': (token: string) => void;
    'manual_answer_started': () => void;
    'manual_answer_result': (answer: string, question: string) => void;
    'mode_changed': (mode: IntelligenceMode) => void;
    'error': (error: Error, mode: IntelligenceMode) => void;
    'meeting_processed': (meetingId: string) => void;
}

/**
 * IntelligenceManager - Central orchestrator for all intelligence modes
 * Now uses mode-specific LLMs with strict token limits and post-processing
 * 
 * Modes:
 * 1. Assist (passive) - Low-priority insights, cancelable
 * 2. WhatShouldISay (primary) - Auto-triggered answers
 * 3. FollowUp (refinement) - Operate on last assistant message  
 * 4. Recap (summary) - Manual or auto on long conversations
 * 5. Manual (fallback) - Explicit user bypass
 */
export class IntelligenceManager extends EventEmitter {
    // Context management (mirrors Swift ContextManager)
    private contextItems: ContextItem[] = [];
    private readonly contextWindowDuration: number = 120; // 120 seconds
    private readonly maxContextItems: number = 500;

    // Last assistant message for follow-up mode
    private lastAssistantMessage: string | null = null;

    // Temporal RAG: Track all assistant responses in session for anti-repetition
    private assistantResponseHistory: AssistantResponse[] = [];

    private currentMeetingMetadata: {
        title?: string;
        calendarEventId?: string;
        source?: 'manual' | 'calendar';
        audio?: Partial<import('../shared/meetingTypes').MeetingAudioConfiguration>;
    } | null = null;

    private log: ModuleLogger;

    private currentScreenshots: string[] = [];
    private currentMeetingSessionId: string | null = null;
    private currentScreenshotMetadata: Array<{
        path: string;
        capturedAt: number;
        sessionMode: SessionMode;
        sessionId: string | null;
        source: 'shortcut' | 'manual' | 'ipc';
    }> = [];
    private meetingScreenshotSessionDir: string | null = null;

    public setMeetingMetadata(metadata: {
        title?: string;
        calendarEventId?: string;
        source?: 'manual' | 'calendar';
        audio?: Partial<import('../shared/meetingTypes').MeetingAudioConfiguration>;
    } | null = null) {
        this.currentMeetingMetadata = metadata ?? null;
        this.currentScreenshots = [];
        this.currentScreenshotMetadata = [];
        this.currentMeetingSessionId = typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
        this.meetingScreenshotSessionDir = null;
    }

    public addMeetingScreenshot(path: string, source: 'shortcut' | 'manual' | 'ipc' = 'shortcut') {
        const persistedPath = this.persistMeetingScreenshot(path);
        if (!this.currentScreenshots.includes(persistedPath)) {
            this.currentScreenshots.push(persistedPath);
        }
        const existingIndex = this.currentScreenshotMetadata.findIndex(item => item.path === persistedPath);
        const metadata = {
            path: persistedPath,
            capturedAt: Date.now(),
            sessionMode: resolveActiveSessionMode(),
            sessionId: this.currentMeetingSessionId,
            source
        };
        if (existingIndex >= 0) {
            this.currentScreenshotMetadata[existingIndex] = metadata;
        } else {
            this.currentScreenshotMetadata.push(metadata);
        }
    }

    private ensureMeetingScreenshotSessionDir(): string {
        if (this.meetingScreenshotSessionDir) {
            return this.meetingScreenshotSessionDir;
        }

        const sessionId = this.currentMeetingSessionId || (typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
        this.currentMeetingSessionId = sessionId;

        this.meetingScreenshotSessionDir = path.join(
            app.getPath('userData'),
            'meeting_screenshots',
            sessionId
        );
        fs.mkdirSync(this.meetingScreenshotSessionDir, { recursive: true });
        return this.meetingScreenshotSessionDir;
    }

    private persistMeetingScreenshot(sourcePath: string): string {
        try {
            if (!sourcePath || !fs.existsSync(sourcePath)) {
                return sourcePath;
            }

            const sessionDir = this.ensureMeetingScreenshotSessionDir();
            const ext = path.extname(sourcePath) || '.png';
            const filename = `${typeof crypto.randomUUID === 'function'
                ? crypto.randomUUID()
                : `${Date.now()}-${Math.random().toString(16).slice(2)}`}${ext}`;
            const targetPath = path.join(sessionDir, filename);

            fs.copyFileSync(sourcePath, targetPath);
            return targetPath;
        } catch (error) {
            this.log.error(`Failed to persist meeting screenshot ${sourcePath}`, error);
            return sourcePath;
        }
    }

    // Mode state
    private activeMode: IntelligenceMode = 'idle';
    private assistCancellationToken: AbortController | null = null;

    // Mode-specific LLMs (new architecture)
    private interviewCopilot: InterviewCopilot;
    private meetingCopilot: MeetingCopilot;
    private sessionAnswerOrchestrator: SessionAnswerOrchestrator;
    private meetingSummarizer: MeetingSummarizer;
    private assistLLM: AssistLLM | null = null;
    private followUpLLM: FollowUpLLM | null = null;
    private recapLLM: RecapLLM | null = null;
    private followUpQuestionsLLM: FollowUpQuestionsLLM | null = null;

    // Keep reference to LLMHelper for client access
    private llmHelper: LLMHelper;

    // Timestamps for tracking
    private lastTranscriptTime: number = 0;
    private lastTriggerTime: number = 0;
    private readonly triggerCooldown: number = 2000; // 2 seconds
    private currentModel: string = GEMINI_FLASH_MODEL;
    private activeAnswerRequestId: string | null = null;
    private answerCancellationToken: AbortController | null = null;
    private readonly completedAnswerRequests = new Map<string, AnswerStreamEvent>();
    private ragManager: RAGManager | null = null;
    private currentSessionUserNotes: string = '';
    private currentSessionTemplate: MeetingSummaryTemplateId | null = null;



    constructor(llmHelper: LLMHelper) {
        super();
        this.log = logger.createChild('IntelligenceManager');
        this.llmHelper = llmHelper;
        this.initializeLLMs();

        // Forward LLMHelper events
        this.llmHelper.on('model-status', (info) => {
            this.emit('model-status', info);
        });

        this.llmHelper.on('active-model', (info) => {
            this.emit('active-model', info);
        });

    }



    /**
     * Initialize or Re-Initialize mode-specific LLMs with shared Gemini client and Groq client
     * Must be called after API keys are updated.
     */
    public initializeLLMs(): void {
        // Initializing mode-specific LLMs
        this.interviewCopilot = new InterviewCopilot(this.llmHelper);
        this.meetingCopilot = new MeetingCopilot(this.llmHelper);
        this.sessionAnswerOrchestrator = new SessionAnswerOrchestrator(this.interviewCopilot, this.meetingCopilot);
        this.meetingSummarizer = new MeetingSummarizer(this.llmHelper);
        
        this.assistLLM = new AssistLLM(this.llmHelper);
        this.followUpLLM = new FollowUpLLM(this.llmHelper);
        this.recapLLM = new RecapLLM(this.llmHelper);
        this.followUpQuestionsLLM = new FollowUpQuestionsLLM(this.llmHelper);
        this.wireMeetingMemoryProvider();
    }

    public setRAGManager(ragManager: RAGManager | null): void {
        this.ragManager = ragManager;
        this.wireMeetingMemoryProvider();
    }

    public setActiveSessionNotes(notes: string): void {
        this.currentSessionUserNotes = typeof notes === 'string' ? notes : '';
    }

    public getActiveSessionNotes(): string {
        return this.currentSessionUserNotes;
    }

    public setActiveSessionTemplate(templateId: MeetingSummaryTemplateId | null): void {
        this.currentSessionTemplate = templateId;
    }

    public getActiveSessionTemplate(): MeetingSummaryTemplateId | null {
        return this.currentSessionTemplate;
    }

    private wireMeetingMemoryProvider(): void {
        if (!this.ragManager) {
            this.meetingCopilot.setPastMeetingMemoryProvider(null);
            return;
        }
        const rag = this.ragManager;
        this.meetingCopilot.setPastMeetingMemoryProvider((query, excludeMeetingId) =>
            rag.retrieveLiveMeetingMemory(query, { excludeMeetingId })
        );
    }

    public setModel(modelName: string): void {
        // Switching model
        this.currentModel = modelName;
        this.clearImplicitScreenshotMetadata();
        this.llmHelper.clearSessionContext();
        this.initializeLLMs();
        // switchToGemini is async - must catch the promise, not use sync try/catch
        this.llmHelper.switchToGemini(undefined, modelName).catch((err: unknown) => {
            log.warn(`Could not switch to ${modelName}: ${err instanceof Error ? err.message : err}`);
        });
    }

    // ============================================
    // Context Management (mirrors Swift ContextManager)
    // ============================================

    /**
     * Add a transcript segment to context
     * Only stores FINAL transcripts
     */
    addTranscript(segment: TranscriptSegment): void {
        if (!segment.final) return;

        const role = this.mapSpeakerToRole(segment.speaker);
        const text = segment.text.trim();

        if (!text) return;

        if (segment.segmentId) {
            const transcriptIndex = this.fullTranscript.findIndex(
                (item) => item.segmentId === segment.segmentId,
            );
            if (transcriptIndex >= 0) {
                this.fullTranscript[transcriptIndex] = { ...segment, text };
                const contextIndex = this.contextItems.findIndex(
                    (item) => item.segmentId === segment.segmentId,
                );
                if (contextIndex >= 0 && role !== 'unknown') {
                    this.contextItems[contextIndex] = {
                        ...this.contextItems[contextIndex],
                        text,
                        timestamp: segment.timestamp,
                        speaker: segment.speaker,
                    };
                }
                return;
            }
        }

        // Uncertain room-microphone speech is retained for the saved transcript,
        // but never treated as an interviewer question or as the user's answer.
        if (role === 'unknown') {
            this.fullTranscript.push({ ...segment, text, speaker: 'unknown' });
            if (this.fullTranscript.length > 2000) {
                this.fullTranscript = this.fullTranscript.slice(-2000);
            }
            return;
        }

        // Deduplicate: check if this exact item already exists
        const lastItem = this.contextItems[this.contextItems.length - 1];
        if (lastItem &&
            lastItem.role === role &&
            Math.abs(lastItem.timestamp - segment.timestamp) < 500 &&
            lastItem.text === text) {
            return;
        }

        this.contextItems.push({
            segmentId: segment.segmentId,
            role,
            text,
            timestamp: segment.timestamp,
            speaker: segment.speaker
        });

        this.evictOldEntries();
        this.lastTranscriptTime = Date.now();

        // Log to file
        // Map role to user request: "microphone input as user and system audio tagged as interviewer"
        // 'user' -> 'USER'
        // 'interviewer' -> 'INTERVIEWER'

        // Filter out internal system prompts that might be passed via IPC
        const isInternalPrompt = text.startsWith("You are a real-time interview assistant") ||
            text.startsWith("You are a helper") ||
            text.startsWith("CONTEXT:");

        if (!isInternalPrompt) {

            // Add to session transcript
            this.fullTranscript.push(segment);
            // Cap transcript at 2000 segments to prevent memory leaks
            if (this.fullTranscript.length > 2000) {
                this.fullTranscript = this.fullTranscript.slice(-2000);
            }
        }

    }

    /**
     * Add assistant-generated message to context
     */
    public removeTranscript(segmentId: string): boolean {
        if (!segmentId) return false;
        const prevTranscriptLen = this.fullTranscript.length;
        const prevContextLen = this.contextItems.length;
        this.fullTranscript = this.fullTranscript.filter((item) => item.segmentId !== segmentId);
        this.contextItems = this.contextItems.filter((item) => item.segmentId !== segmentId);
        return (
            this.fullTranscript.length !== prevTranscriptLen
            || this.contextItems.length !== prevContextLen
        );
    }

    addAssistantMessage(text: string): void {
        // addAssistantMessage

        // Ghost Writer style filtering
        if (!text) return;

        const cleanText = text.trim();
        if (cleanText.length < 10) {
            log.warn(`Ignored short message (<10 chars)`);
            return;
        }

        if (cleanText.includes("I'm not sure") || cleanText.includes("I can't answer")) {
            log.warn(`Ignored fallback message`);
            return;
        }

        this.contextItems.push({
            role: 'assistant',
            text: cleanText,
            timestamp: Date.now()
        });

        // Also add to fullTranscript so it persists in the session history (and summaries)
        this.fullTranscript.push({
            speaker: 'assistant',
            text: cleanText,
            timestamp: Date.now(),
            final: true,
            confidence: 1.0
        });

        // Cap transcript
        if (this.fullTranscript.length > 2000) {
            this.fullTranscript = this.fullTranscript.slice(-2000);
        }

        this.lastAssistantMessage = cleanText;

        // Temporal RAG: Track response history for anti-repetition
        this.assistantResponseHistory.push({
            text: cleanText,
            timestamp: Date.now(),
            questionContext: this.getLastInterviewerTurn() || 'unknown'
        });

        // Keep history bounded (last 10 responses)
        if (this.assistantResponseHistory.length > 10) {
            this.assistantResponseHistory = this.assistantResponseHistory.slice(-10);
        }

        // lastAssistantMessage updated
        this.evictOldEntries();
    }

    /**
     * Get context items within the last N seconds
     */
    getContext(lastSeconds: number = 120): ContextItem[] {
        const cutoff = Date.now() - (lastSeconds * 1000);
        return this.contextItems.filter(item => item.timestamp >= cutoff);
    }

    /**
     * Get the last assistant message
     */
    getLastAssistantMessage(): string | null {
        return this.lastAssistantMessage;
    }

    /**
     * Get formatted context string for LLM prompts
     */
    getFormattedContext(lastSeconds: number = 120): string {
        const items = this.getContext(lastSeconds);

        // Inject latest interim transcript if available and recent (not older than 10s)
        const now = Date.now();
        if (this.lastInterimInterviewer &&
            (now - this.lastInterimInterviewer.timestamp < 10000) &&
            this.lastInterimInterviewer.text.trim().length > 0) {

            // Check if it's already in items (last item might be its final version)
            const lastItem = items[items.length - 1];
            const isDuplicate = lastItem &&
                lastItem.role === 'interviewer' &&
                (lastItem.text === this.lastInterimInterviewer.text || Math.abs(lastItem.timestamp - this.lastInterimInterviewer!.timestamp) < 1000);

            if (!isDuplicate) {
                items.push({
                    role: 'interviewer',
                    text: this.lastInterimInterviewer.text,
                    timestamp: this.lastInterimInterviewer.timestamp
                });
            }
        }

        return items.map(item => {
            const label = item.role === 'interviewer' ? 'INTERVIEWER' :
                item.role === 'user' ? 'ME' :
                    'ASSISTANT (PREVIOUS SUGGESTION)';
            return `[${label}]: ${item.text}`;
        }).join('\n');
    }

    /**
     * Get the last interviewer turn
     */
    getLastInterviewerTurn(): string | null {
        for (let i = this.contextItems.length - 1; i >= 0; i--) {
            if (this.contextItems[i].role === 'interviewer') {
                return this.contextItems[i].text;
            }
        }
        return null;
    }

    /**
     * Get full session context from accumulated transcript (User + Interviewer + Assistant)
     */
    private getFullSessionContext(): string {
        const transcript = [...this.fullTranscript];

        // Inject latest interim transcript if available and recent (not older than 10s)
        const now = Date.now();
        if (this.lastInterimInterviewer &&
            (now - this.lastInterimInterviewer.timestamp < 10000) &&
            this.lastInterimInterviewer.text.trim().length > 0) {

            const lastSegment = transcript[transcript.length - 1];
            const isDuplicate = lastSegment &&
                lastSegment.speaker === 'interviewer' &&
                (lastSegment.text === this.lastInterimInterviewer.text || Math.abs(lastSegment.timestamp - this.lastInterimInterviewer!.timestamp) < 1000);

            if (!isDuplicate) {
                transcript.push({
                    ...this.lastInterimInterviewer,
                    final: true // Mark as final for the context view
                });
            }
        }

        return transcript.map(segment => {
            const role = this.mapSpeakerToRole(segment.speaker);
            const isMeetingMode = CredentialsManager.getInstance().getIsMeetingMode();
            
            let label = 'ASSISTANT';
            if (role === 'user') {
                label = 'YOU';
            } else if (role === 'interviewer') {
                label = isMeetingMode ? 'PERSON 1' : 'INTERVIEWER 1';
            } else if (role === 'unknown') {
                label = 'UNKNOWN SPEAKER';
            }
            
            return `[${label}]: ${segment.text}`;
        }).join('\n');
    }

    private mapSpeakerToRole(speaker: string): 'interviewer' | 'user' | 'assistant' | 'unknown' {
        if (speaker === 'user') return 'user';
        if (speaker === 'assistant') return 'assistant';
        if (speaker === 'interviewer') return 'interviewer';
        return 'unknown';
    }

    private evictOldEntries(): void {
        const cutoff = Date.now() - (this.contextWindowDuration * 1000);
        this.contextItems = this.contextItems.filter(item => item.timestamp >= cutoff);

        // Safety limit
        if (this.contextItems.length > this.maxContextItems) {
            this.contextItems = this.contextItems.slice(-this.maxContextItems);
        }
    }

    // ============================================
    // Mode Executors (using mode-specific LLMs)
    // ============================================

    /**
     * MODE 1: Assist (Passive)
     * Low-priority observational insights
     */
    async runAssistMode(): Promise<string | null> {
        // Cancel if higher priority mode is active
        if (this.activeMode !== 'idle' && this.activeMode !== 'assist') {
            return null;
        }

        // Cancel previous assist if running
        if (this.assistCancellationToken) {
            this.assistCancellationToken.abort();
        }

        this.assistCancellationToken = new AbortController();
        this.setMode('assist');

        try {
            if (!this.assistLLM) {
                this.setMode('idle');
                return null;
            }

            const context = this.getFormattedContext(60); // Last 60 seconds
            if (!context) {
                this.setMode('idle');
                return null;
            }

            const insight = await this.assistLLM.generate(context);

            // Check if cancelled
            if (this.assistCancellationToken?.signal.aborted) {
                return null;
            }

            if (insight) {
                this.emit('assist_update', insight);
            }
            this.setMode('idle');
            return insight;

        } catch (error) {
            if ((error as Error).name === 'AbortError') {
                return null;
            }
            this.emit('error', error as Error, 'assist');
            this.setMode('idle');
            return null;
        }
    }

    /**
     * MODE 2: What Should I Say (Primary)
     * One request produces one answer. Tokens and completion are scoped by requestId
     * so a second Ctrl+J press can cancel the first without mixing streams.
     */
    async runWhatShouldISay(request: AnswerRequest, _confidence: number = 0.8): Promise<AnswerStreamEvent> {
        const cached = this.completedAnswerRequests.get(request.requestId);
        if (cached) return cached;

        const explicitQuestion = request.question?.trim() || null;
        const contextCutoffTimestamp = Math.min(
            request.contextCutoffTimestamp || Date.now(),
            Date.now(),
        );
        const explicitImages = Boolean(request.imagePaths?.length);
        let targetImagePaths = request.imagePaths;

        this.answerCancellationToken?.abort();
        this.assistCancellationToken?.abort();
        this.assistCancellationToken = null;

        const cancellationToken = new AbortController();
        this.answerCancellationToken = cancellationToken;
        this.activeAnswerRequestId = request.requestId;
        this.setMode('what_to_say');
        this.lastTriggerTime = Date.now();

        try {
            const contextItems = this.getContext(600)
                .filter((item) => item.timestamp <= contextCutoffTimestamp);

            if (
                this.lastInterimInterviewer
                && this.lastInterimInterviewer.timestamp <= contextCutoffTimestamp
                && this.lastInterimInterviewer.text.trim().length > 0
            ) {
                const lastItem = contextItems[contextItems.length - 1];
                const isDuplicate = lastItem
                    && lastItem.role === 'interviewer'
                    && (
                        lastItem.text === this.lastInterimInterviewer.text
                        || Math.abs(lastItem.timestamp - this.lastInterimInterviewer.timestamp) < 1000
                    );
                if (!isDuplicate) {
                    contextItems.push({
                        role: 'interviewer',
                        text: this.lastInterimInterviewer.text,
                        timestamp: this.lastInterimInterviewer.timestamp,
                    });
                }
            }

            const inferredQuestion = explicitQuestion || this.findLatestInterviewerQuestion(contextItems);
            if (!inferredQuestion && !explicitImages) {
                const noQuestion: AnswerStreamEvent = {
                    requestId: request.requestId,
                    status: 'no-clear-question',
                    inferredQuestion: null,
                    contextCutoffTimestamp,
                    error: 'No confidently identified interviewer question is available yet.',
                };
                this.emit('suggested_answer', noQuestion);
                this.setMode('idle');
                return noQuestion;
            }

            const transcriptTurns = contextItems.map((item) => ({
                role: item.role,
                text: item.text,
                timestamp: item.timestamp,
                speaker: item.speaker,
            }));
            let preparedTranscript = prepareTranscriptForWhatToAnswer(transcriptTurns, 30);
            if (
                inferredQuestion
                && !preparedTranscript.toLocaleLowerCase().includes(inferredQuestion.toLocaleLowerCase())
            ) {
                preparedTranscript = `${preparedTranscript}\n[INTERVIEWER]: ${inferredQuestion}`.trim();
            }

            const temporalContext = buildTemporalContext(
                contextItems,
                this.assistantResponseHistory,
                600,
            );
            const intentResult = classifyIntent(
                inferredQuestion,
                preparedTranscript,
                this.assistantResponseHistory.length,
            );

            if (!explicitImages) {
                targetImagePaths = this.selectImplicitScreenshotPaths(inferredQuestion);
            }
            if (targetImagePaths?.length) {
                intentResult.answerShape = getScreenshotAnswerShapeGuidance();
                intentResult.confidence = 1;
            }

            const stream = this.sessionAnswerOrchestrator.generateAnswerStream({
                sessionMode: resolveActiveSessionMode(),
                cleanedTranscript: preparedTranscript,
                temporalContext,
                intentResult,
                imagePaths: targetImagePaths,
                signal: cancellationToken.signal,
                activeMeetingId: this.currentMeetingSessionId || undefined,
            });

            let fullAnswer = '';
            for await (const token of stream) {
                if (
                    cancellationToken.signal.aborted
                    || this.activeAnswerRequestId !== request.requestId
                ) {
                    throw new DOMException('Answer request was cancelled.', 'AbortError');
                }
                fullAnswer += token;
                this.emit('suggested_answer_token', {
                    requestId: request.requestId,
                    status: 'streaming',
                    inferredQuestion,
                    contextCutoffTimestamp,
                    token,
                } satisfies AnswerStreamEvent);
            }

            fullAnswer = postProcessForInterview(
                fullAnswer,
                intentResult.intent,
                temporalContext.previousResponses,
            );
            const validationError = this.validateGeneratedAnswer(fullAnswer);
            if (validationError) {
                throw new Error(validationError);
            }

            this.addAssistantMessage(fullAnswer);
            this.fullUsage.push({
                type: 'assist',
                timestamp: Date.now(),
                question: inferredQuestion || 'Screenshot question',
                answer: fullAnswer,
            });
            if (this.fullUsage.length > 500) {
                this.fullUsage = this.fullUsage.slice(-500);
            }

            const completed: AnswerStreamEvent = {
                requestId: request.requestId,
                status: 'completed',
                inferredQuestion,
                contextCutoffTimestamp,
                answer: fullAnswer,
            };
            this.completedAnswerRequests.set(request.requestId, completed);
            if (this.completedAnswerRequests.size > 50) {
                const oldestKey = this.completedAnswerRequests.keys().next().value;
                if (oldestKey) this.completedAnswerRequests.delete(oldestKey);
            }
            this.emit('suggested_answer', completed);
            this.setMode('idle');
            return completed;
        } catch (error) {
            const cancelled = cancellationToken.signal.aborted
                || (error instanceof Error && error.name === 'AbortError');
            const failed: AnswerStreamEvent = {
                requestId: request.requestId,
                status: cancelled ? 'cancelled' : 'failed',
                inferredQuestion: explicitQuestion || this.getLastInterviewerTurn(),
                contextCutoffTimestamp,
                error: cancelled
                    ? 'This answer request was replaced by a newer Ctrl+J request.'
                    : (error instanceof Error ? error.message : String(error)),
            };
            if (!cancelled) this.emit('error', error as Error, 'what_to_say');
            this.emit('suggested_answer', failed);
            this.setMode('idle');
            return failed;
        } finally {
            if (this.activeAnswerRequestId === request.requestId) {
                this.activeAnswerRequestId = null;
                this.answerCancellationToken = null;
            }
        }
    }

    private findLatestInterviewerQuestion(contextItems: ContextItem[]): string | null {
        for (let index = contextItems.length - 1; index >= 0; index -= 1) {
            const item = contextItems[index];
            if (item.role === 'interviewer' && item.text.trim()) {
                return item.text.trim();
            }
        }
        return null;
    }

    private validateGeneratedAnswer(answer: string): string | null {
        return validateSpeakableAnswer(answer);
    }

    /**
     * MODE 3: Follow-Up (Refinement)
     * Modify the last assistant message
     */
    async runFollowUp(intent: string, userRequest?: string, imagePath?: string): Promise<string | null> {
        log.info(`runFollowUp called with intent: ${intent}`);
        if (!this.lastAssistantMessage) {
            log.warn('No lastAssistantMessage found for follow-up');
            return null;
        }

        this.setMode('follow_up');

        try {
            if (!this.followUpLLM) {
                log.error('FollowUpLLM not initialized');
                this.setMode('idle');
                return null;
            }

            const context = this.getFormattedContext(60);
            const refinementRequest = userRequest || intent;
            const targetImagePath = imagePath || this.currentScreenshots[this.currentScreenshots.length - 1];

            let fullRefined = "";
            const stream = this.followUpLLM.generateStream(
                this.lastAssistantMessage,
                refinementRequest,
                context,
                targetImagePath
            );

            for await (const token of stream) {
                this.emit('refined_answer_token', token, intent);
                fullRefined += token;
            }

            if (fullRefined) {
                // Store refined answer
                this.addAssistantMessage(fullRefined);
                this.emit('refined_answer', fullRefined, intent);

                // Log Usage
                // Production-ready labeling map
                const intentMap: Record<string, string> = {
                    'shorten': 'Shorten Answer',
                    'expand': 'Expand Answer',
                    'rephrase': 'Rephrase Answer',
                    'add_example': 'Add Example',
                    'more_confident': 'Make More Confident',
                    'more_casual': 'Make More Casual',
                    'more_formal': 'Make More Formal',
                    'simplify': 'Simplify Answer'
                };

                const displayQuestion = userRequest || intentMap[intent] || `Refining: ${intent}`;

                this.fullUsage.push({
                    type: 'followup',
                    timestamp: Date.now(),
                    question: displayQuestion,
                    answer: fullRefined
                });
                // Cap usage history
                if (this.fullUsage.length > 500) {
                    this.fullUsage = this.fullUsage.slice(-500);
                }
            }

            this.setMode('idle');
            return fullRefined;

        } catch (error) {
            this.emit('error', error as Error, 'follow_up');
            this.setMode('idle');
            return null;
        }
    }

    /**
     * MODE 4: Recap (Summary)
     * Neutral conversation summary
     */
    async runRecap(): Promise<string | null> {
        log.info('runRecap called');
        this.setMode('recap');

        try {
            const sessionMode = this.getCurrentSummarySessionMode();
            const result = await this.meetingSummarizer.summarize(this.fullTranscript, { sessionMode });
            if (!result) {
                this.setMode('idle');
                return null;
            }

            const fullSummary = JSON.stringify({
                overview: result.context,
                keyPoints: result.decisions,
                actionItems: result.actionItems
            });

            if (fullSummary) {
                this.emit('recap', fullSummary);

                // Log Usage
                this.fullUsage.push({
                    type: 'chat', // Using 'chat' for generic interaction, or add 'recap' type if supported by UI
                    timestamp: Date.now(),
                    question: sessionMode === 'interview' ? 'Recap Interview' : 'Recap Meeting',
                    answer: fullSummary
                });
                // Cap usage history
                if (this.fullUsage.length > 500) {
                    this.fullUsage = this.fullUsage.slice(-500);
                }
            }
            this.setMode('idle');
            return fullSummary;

        } catch (error) {
            this.emit('error', error as Error, 'recap');
            this.setMode('idle');
            return null;
        }
    }

    /**
     * MODE 6: Follow-Up Questions
     * Suggest strategic questions for the user to ask
     */
    async runFollowUpQuestions(imagePath?: string): Promise<string | null> {
        log.info('runFollowUpQuestions called');
        this.setMode('follow_up_questions');

        try {
            if (!this.followUpQuestionsLLM) {
                log.error('FollowUpQuestionsLLM not initialized');
                this.setMode('idle');
                return null;
            }

            const context = this.getFormattedContext(120);
            if (!context) {
                log.warn('No context available for follow-up questions');
                this.setMode('idle');
                return null;
            }
            const targetImagePath = imagePath || this.currentScreenshots[this.currentScreenshots.length - 1];

            let fullQuestions = "";
            const stream = this.followUpQuestionsLLM.generateStream(context, targetImagePath);

            for await (const token of stream) {
                this.emit('follow_up_questions_token', token);
                fullQuestions += token;
            }

            if (fullQuestions) {
                this.emit('follow_up_questions_update', fullQuestions);
                this.fullUsage.push({
                    type: 'followup_questions',
                    timestamp: Date.now(),
                    question: 'Generate Follow-up Questions',
                    answer: fullQuestions
                });
                // Cap usage history
                if (this.fullUsage.length > 500) {
                    this.fullUsage = this.fullUsage.slice(-500);
                }
            }
            this.setMode('idle');
            return fullQuestions;

        } catch (error) {
            this.emit('error', error as Error, 'follow_up_questions');
            this.setMode('idle');
            return null;
        }
    }

    /**
     * MODE 5: Manual Answer (Fallback)
     * Explicit bypass when auto-detection fails
     */
    async runManualAnswer(question: string): Promise<string | null> {
        this.emit('manual_answer_started');
        this.setMode('manual');

        try {
            const sessionMode = resolveActiveSessionMode();
            const context = this.getFormattedContext(120);
            const answer = await this.sessionAnswerOrchestrator.generateManualAnswer(
                sessionMode,
                question,
                context,
                undefined,
                this.currentMeetingSessionId || undefined
            );

            if (answer) {
                // Store in context
                this.addAssistantMessage(answer);
                this.emit('manual_answer_result', answer, question);

                this.fullUsage.push({
                    type: 'chat',
                    timestamp: Date.now(),
                    question: question, // Already passed correctly from user input
                    answer: answer
                });
                // Cap usage history
                if (this.fullUsage.length > 500) {
                    this.fullUsage = this.fullUsage.slice(-500);
                }
            }

            this.setMode('idle');
            return answer;

        } catch (error) {
            this.emit('error', error as Error, 'manual');
            this.setMode('idle');
            return null;
        }
    }

    async runActiveSessionQuestion(question: string): Promise<string> {
        const answer = await this.runManualAnswer(question);
        if (answer && answer.trim()) {
            return answer.trim();
        }

        const sessionMode = resolveActiveSessionMode();
        return sessionMode === 'interview'
            ? "I do not have enough grounded interview context to answer that yet. Ask the interviewer to repeat or add the missing detail, and I will shape the answer from the live transcript."
            : "I do not have enough grounded meeting context to answer that yet. I can answer once there is more live transcript, agenda, or project context.";
    }

    // ============================================
    // Trigger Handlers (from NativeAudioClient events)
    // ============================================

    /**
     * Handle incoming transcript from native audio service
     */
    private lastInterimInterviewer: TranscriptSegment | null = null;

    /**
     * Handle incoming transcript from native audio service
     */
    handleTranscript(segment: TranscriptSegment): void {
        // Track interim segments for interviewer to prevent data loss on stop
        if (segment.speaker === 'interviewer') {
            // DEBUG LOGGING
            if (Math.random() < 0.05 || segment.final) {
                log.info(`RX Interviewer Segment: Final=${segment.final} Text="${segment.text.substring(0, 50)}..."`);
            }

            if (!segment.final) {
                this.lastInterimInterviewer = segment;
            } else {
                this.lastInterimInterviewer = null;
            }
        }

        this.addTranscript(segment);
    }

    /**
     * Handle suggestion trigger from native audio service
     * Automatic answer generation is intentionally disabled. Ctrl+J is the
     * single answer trigger so passive audio never produces unsolicited output.
     */
    async handleSuggestionTrigger(_trigger: SuggestionTrigger): Promise<void> {
        return;
    }

    // ============================================
    // State Management
    // ============================================

    private setMode(mode: IntelligenceMode): void {
        if (this.activeMode !== mode) {
            this.activeMode = mode;
            this.emit('mode_changed', mode);
        }
    }

    getActiveMode(): IntelligenceMode {
        return this.activeMode;
    }

    // Full Session Tracking (Persisted)
    private fullTranscript: TranscriptSegment[] = [];
    private fullUsage: NonNullable<Meeting['usage']> = []; // UsageInteraction
    private sessionStartTime: number = Date.now();

    /**
     * Public method to log usage from external sources (e.g. IPC direct chat)
     */
    public logUsage(type: NonNullable<Meeting['usage']>[number]['type'], question: string, answer: string): void {
        this.fullUsage.push({
            type,
            timestamp: Date.now(),
            question,
            answer
        });
    }

    /**
     * Save the current session to persistent storage
     */
    /**
     * Stops the meeting immediately, snapshots data, and triggers background processing.
     * Returns immediately so UI can switch.
     */
    public async stopMeeting(): Promise<void> {
        log.info('Stopping meeting and queueing save...');

        // 0. Force-save any pending interim transcript (e.g. interviewer was speaking when stopped)
        if (this.lastInterimInterviewer) {
            log.info('Force-saving pending interim transcript:', this.lastInterimInterviewer.text);
            // Clone and mark as final so addTranscript accepts it
            const finalSegment = { ...this.lastInterimInterviewer, final: true };
            this.addTranscript(finalSegment);
            this.lastInterimInterviewer = null;
        }

        // 1. Snapshot valid data BEFORE resetting
        const durationMs = Date.now() - this.sessionStartTime;
        if (durationMs < 1000) {
            log.info("Meeting too short, ignoring.");
            this.reset();
            return;
        }

                // Capture current context documents and prompt settings for persistence
        const contextDocs = ContextDocumentManager.getInstance().getAllDocuments();
        const promptSettings = CredentialsManager.getInstance().getPromptSettings();
        const contextSnapshot = {
            ...contextDocs,
            promptSettings,
            isMeetingMode: CredentialsManager.getInstance().getIsMeetingMode(),
            timestamp: Date.now()
        };

        const snapshot = {
            transcript: [...this.fullTranscript],
            usage: [...this.fullUsage],
            startTime: this.sessionStartTime,
            durationMs: durationMs,
            context: this.getFullSessionContext(), // Use FULL session context, not just recent window
            screenshots: [...this.currentScreenshots],
            meetingMetadata: this.currentMeetingMetadata ? { ...this.currentMeetingMetadata } : null,
            context_json: JSON.stringify(contextSnapshot),
            userNotes: this.currentSessionUserNotes,
            summaryTemplate: this.currentSessionTemplate || undefined,
        };

        // 2. Reset state immediately so new meeting can start or UI is clean
        this.reset();

        const durationStr = `${Math.floor(durationMs / 60000)}:${((durationMs % 60000) / 1000).toFixed(0).padStart(2, '0')}`;
        const meetingId = require('crypto').randomUUID();

        const placeholder: Meeting = {
            id: meetingId,
            title: snapshot.meetingMetadata?.title || "Processing...",
            date: new Date().toISOString(),
            duration: durationStr,
            summary: "Generating summary...",
            detailedSummary: { overview: '', actionItems: [], keyPoints: [] },
            transcript: snapshot.transcript,
            usage: snapshot.usage,
            calendarEventId: snapshot.meetingMetadata?.calendarEventId,
            source: snapshot.meetingMetadata?.source || 'manual',
            isProcessed: false, // Mark as unprocessed initially
            screenshots: snapshot.screenshots,
            userNotes: snapshot.userNotes,
            summaryTemplate: snapshot.summaryTemplate,
        };

        try {
            // 4. Initial Save (Placeholder) - MUST await or do before background task to avoid race
            await DatabaseManager.getInstance().saveMeeting(placeholder, snapshot.startTime, durationMs);

            // 5. Trigger Background processing
            this.processAndSaveMeeting(snapshot, meetingId).catch(err => {
                log.error('Background processing failed:', err);
            });
        } catch (e) {
            log.error('Failed to save placeholder meeting:', e);
        }
        // Notify Frontend
        const wins = (require('electron') as { BrowserWindow: typeof import('electron').BrowserWindow }).BrowserWindow.getAllWindows();
        wins.forEach((w) => w.webContents.send('meetings-updated'));
    }

    /**
     * Heavy lifting: LLM Title, Summary, and DB Write
     */
    public async regenerateMeetingSummary(
        meetingId: string,
        options?: { templateId?: MeetingSummaryTemplateId; userNotes?: string }
    ): Promise<Meeting | null> {
        this.log.info(`Regenerating summary for meeting: ${meetingId}`);
        const db = DatabaseManager.getInstance();
        const meeting = db.getMeetingDetails(meetingId);

        if (!meeting || !meeting.transcript || meeting.transcript.length === 0) {
            this.log.warn(`Cannot regenerate: meeting not found or has no transcript.`);
            return null;
        }

        const sessionMode = this.resolveSummarySessionMode(meeting.context_json);
        const resolvedTemplate = normalizeSummaryTemplateId(
            options?.templateId || meeting.summaryTemplate,
            sessionMode
        );
        const resolvedUserNotes = options?.userNotes !== undefined
            ? options.userNotes
            : (meeting.userNotes || '');

        if (options?.userNotes !== undefined) {
            db.updateMeetingUserNotes(meetingId, options.userNotes);
        }
        db.updateMeetingTemplate(meetingId, resolvedTemplate);
        
        try {
            // 2. Generate summary using the new specialized service
            const result = await this.meetingSummarizer.summarize(meeting.transcript.map(s => ({
                ...s,
                final: true
            })), {
                sessionMode,
                templateId: resolvedTemplate,
                userNotes: resolvedUserNotes,
            });

            if (result) {
                const summaryData = {
                    overview: result.context || '',
                    keyPoints: result.decisions || [],
                    actionItems: result.actionItems || [],
                    actionItemsTitle: result.actionItemsTitle,
                    keyPointsTitle: result.keyPointsTitle,
                };
                
                db.updateMeetingSummary(meetingId, summaryData);
                this.log.info(`Successfully regenerated and saved summary for ${meetingId}`);

                // Report to Enterprise Analytics (Supabase)
                AnalyticsManager.getInstance().reportMeetingSession({
                    duration_ms: 0, // Regeneration doesn't change duration
                    summary_status: 'regenerated',
                    metadata: { meetingId, source: 'manual_regeneration', sessionMode, templateId: resolvedTemplate }
                }).catch(() => {});
                
                // Fetch updated meeting to return
                return db.getMeetingDetails(meetingId);
            }
        } catch (error) {
            this.log.error("Error during regeneration phase", error);
        }

        return null;
    }

    private clearImplicitScreenshotMetadata(): void {
        this.currentScreenshotMetadata = this.currentScreenshotMetadata.filter(item => item.source === 'manual');
    }

    private selectImplicitScreenshotPaths(latestQuestion?: string | null): string[] | undefined {
        const now = Date.now();
        const currentMode = resolveActiveSessionMode();
        const recentMs = 4 * 60 * 1000;
        const question = latestQuestion || '';
        const looksVisual = /\b(screenshot|screen|image|diagram|code|error|question|problem|options?|this|that|above|shown|visible)\b/i.test(question);

        const candidates = this.currentScreenshotMetadata
            .filter(item => item.sessionMode === currentMode)
            .filter(item => item.source === 'manual' || (looksVisual && now - item.capturedAt <= recentMs))
            .sort((a, b) => a.capturedAt - b.capturedAt)
            .map(item => item.path);

        return candidates.length > 0 ? candidates.slice(-5) : undefined;
    }

    private getCurrentSummarySessionMode(): SummarySessionMode {
        return resolveActiveSessionMode();
    }

    private resolveSummarySessionMode(contextJson?: string | null): SummarySessionMode {
        return resolveSavedSessionMode(contextJson, 'meeting');
    }

    private buildFallbackMeetingTitle(transcript: TranscriptSegment[], startTime: number): string {
        const firstUsefulLine = (transcript || [])
            .map(segment => segment.text?.trim())
            .find(text => text && text.length >= 8);

        if (firstUsefulLine) {
            const cleaned = firstUsefulLine
                .replace(/\s+/g, ' ')
                .replace(/[^\w\s.,!?-]/g, '')
                .trim();
            const words = cleaned.split(' ').slice(0, 6).join(' ');
            if (words) {
                return words.length > 48 ? `${words.slice(0, 45).trim()}...` : words;
            }
        }

        return `Recovered Meeting ${new Date(startTime).toLocaleDateString()}`;
    }

    private buildFallbackMeetingSummary(
        transcript: TranscriptSegment[],
        recoveryMode: boolean,
        sessionMode: SummarySessionMode
    ): { overview?: string, actionItems: string[], keyPoints: string[] } {
        const keyPoints = (transcript || [])
            .map(segment => segment.text?.replace(/\s+/g, ' ').trim())
            .filter((text): text is string => Boolean(text && text.length >= 20))
            .slice(0, 5);

        return {
            overview: recoveryMode
                ? `Recovered ${sessionMode} from the local transcript. AI summary generation was skipped during startup recovery so Ghost Writer can start even when the selected LLM is unavailable.`
                : `${sessionMode === 'interview' ? 'Interview' : 'Meeting'} saved from the local transcript.`,
            actionItems: [],
            keyPoints
        };
    }

    private async processAndSaveMeeting(data: {
        transcript: TranscriptSegment[],
        usage: NonNullable<Meeting['usage']>,
        startTime: number,
        durationMs: number,
        context: string,
        screenshots: string[],
        meetingMetadata: {
            title?: string;
            calendarEventId?: string;
            source?: 'manual' | 'calendar';
        } | null;
        context_json?: string;
        userNotes?: string;
        summaryTemplate?: MeetingSummaryTemplateId;
    }, meetingId: string, options: { skipLlm?: boolean; recoveryMode?: boolean } = {}): Promise<void> {
        let title = "Untitled Session";
        let summaryData: { overview?: string, actionItems: string[], keyPoints: string[], actionItemsTitle?: string, keyPointsTitle?: string } = { actionItems: [], keyPoints: [] };
        let calendarEventId: string | undefined;
        let source: 'manual' | 'calendar' = 'manual';

        if (data.meetingMetadata) {
            if (data.meetingMetadata.title) title = data.meetingMetadata.title;
            if (data.meetingMetadata.calendarEventId) calendarEventId = data.meetingMetadata.calendarEventId;
            if (data.meetingMetadata.source) source = data.meetingMetadata.source;
        }

        const sessionMode = this.resolveSummarySessionMode(data.context_json);
        const resolvedTemplate = normalizeSummaryTemplateId(data.summaryTemplate, sessionMode);

        try {
            if (options.skipLlm) {
                if (title === "Untitled Session") {
                    title = this.buildFallbackMeetingTitle(data.transcript, data.startTime);
                }
                summaryData = this.buildFallbackMeetingSummary(data.transcript, Boolean(options.recoveryMode), sessionMode);
                log.info(`Skipped AI meeting metadata generation for ${meetingId}`);
            } else {
                // Generate Title (only if not set by calendar)
                if (!data.meetingMetadata || !data.meetingMetadata.title) {
                    const generatedTitle = await this.meetingSummarizer.generateTitle(data.transcript, { sessionMode });
                    if (generatedTitle) title = generatedTitle;
                }

                // Generate structured summary (robust strategy)
                if (data.transcript.length > 2) {
                    const result = await this.meetingSummarizer.summarize(data.transcript, {
                        sessionMode,
                        templateId: resolvedTemplate,
                        userNotes: data.userNotes,
                    });

                    if (result) {
                        summaryData = {
                            overview: result.context || '',
                            keyPoints: result.decisions || [],
                            actionItems: result.actionItems || [],
                            actionItemsTitle: result.actionItemsTitle,
                            keyPointsTitle: result.keyPointsTitle,
                        };
                        log.info(`Summary generated via MeetingSummarizer`);
                    } else {
                        log.warn('MeetingSummarizer returned empty summary');
                    }
                } else {
                    log.info("Transcript too short for summary generation.");
                }
            }
        } catch (e) {
            log.error("Error generating meeting metadata", e);
        }

        try {
            // Prepare Meeting Object
            // meetingId is passed in now!
            const minutes = Math.floor(data.durationMs / 60000);
            const seconds = ((data.durationMs % 60000) / 1000).toFixed(0);
            const durationStr = `${minutes}:${Number(seconds) < 10 ? '0' : ''}${seconds}`;

            const summaryText = summaryData?.overview || "Meeting summarized.";

            const meetingData: Meeting = {
                id: meetingId,
                title: title,
                date: new Date(data.startTime).toISOString(),
                duration: durationStr,
                summary: summaryText,
                detailedSummary: summaryData,
                transcript: data.transcript,
                usage: data.usage,
                calendarEventId: calendarEventId,
                source: source,
                isProcessed: true, // Mark as processed
                screenshots: [...data.screenshots],
                context_json: data.context_json,
                userNotes: data.userNotes || '',
                summaryTemplate: resolvedTemplate,
            };

            // Save to SQLite
            DatabaseManager.getInstance().saveMeeting(meetingData, data.startTime, data.durationMs);

            AnalyticsManager.getInstance().reportMeetingSession({
                duration_ms: data.durationMs,
                summary_status: 'complete',
                metadata: {
                    model: this.currentModel,
                    title: title,
                    sessionMode
                }
            }).catch(() => {});

            // Notify Frontend to refresh list
            const wins = (require('electron') as { BrowserWindow: typeof import('electron').BrowserWindow }).BrowserWindow.getAllWindows();
            wins.forEach((w) => w.webContents.send('meetings-updated'));
            this.emit('meeting_processed', meetingId);

        } catch (error) {
            log.error('Failed to save meeting:', error);
        } finally {
            // ALWAYS Notify Frontend to refresh list - even if summarized failed
            const wins = (require('electron') as { BrowserWindow: typeof import('electron').BrowserWindow }).BrowserWindow.getAllWindows();
            wins.forEach((w) => w.webContents.send('meetings-updated'));
        }
    }

    /**
     * Recover meetings that were started but not fully processed (e.g. app crash)
     */
    public async recoverUnprocessedMeetings(): Promise<void> {
        log.info('Checking for unprocessed meetings...');
        const db = DatabaseManager.getInstance();
        const unprocessed = db.getUnprocessedMeetings();

        if (unprocessed.length === 0) {
            log.info('No unprocessed meetings found.');
            return;
        }

        log.info(`Found ${unprocessed.length} unprocessed meetings. recovering...`);

        for (const m of unprocessed) {
            try {
                const details = db.getMeetingDetails(m.id);
                if (!details) continue;

                log.info(`Recovering meeting ${m.id}...`);

                // Reconstruct context from transcript
                // Format: [SPEAKER]: text
                const sessionMode = this.resolveSummarySessionMode(details.context_json);
                const context = details.transcript?.map(t => {
                    let label = 'ASSISTANT';
                    if (t.speaker === 'user') {
                        label = 'YOU';
                    } else if (t.speaker === 'interviewer') {
                        label = sessionMode === 'meeting' ? 'PERSON 1' : 'INTERVIEWER 1';
                    }
                    return `[${label}]: ${t.text}`;
                }).join('\n') || "";

                const parts = details.duration.split(':');
                const durationMs = ((parseInt(parts[0]) * 60) + parseInt(parts[1])) * 1000;
                const startTime = new Date(details.date).getTime();

                const snapshot = {
                    transcript: (details.transcript || []) as TranscriptSegment[],
                    usage: details.usage,
                    startTime: startTime,
                    durationMs: durationMs,
                    context: context,
                    screenshots: details.screenshots || [],
                    meetingMetadata: {
                        title: details.title && details.title !== 'Processing...' ? details.title : undefined,
                        calendarEventId: details.calendarEventId,
                        source: details.source
                    },
                    context_json: details.context_json
                };

                await this.processAndSaveMeeting(snapshot, m.id, { skipLlm: true, recoveryMode: true });
                log.info(`Recovered meeting ${m.id}`);

            } catch (e) {
                log.error(`Failed to recover meeting ${m.id}`, e);
            }
        }
    }
    /**
     * Clear all context and reset state
     */
    reset(): void {
        this.contextItems = [];
        this.fullTranscript = [];
        this.fullUsage = [];
        this.sessionStartTime = Date.now();
        this.lastAssistantMessage = null;
        this.assistantResponseHistory = []; // Reset temporal RAG history
        this.currentMeetingMetadata = null;
        this.currentScreenshots = [];
        this.currentScreenshotMetadata = [];
        this.currentMeetingSessionId = null;
        this.meetingScreenshotSessionDir = null;
        this.currentSessionUserNotes = '';
        this.currentSessionTemplate = null;
        this.activeMode = 'idle';
        if (this.assistCancellationToken) {
            this.assistCancellationToken.abort();
            this.assistCancellationToken = null;
        }
        this.answerCancellationToken?.abort();
        this.answerCancellationToken = null;
        this.activeAnswerRequestId = null;
        this.completedAnswerRequests.clear();
    }

    /**
     * Reinitialize LLMs (e.g., after switching providers)
     */
    reinitializeLLMs(): void {
        this.initializeLLMs();
    }
}
