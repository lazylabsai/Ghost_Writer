import type { IntentResult } from "../IntentClassifier";
import type { TemporalContext } from "../TemporalContextBuilder";
import type { SessionMode } from "../SessionModeResolver";
import { InterviewCopilot } from "./InterviewCopilot";
import { MeetingCopilot } from "./MeetingCopilot";

export interface SessionAnswerRequest {
    sessionMode: SessionMode;
    cleanedTranscript: string;
    temporalContext?: TemporalContext;
    intentResult?: IntentResult;
    imagePaths?: string[];
    signal?: AbortSignal;
    activeMeetingId?: string;
}

export class SessionAnswerOrchestrator {
    constructor(
        private readonly interviewCopilot: InterviewCopilot,
        private readonly meetingCopilot: MeetingCopilot
    ) {}

    public generateAnswerStream(request: SessionAnswerRequest): AsyncGenerator<string> {
        if (request.sessionMode === "meeting") {
            return this.meetingCopilot.generateAnswerStream(
                request.cleanedTranscript,
                request.temporalContext,
                request.intentResult,
                request.imagePaths,
                request.signal,
                request.activeMeetingId
            );
        }

        return this.interviewCopilot.generateAnswerStream(
            request.cleanedTranscript,
            request.temporalContext,
            request.intentResult,
            request.imagePaths,
            request.signal
        );
    }

    public generateManualAnswer(
        sessionMode: SessionMode,
        question: string,
        context?: string,
        signal?: AbortSignal,
        activeMeetingId?: string
    ): Promise<string> {
        return sessionMode === "meeting"
            ? this.meetingCopilot.generateManualAnswer(question, context, signal, activeMeetingId)
            : this.interviewCopilot.generateManualAnswer(question, context, signal);
    }
}
