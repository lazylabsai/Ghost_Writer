import { CredentialsManager } from "../services/CredentialsManager";
import type { SummarySessionMode } from "./services/MeetingSummarizer";

export type SessionMode = SummarySessionMode;

export function resolveActiveSessionMode(credentials = CredentialsManager.getInstance()): SessionMode {
    return credentials.getIsMeetingMode() ? "meeting" : "interview";
}

export function resolveSavedSessionMode(
    contextJson?: string | null,
    fallback: SessionMode = "meeting"
): SessionMode {
    if (contextJson) {
        try {
            const parsed = JSON.parse(contextJson);
            if (typeof parsed?.isMeetingMode === "boolean") {
                return parsed.isMeetingMode ? "meeting" : "interview";
            }
        } catch {
            // Legacy or malformed snapshots use the provided compatibility fallback.
        }
    }

    return fallback;
}

export function isInterviewMode(mode: SessionMode): boolean {
    return mode === "interview";
}
