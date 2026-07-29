import type { Meeting } from '../db/DatabaseManager';
import { resolveSavedSessionMode } from '../llm/SessionModeResolver';

type MemoryAnswer = {
    answer: string;
};

function isInterview(meeting: Meeting): boolean {
    return resolveSavedSessionMode(meeting.context_json, 'meeting') === 'interview';
}

function formatSessionLine(label: string, meeting: Meeting): string {
    const date = new Date(meeting.date);
    const when = Number.isNaN(date.getTime())
        ? meeting.date
        : date.toLocaleString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
            hour: 'numeric',
            minute: '2-digit'
        });
    const title = meeting.title || 'Untitled Session';
    const summary = meeting.summary?.trim();
    const summaryPart = summary ? ` Summary: ${summary}` : '';

    return `Your latest ${label} is "${title}" from ${when}. Duration: ${meeting.duration}.${summaryPart}`;
}

export function buildGlobalMemoryAnswer(query: string, meetings: Meeting[]): MemoryAnswer | null {
    const normalized = query.trim().toLowerCase();
    if (!normalized) {
        return null;
    }

    const asksLatest = /\b(latest|last|most recent|recent)\b/.test(normalized);
    const asksInterview = /\binterviews?\b/.test(normalized);
    const asksMeeting = /\b(meetings?|calls?|sessions?)\b/.test(normalized);

    if (!asksLatest || (!asksInterview && !asksMeeting)) {
        return null;
    }

    const candidates = meetings.filter(meeting => {
        const interview = isInterview(meeting);
        if (asksInterview && !asksMeeting) return interview;
        if (asksMeeting && !asksInterview) return !interview;
        return true;
    });

    const latest = candidates[0];
    if (!latest) {
        const missing = asksInterview && !asksMeeting ? 'interviews' : asksMeeting && !asksInterview ? 'meetings' : 'sessions';
        return {
            answer: `I couldn't find any saved ${missing} yet.`
        };
    }

    const label = asksInterview && !asksMeeting
        ? 'interview'
        : asksMeeting && !asksInterview
            ? 'meeting'
            : 'session';

    return {
        answer: `${formatSessionLine(label, latest)}\n\n__SOURCES__: [Meeting Memory]`
    };
}
