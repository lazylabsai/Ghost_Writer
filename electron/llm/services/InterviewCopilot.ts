import { LLMHelper } from "../../LLMHelper";
import { CredentialsManager } from "../../services/CredentialsManager";
import { buildPromptForMode } from "../promptRegistry";
import { formatTemporalContextForPrompt, TemporalContext } from "../TemporalContextBuilder";
import { classifyIntent, type ConversationIntent, IntentResult } from "../IntentClassifier";
import { ContextDocumentManager } from "../../services/ContextDocumentManager";
import { CostTracker } from "../../utils/costTracker";
import { sanitizeTranscriptBlock, sanitizeUserContent } from "../promptSanitizer";
import {
    buildGroundingRetryInstruction,
    buildInterviewGroundingProfile,
    formatGroundingProfileForPrompt,
    validateInterviewAnswerGrounding,
} from "../InterviewGrounding";
import { logger } from '../../utils/logger';
const log = logger.createChild('InterviewCopilot');

function classifyManualQuestion(question: string): ConversationIntent {
    return classifyIntent(question, `[INTERVIEWER]: ${question}`, 0).intent;
}

const MAX_PROMPT_CONTEXT_CHARS = 4500;

function trimContextForPrompt(text: string, maxChars: number = MAX_PROMPT_CONTEXT_CHARS): string {
    const trimmed = text.trim();
    if (!trimmed || trimmed.length <= maxChars) {
        return trimmed;
    }
    return `${trimmed.slice(0, maxChars).trimEnd()}\n[...truncated for prompt budget...]`;
}

export class InterviewCopilot {
    private llmHelper: LLMHelper;

    constructor(llmHelper: LLMHelper) {
        this.llmHelper = llmHelper;
    }

    async *generateAnswerStream(
        cleanedTranscript: string,
        temporalContext?: TemporalContext,
        intentResult?: IntentResult,
        imagePaths?: string[],
        signal?: AbortSignal
    ): AsyncGenerator<string> {
        try {
            const safeTranscript = sanitizeTranscriptBlock(cleanedTranscript);
            let contextParts: string[] = [];

            const lastQuestion = this.extractLastQuestion(safeTranscript);
            const contextManager = ContextDocumentManager.getInstance();
            const resumeText = contextManager.getResumeText();
            const jdText = contextManager.getJDText();
            const projectKnowledge = contextManager.getProjectKnowledgeText();
            const groundingProfile = buildInterviewGroundingProfile({
                transcript: safeTranscript,
                currentQuestion: lastQuestion,
                intent: intentResult?.intent || null,
                resumeText,
                jdText,
                projectKnowledge,
            });

            if (lastQuestion) {
                contextParts.push(`<question_to_answer>\nANSWER THIS QUESTION: "${sanitizeUserContent(lastQuestion, { maxLength: 1024 })}"\n</question_to_answer>`);
            }

            contextParts.push(formatGroundingProfileForPrompt(groundingProfile));

            if (intentResult) {
                contextParts.push(`<intent_and_shape>\nDETECTED INTENT: ${intentResult.intent}\nANSWER SHAPE: ${intentResult.answerShape}\n</intent_and_shape>`);
            }

            if (temporalContext && temporalContext.hasRecentResponses) {
                const history = temporalContext.previousResponses.map((r, i) => `${i + 1}. "${sanitizeUserContent(r, { maxLength: 800 })}"`).join('\n');
                contextParts.push(`PREVIOUS RESPONSES (Avoid Repetition):\n${history}`);
                contextParts.push(`<conversation_continuity>\nThe interviewer already heard your earlier answer. Build on it with new information, sharper specifics, or a different angle.\nDo not restart from the same introduction, and do not restate the full previous answer unless the interviewer explicitly asks you to repeat it.\n</conversation_continuity>`);
            }

            const extraContext = contextParts.join('\n\n');
            const fullMessage = extraContext
                ? `${extraContext}\n\nCONVERSATION:\n${safeTranscript}`
                : safeTranscript;

            const creds = CredentialsManager.getInstance();
            const prompt = this.injectTemporalContext(
                buildPromptForMode({
                    mode: 'whatToAnswer',
                    settings: creds.getPromptSettings(),
                    resumeText: trimContextForPrompt(resumeText),
                    jdText: trimContextForPrompt(jdText),
                    projectKnowledge: trimContextForPrompt(projectKnowledge),
                    agendaText: "",
                    sessionMode: 'interview'
                }),
                temporalContext
            );

            const costTracker = CostTracker.getInstance();
            let inputTokens = Math.ceil((fullMessage.length + prompt.length) / 4);
            let finalResponse = "";
            const needsStrictGroundingBuffer =
                groundingProfile.experienceConstraints.some(
                    (constraint) => constraint.policy === 'live_limited' || constraint.policy === 'contradicted'
                ) || groundingProfile.conflicts.length > 0;

            const stream = this.llmHelper.streamChat({
                message: fullMessage,
                imagePaths: imagePaths,
                systemPrompt: prompt,
                signal
            });

            if (!needsStrictGroundingBuffer) {
                for await (const chunk of stream) {
                    if (signal?.aborted) {
                        break;
                    }
                    finalResponse += chunk;
                    yield chunk;
                }
            } else {
                let fullResponse = "";
                for await (const chunk of stream) {
                    if (signal?.aborted) {
                        break;
                    }
                    fullResponse += chunk;
                }

                finalResponse = fullResponse;
                const validation = validateInterviewAnswerGrounding(fullResponse, groundingProfile);
                if (!signal?.aborted && !validation.valid) {
                    const retryInstruction = buildGroundingRetryInstruction(groundingProfile, validation);
                    const retryMessage = `${fullMessage}\n\n${retryInstruction}`;
                    inputTokens += Math.ceil((retryMessage.length + prompt.length) / 4);

                    let retryResponse = "";
                    const retryStream = this.llmHelper.streamChat({
                        message: retryMessage,
                        imagePaths: imagePaths,
                        systemPrompt: prompt,
                        signal
                    });

                    for await (const chunk of retryStream) {
                        if (signal?.aborted) {
                            break;
                        }
                        retryResponse += chunk;
                    }

                    const retryValidation = validateInterviewAnswerGrounding(retryResponse, groundingProfile);
                    if (!retryValidation.valid) {
                        log.warn(
                            'Grounding retry still flagged heuristics; returning safer retry response:',
                            retryValidation.violations
                        );
                    }
                    finalResponse = retryResponse.trim() ? retryResponse : fullResponse;
                }

                if (finalResponse) {
                    yield finalResponse;
                }
            }

            const outputTokens = Math.ceil(finalResponse.length / 4);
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

    async generateManualAnswer(question: string, context?: string, signal?: AbortSignal): Promise<string> {
        try {
            const contextManager = ContextDocumentManager.getInstance();
            const resumeText = contextManager.getResumeText();
            const jdText = contextManager.getJDText();
            const projectKnowledge = contextManager.getProjectKnowledgeText();
            const safeQuestion = sanitizeUserContent(question, { maxLength: 4000 });
            const safeContext = context ? sanitizeUserContent(context) : "";
            const transcript = safeContext || `[INTERVIEWER]: ${safeQuestion}`;
            const intent = classifyManualQuestion(safeQuestion);
            const groundingProfile = buildInterviewGroundingProfile({
                transcript,
                currentQuestion: safeQuestion,
                intent,
                resumeText,
                jdText,
                projectKnowledge,
            });
            const groundedContext = [
                formatGroundingProfileForPrompt(groundingProfile),
                safeContext ? `CONVERSATION:\n${safeContext}` : "",
            ].filter(Boolean).join("\n\n");

            const creds = CredentialsManager.getInstance();
            const prompt = buildPromptForMode({
                mode: 'whatToAnswer',
                settings: creds.getPromptSettings(),
                resumeText: trimContextForPrompt(resumeText),
                jdText: trimContextForPrompt(jdText),
                projectKnowledge: trimContextForPrompt(projectKnowledge),
                agendaText: "",
                sessionMode: 'interview'
            });

            const stream = await this.llmHelper.streamChat({
                message: safeQuestion,
                context: groundedContext,
                systemPrompt: prompt,
                signal
            });

            let fullResponse = "";
            for await (const chunk of stream) {
                fullResponse += chunk;
            }

            const validation = validateInterviewAnswerGrounding(fullResponse, groundingProfile);
            if (validation.valid || signal?.aborted) {
                return fullResponse.trim();
            }

            const retryStream = await this.llmHelper.streamChat({
                message: `${safeQuestion}\n\n${buildGroundingRetryInstruction(groundingProfile, validation)}`,
                context: groundedContext,
                systemPrompt: prompt,
                signal
            });

            let retryResponse = "";
            for await (const chunk of retryStream) {
                retryResponse += chunk;
            }

            const retryValidation = validateInterviewAnswerGrounding(retryResponse, groundingProfile);
            if (!retryValidation.valid) {
                log.warn(
                    'Manual grounding retry still flagged heuristics; returning safer retry response:',
                    retryValidation.violations
                );
            }
            return (retryResponse.trim() || fullResponse).trim();

        } catch (error) {
            log.error("Manual generation failed:", error);
            throw error;
        }
    }

    private extractLastQuestion(transcript: string): string | null {
        const lines = transcript.split('\n');
        let lastInterviewerIndex = -1;
        for (let i = lines.length - 1; i >= 0; i--) {
            const line = lines[i].trim();
            if (line.startsWith('[INTERVIEWER') || line.startsWith('[PERSON')) {
                lastInterviewerIndex = i;
                break;
            }
            if (line.startsWith('[ME]')) {
                break;
            }
        }

        if (lastInterviewerIndex === -1) return null;

        const questionParts: string[] = [];
        for (let i = lastInterviewerIndex; i >= 0; i--) {
            const line = lines[i].trim();
            if (line.startsWith('[INTERVIEWER') || line.startsWith('[PERSON')) {
                const match = line.match(/\[(?:INTERVIEWER|PERSON[^\]]*)\]:\s*(.+)/);
                if (match && match[1] && match[1].trim().length > 3) {
                    questionParts.unshift(match[1].trim());
                }
            } else {
                break;
            }
        }

        if (questionParts.length === 0) return null;

        const fullQuestion = questionParts.join(' ');
        return fullQuestion.length > 5 ? fullQuestion : null;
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
