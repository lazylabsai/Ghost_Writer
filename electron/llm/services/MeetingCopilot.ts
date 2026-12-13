import { LLMHelper } from "../../LLMHelper";
import { CredentialsManager } from "../../services/CredentialsManager";
import { buildPromptForMode } from "../promptRegistry";
import { formatTemporalContextForPrompt, TemporalContext } from "../TemporalContextBuilder";
import { IntentResult } from "../IntentClassifier";
import { ContextDocumentManager } from "../../services/ContextDocumentManager";
import { CostTracker } from "../../utils/costTracker";
import { sanitizeTranscriptBlock, sanitizeUserContent } from "../promptSanitizer";
import { logger } from '../../utils/logger';
const log = logger.createChild('MeetingCopilot');

export interface PastMeetingMemoryResult {
    formattedContext: string;
    meetingTitles: string[];
    chunkCount?: number;
}

export type PastMeetingMemoryProvider = (
    query: string,
    excludeMeetingId?: string
) => Promise<PastMeetingMemoryResult | null>;

function buildLiveMemoryQuery(transcript: string): string {
    const lines = transcript
        .split(/\r?\n/)
        .map((line) => line.replace(/^\[[^\]]+\]:\s*/, '').trim())
        .filter((line) => line.length > 0);
    return lines.slice(-6).join(' ').slice(0, 500).trim();
}

export class MeetingCopilot {
    private llmHelper: LLMHelper;
    private contextManager: ContextDocumentManager;
    private pastMeetingMemoryProvider: PastMeetingMemoryProvider | null = null;

    constructor(llmHelper: LLMHelper) {
        this.llmHelper = llmHelper;
        this.contextManager = ContextDocumentManager.getInstance();
    }

    public setPastMeetingMemoryProvider(provider: PastMeetingMemoryProvider | null): void {
        this.pastMeetingMemoryProvider = provider;
    }

    private async fetchPastMeetingsMemoryBlock(
        query: string,
        activeMeetingId?: string
    ): Promise<string | null> {
        const creds = CredentialsManager.getInstance();
        if (!creds.getLiveCrossMeetingMemoryEnabled() || !this.pastMeetingMemoryProvider) {
            return null;
        }

        const trimmed = query.trim();
        if (trimmed.length < 6) {
            return null;
        }

        try {
            const memory = await this.pastMeetingMemoryProvider(trimmed, activeMeetingId);
            if (!memory || !memory.formattedContext.trim()) {
                return null;
            }

            return [
                '<past_meetings_memory>',
                'Use these excerpts from previous meetings ONLY when directly relevant to the live conversation. Mention the past meeting title naturally if citing prior decisions or commitments.',
                '',
                sanitizeUserContent(memory.formattedContext, { maxLength: 2800 }),
                '</past_meetings_memory>',
            ].join('\n');
        } catch (error) {
            log.warn('Past meeting memory lookup failed gracefully:', error);
            return null;
        }
    }

    async *generateAnswerStream(
        cleanedTranscript: string,
        temporalContext?: TemporalContext,
        intentResult?: IntentResult,
        imagePaths?: string[],
        signal?: AbortSignal,
        activeMeetingId?: string
    ): AsyncGenerator<string> {
        try {
            const safeTranscript = sanitizeTranscriptBlock(cleanedTranscript);
            const contextParts: string[] = [];

            if (intentResult) {
                contextParts.push(`<intent_and_shape>\nDETECTED INTENT: ${intentResult.intent}\nANSWER SHAPE: ${intentResult.answerShape}\n</intent_and_shape>`);
            }

            if (temporalContext && temporalContext.hasRecentResponses) {
                const history = temporalContext.previousResponses.map((r, i) => `${i + 1}. "${sanitizeUserContent(r, { maxLength: 800 })}"`).join('\n');
                contextParts.push(`PREVIOUS CONTRIBUTIONS:\n${history}`);
            }

            const memoryQuery = buildLiveMemoryQuery(safeTranscript);
            const pastMemoryBlock = await this.fetchPastMeetingsMemoryBlock(memoryQuery, activeMeetingId);
            if (pastMemoryBlock) {
                contextParts.push(pastMemoryBlock);
            }

            const extraContext = contextParts.join('\n\n');
            const fullMessage = extraContext
                ? `${extraContext}\n\nCONVERSATION:\n${safeTranscript}`
                : safeTranscript;

            const projectKnowledge = this.contextManager.getProjectKnowledgeText();
            const agendaText = this.contextManager.getAgendaText();

            const creds = CredentialsManager.getInstance();
            const prompt = this.injectTemporalContext(
                buildPromptForMode({
                    mode: 'ragMeeting',
                    settings: creds.getPromptSettings(),
                    resumeText: "",
                    jdText: "",
                    projectKnowledge,
                    agendaText,
                    sessionMode: 'meeting'
                }),
                temporalContext
            );

            const costTracker = CostTracker.getInstance();
            const inputTokens = Math.ceil((fullMessage.length + prompt.length) / 4);
            let fullResponse = "";

            const stream = this.llmHelper.streamChat({
                message: fullMessage,
                imagePaths: imagePaths,
                systemPrompt: prompt,
                signal
            });

            for await (const chunk of stream) {
                if (signal?.aborted) {
                    break;
                }
                fullResponse += chunk;
                yield chunk;
            }

            const outputTokens = Math.ceil(fullResponse.length / 4);
            const currentModel = this.llmHelper.getCurrentModel();
            const provider = this.llmHelper.getCurrentProvider();
            if (currentModel && provider) {
                costTracker.trackUsage(provider, currentModel, inputTokens, outputTokens).catch(err => {
                    log.error("Failed to track cost:", err);
                });
            }

        } catch (error) {
            log.error("Stream failed:", error);
            throw error;
        }
    }

    async generateManualAnswer(
        question: string,
        context?: string,
        signal?: AbortSignal,
        activeMeetingId?: string
    ): Promise<string> {
        try {
            const projectKnowledge = this.contextManager.getProjectKnowledgeText();
            const agendaText = this.contextManager.getAgendaText();

            const creds = CredentialsManager.getInstance();
            const prompt = buildPromptForMode({
                mode: 'ragMeeting',
                settings: creds.getPromptSettings(),
                resumeText: "",
                jdText: "",
                projectKnowledge,
                agendaText,
                sessionMode: 'meeting'
            });

            const safeQuestion = sanitizeUserContent(question, { maxLength: 4000 });
            const pastMemoryBlock = await this.fetchPastMeetingsMemoryBlock(safeQuestion, activeMeetingId);
            const sanitizedContext = context ? sanitizeUserContent(context) : '';
            const combinedContext = [sanitizedContext, pastMemoryBlock || '']
                .filter((part) => part.trim().length > 0)
                .join('\n\n') || undefined;

            const stream = await this.llmHelper.streamChat({
                message: safeQuestion,
                context: combinedContext,
                systemPrompt: prompt,
                signal
            });

            let fullResponse = "";
            for await (const chunk of stream) {
                fullResponse += chunk;
            }
            return fullResponse.trim();

        } catch (error) {
            log.error("Manual generation failed:", error);
            throw error;
        }
    }

    private injectTemporalContext(prompt: string, temporalContext?: TemporalContext): string {
        const temporalPrompt = temporalContext ? formatTemporalContextForPrompt(temporalContext) : "";
        if (!temporalPrompt) {
            return prompt.replace("{TEMPORAL_CONTEXT}", "").trim();
        }

        if (prompt.includes("{TEMPORAL_CONTEXT}")) {
            return prompt.replace("{TEMPORAL_CONTEXT}", temporalPrompt);
        }

        return `${prompt}\n\n${temporalPrompt}`.trim();
    }
}
