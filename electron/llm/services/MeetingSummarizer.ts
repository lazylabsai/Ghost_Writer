import { LLMHelper } from '../../LLMHelper';
import { TranscriptSegment } from '../../IntelligenceManager';
import { CredentialsManager } from '../../services/CredentialsManager';
import { normalizePromptSettings } from '../promptRegistry';
import { sanitizeUserContent } from '../promptSanitizer';
import {
    getMeetingSummaryTemplate,
    MeetingSummaryTemplateId,
    normalizeSummaryTemplateId,
} from '../../../shared/meetingTemplates';
import { logger } from '../../utils/logger';
const log = logger.createChild('MeetingSummarizer');

export interface MeetingSummary {
    context: string;
    actionItems: string[];
    decisions: string[];
    actionItemsTitle?: string;
    keyPointsTitle?: string;
    templateId?: MeetingSummaryTemplateId;
}

export type SummarySessionMode = 'interview' | 'meeting';

export interface MeetingSummaryOptions {
    sessionMode?: SummarySessionMode;
    templateId?: MeetingSummaryTemplateId;
    userNotes?: string;
    customInstructions?: string;
}

export class MeetingSummarizer {
    private llmHelper: LLMHelper;

    constructor(llmHelper: LLMHelper) {
        this.llmHelper = llmHelper;
    }

    public async summarize(transcript: TranscriptSegment[], options: MeetingSummaryOptions = {}): Promise<MeetingSummary | null> {
        if (!transcript || transcript.length === 0) {
            return null;
        }

        const sessionMode = options.sessionMode || 'meeting';
        const templateId = normalizeSummaryTemplateId(options.templateId, sessionMode);
        const template = getMeetingSummaryTemplate(templateId, sessionMode);
        const formattedTranscript = transcript.map(segment => {
            let speakerLabel = segment.speaker;
            if (segment.speaker === 'user') speakerLabel = sessionMode === 'interview' ? 'Candidate' : 'You';
            if (segment.speaker === 'interviewer') speakerLabel = sessionMode === 'interview' ? 'Interviewer' : 'Person 1';
            return `[${speakerLabel}]: ${segment.text}`;
        }).join('\n');

        const customInstructions = options.customInstructions !== undefined
            ? options.customInstructions.trim()
            : this.resolveSavedSummaryInstructions(sessionMode);

        const prompt = this.buildSummaryPrompt(sessionMode, formattedTranscript, {
            templateId,
            userNotes: options.userNotes,
            customInstructions,
        });

        try {
            // We use chat rather than Ollama directly to be provider agnostic
            const payload = {
                message: `Please generate the ${sessionMode} summary based on the system prompt instructions.`,
                systemPrompt: prompt,
                options: {
                    temperature: 0.3
                }
            };
            
            // We can just call chat on a generic ILLMProvider via LLMHelper
            const responseText = await this.llmHelper.chat(payload);
            const cleaned = this.llmHelper.cleanJsonResponse(responseText);
            return this.normalizeSummary(JSON.parse(cleaned), templateId, template.actionItemsTitle, template.keyPointsTitle);
            
        } catch (error) {
            log.error("Error summarizing meeting:", error);
            return null;
        }
    }

    private resolveSavedSummaryInstructions(sessionMode: SummarySessionMode): string {
        try {
            const creds = CredentialsManager.getInstance();
            const promptSettings = normalizePromptSettings(creds.getPromptSettings());
            const recapSettings = promptSettings.recap;
            const customRecap = recapSettings?.fullOverride?.trim() || recapSettings?.extraInstructions?.trim() || '';
            const allCreds = creds.getAllCredentials();
            const globalSessionInstructions = sessionMode === 'interview'
                ? (allCreds.globalInterviewInstructions?.trim() || '')
                : (allCreds.globalMeetingInstructions?.trim() || '');

            return [globalSessionInstructions, customRecap]
                .filter((part) => part.length > 0)
                .join('\n\n');
        } catch (error) {
            log.warn('Failed to resolve saved recap instructions for summarizer:', error);
            return '';
        }
    }

    public async generateTitle(transcript: TranscriptSegment[], options: MeetingSummaryOptions = {}): Promise<string | null> {
        if (!transcript || transcript.length === 0) return null;

        const formattedTranscript = transcript.map(segment => `[${segment.speaker}]: ${segment.text}`).join('\n');
        const sessionMode = options.sessionMode || 'meeting';
        const prompt = sessionMode === 'interview'
            ? `Generate a concise 3-6 word title for this interview transcript. Prefer the role, topic, or interview type when clear. Output ONLY the title text. Do not use quotes or conversational filler.`
            : `Generate a concise 3-6 word title for this meeting context. Output ONLY the title text. Do not use quotes or conversational filler.`;

        try {
            const responseText = await this.llmHelper.chat({
                message: `Please generate a title for the ${sessionMode}.`,
                systemPrompt: prompt + "\n\nTRANSCRIPT:\n" + formattedTranscript.substring(0, 10000)
            });
            return responseText.replace(/["*]/g, '').trim();
        } catch (error) {
            log.error("Title generation failed:", error);
            return null;
        }
    }

    private buildSummaryPrompt(
        sessionMode: SummarySessionMode,
        formattedTranscript: string,
        options: {
            templateId: MeetingSummaryTemplateId;
            userNotes?: string;
            customInstructions?: string;
        }
    ): string {
        const template = getMeetingSummaryTemplate(options.templateId, sessionMode);
        const sanitizedNotes = options.userNotes?.trim()
            ? sanitizeUserContent(options.userNotes, { maxLength: 6000 })
            : '';
        const sanitizedCustomInstructions = options.customInstructions?.trim()
            ? sanitizeUserContent(options.customInstructions, { maxLength: 4000 })
            : '';

        const templateSection = `\nSELECTED NOTE TEMPLATE: ${template.label}\nTEMPLATE FOCUS: ${template.promptFocus}`;

        const notesSection = sanitizedNotes
            ? `\n\n<human_scratchpad_notes>\nThe user wrote these live notes during the session. Treat them as high-priority anchors:\n- Preserve exact names, metrics, acronyms, and owners from these notes unless clearly corrected later in the transcript.\n- Expand shorthand bullets with supporting details from the transcript.\n- Integrate these points smoothly into "context", "decisions", and "actionItems".\n\n${sanitizedNotes}\n</human_scratchpad_notes>`
            : '';

        const customInstructionsSection = sanitizedCustomInstructions
            ? `\n\n<user_custom_summary_instructions>\nFollow these user-defined instructions when writing the JSON values (without breaking valid JSON output):\n${sanitizedCustomInstructions}\n</user_custom_summary_instructions>`
            : '';

        const jsonContract = `Return ONLY a valid JSON object matching this exact structure:
{
  "context": "string",
  "actionItems": ["string"],
  "decisions": ["string"]
}`;

        if (sessionMode === 'interview') {
            return `You are a senior interview debrief writer. Generate an accurate interview summary from the transcript for the candidate's private review.

CRITICAL REQUIREMENTS:
- Do NOT hallucinate or invent experience, feedback, scores, offers, owners, deadlines, or decisions.
- Treat the user as the candidate and system audio as the interviewer.
- Focus on what was asked, how the candidate answered, strengths shown, weak or unclear areas, and follow-up preparation.
- context must be a concise interview debrief paragraph, not generic meeting notes.
- decisions must contain interview key points: topics covered, candidate claims, interviewer concerns, strong answers, weak answers, and unanswered follow-ups when present.
- actionItems must contain concrete candidate preparation or follow-up tasks. If none are supported, return an empty array.
- Use neutral, professional, third-person notes. Do not write coaching advice as if it definitely came from the interviewer unless the transcript says so.
- No markdown code fences. No commentary before or after the JSON.${templateSection}${notesSection}${customInstructionsSection}

${jsonContract}

TRANSCRIPT:
${formattedTranscript}
`;
        }

        return `You are a world-class executive assistant and technical scribe. Your task is to generate high-fidelity, comprehensive meeting notes from the provided transcript.

CRITICAL REQUIREMENTS:
- Do NOT hallucinate or invent facts, owners, deadlines, or decisions.
- Be exhaustive but highly structured. Capture the full depth of the meeting, including technical details, architecture decisions, and business context.
- context must be a single, dense paragraph summarizing the meeting's purpose and outcomes.
- decisions must list decisions, agreements, risks, blockers, dependencies, unresolved questions, implementation details, metrics, and tradeoffs when they appear.
- actionItems must list explicit tasks first. Include the owner when known. If there are no action items, return an empty array.
- You may include implied follow-ups only when they are a direct and obvious consequence of the conversation. Prefix those items with "Implied - ".
- No markdown code fences. No commentary before or after the JSON.${templateSection}${notesSection}${customInstructionsSection}

${jsonContract}

TRANSCRIPT:
${formattedTranscript}
`;
    }

    private normalizeSummary(
        value: Partial<MeetingSummary>,
        templateId: MeetingSummaryTemplateId,
        actionItemsTitle: string,
        keyPointsTitle: string
    ): MeetingSummary {
        return {
            context: typeof value.context === 'string' ? value.context : '',
            actionItems: Array.isArray(value.actionItems)
                ? value.actionItems.filter((item): item is string => typeof item === 'string')
                : [],
            decisions: Array.isArray(value.decisions)
                ? value.decisions.filter((item): item is string => typeof item === 'string')
                : [],
            actionItemsTitle,
            keyPointsTitle,
            templateId,
        };
    }
}
