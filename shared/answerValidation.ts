const REFUSAL_OR_META_PATTERNS = [
    /\b(as an ai|language model)\b/i,
    /\b(i (?:can(?:not|'t)|won't) (?:answer|help|comply|assist))\b/i,
    /\b(i do not have enough (?:context|information))\b/i,
    /\bhere(?:'s| is) (?:a|an|the) (?:response|answer) you can (?:use|say)\b/i,
    /\bmeta[- ]?commentary\b/i,
    /\b(tool[_ ]?call|function[_ ]?call)\b/i,
];

export function validateSpeakableAnswer(answer: string): string | null {
    const normalized = String(answer || '').trim();
    if (normalized.length < 20) {
        return 'The selected model returned an empty or unusably short answer.';
    }
    if (/^\s*[{[]/.test(normalized)) {
        return 'The selected model returned structured tool data instead of a direct answer.';
    }
    if (REFUSAL_OR_META_PATTERNS.some((pattern) => pattern.test(normalized))) {
        return 'The selected model returned a refusal or meta-commentary instead of a direct answer.';
    }
    return null;
}

export function validateAnswerCapability(
    answer: string,
    requiredEvidence: Array<{ label: string; pattern: RegExp }>,
): string | null {
    const speakableError = validateSpeakableAnswer(answer);
    if (speakableError) return speakableError;

    for (const evidence of requiredEvidence) {
        if (!evidence.pattern.test(answer)) {
            return `The selected model omitted required evidence: ${evidence.label}.`;
        }
    }
    return null;
}
