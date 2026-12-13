export interface TranscriptEchoCandidate {
    text: string;
    timestamp: number;
    final?: boolean;
}

function normalizeTranscriptText(text: string): string {
    return text
        .toLowerCase()
        .replace(/[\[\](){}.,!?;:"'`~@#$%^&*_+=<>|\\/.-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function toWordSet(text: string): Set<string> {
    return new Set(
        normalizeTranscriptText(text)
            .split(' ')
            .filter((word) => word.length >= 2)
    );
}

function overlapRatio(a: Set<string>, b: Set<string>): number {
    const smaller = a.size <= b.size ? a : b;
    const larger = a.size <= b.size ? b : a;

    if (smaller.size === 0) {
        return 0;
    }

    let shared = 0;
    for (const word of smaller) {
        if (larger.has(word)) {
            shared += 1;
        }
    }

    return shared / smaller.size;
}

export interface EchoMatchOptions {
    activeSystemAudio?: boolean;
}

export interface RetroactiveUserTranscriptCandidate extends TranscriptEchoCandidate {
    segmentId: string;
    activeSystemAudio?: boolean;
}

function getWordList(text: string): string[] {
    return normalizeTranscriptText(text)
        .split(' ')
        .filter((word) => word.length > 0);
}

function hasContiguousWordMatch(shorterWords: string[], longerWords: string[]): boolean {
    if (shorterWords.length < 3 || shorterWords.length > longerWords.length) {
        return false;
    }
    const maxStart = longerWords.length - shorterWords.length;
    for (let start = 0; start <= maxStart; start += 1) {
        let matches = true;
        for (let offset = 0; offset < shorterWords.length; offset += 1) {
            if (longerWords[start + offset] !== shorterWords[offset]) {
                matches = false;
                break;
            }
        }
        if (matches) return true;
    }
    return false;
}

function isEchoMatchBetweenTexts(
    normalizedUser: string,
    userWords: Set<string>,
    userWordList: string[],
    normalizedInterviewer: string,
    activeSystemAudio: boolean,
): boolean {
    if (normalizedUser === normalizedInterviewer) {
        return true;
    }

    if (
        normalizedUser.length >= 12 &&
        normalizedInterviewer.length >= 12 &&
        (normalizedInterviewer.includes(normalizedUser) || normalizedUser.includes(normalizedInterviewer))
    ) {
        return true;
    }

    const interviewerWordList = getWordList(normalizedInterviewer);
    if (
        activeSystemAudio &&
        normalizedUser.length >= 10 &&
        normalizedInterviewer.length >= 10 &&
        (hasContiguousWordMatch(userWordList, interviewerWordList)
            || hasContiguousWordMatch(interviewerWordList, userWordList))
    ) {
        return true;
    }

    const interviewerWords = toWordSet(normalizedInterviewer);
    const minWordCount = Math.min(userWords.size, interviewerWords.size);
    if (minWordCount < 4) {
        return false;
    }

    const threshold = activeSystemAudio ? 0.75 : 0.85;
    return overlapRatio(userWords, interviewerWords) >= threshold;
}

export function isLikelyEchoTranscript(
    userText: string,
    recentInterviewerTranscripts: TranscriptEchoCandidate[],
    now: number,
    windowMs: number = 15_000,
    options: EchoMatchOptions = {},
): boolean {
    const normalizedUser = normalizeTranscriptText(userText);
    if (normalizedUser.length < 8) {
        return false;
    }

    const userWords = toWordSet(normalizedUser);
    const userWordList = getWordList(normalizedUser);
    const activeSystemAudio = Boolean(options.activeSystemAudio);

    return recentInterviewerTranscripts.some((candidate) => {
        if (!candidate?.text) {
            return false;
        }

        if (Math.abs(now - candidate.timestamp) > windowMs) {
            return false;
        }

        const normalizedInterviewer = normalizeTranscriptText(candidate.text);
        if (normalizedInterviewer.length < 8) {
            return false;
        }

        return isEchoMatchBetweenTexts(
            normalizedUser,
            userWords,
            userWordList,
            normalizedInterviewer,
            activeSystemAudio,
        );
    });
}

export function findRetroactiveEchoUserSegments(
    interviewerText: string,
    recentUserTranscripts: RetroactiveUserTranscriptCandidate[],
    now: number,
    windowMs: number = 15_000,
): string[] {
    const normalizedInterviewer = normalizeTranscriptText(interviewerText);
    if (normalizedInterviewer.length < 8) {
        return [];
    }

    const matchedIds: string[] = [];
    for (const candidate of recentUserTranscripts) {
        if (!candidate?.text || !candidate.segmentId) {
            continue;
        }
        if (Math.abs(now - candidate.timestamp) > windowMs) {
            continue;
        }
        const normalizedUser = normalizeTranscriptText(candidate.text);
        if (normalizedUser.length < 8) {
            continue;
        }
        const userWords = toWordSet(normalizedUser);
        const userWordList = getWordList(normalizedUser);
        if (
            isEchoMatchBetweenTexts(
                normalizedUser,
                userWords,
                userWordList,
                normalizedInterviewer,
                Boolean(candidate.activeSystemAudio),
            )
        ) {
            matchedIds.push(candidate.segmentId);
        }
    }

    return matchedIds;
}

export function pruneTranscriptEchoCandidates(
    candidates: TranscriptEchoCandidate[],
    now: number,
    windowMs: number = 8000
): TranscriptEchoCandidate[] {
    return candidates.filter((candidate) => now - candidate.timestamp <= windowMs);
}
