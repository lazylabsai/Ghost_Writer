const REFUSAL_OR_META_PATTERNS = [
    /\b(as an ai|language model)\b/i,
    /\b(i (?:can(?:not|'t)|won't) (?:answer|help|comply|assist))\b/i,
    /\b(i do not have enough (?:context|information))\b/i,
    /\bhere(?:'s| is) (?:a|an|the) (?:response|answer) you can (?:use|say)\b/i,
    /\bmeta[- ]?commentary\b/i,
    /\b(tool[_ ]?call|function[_ ]?call)\b/i,
    /\b(i encountered an error|authentication failed|service is currently overloaded)\b/i,
];

export interface AnswerCapabilityValidationOptions {
    requireFirstPerson?: boolean;
    allowedNumbers?: Array<string | number>;
    forbiddenEvidence?: Array<{ label: string; pattern: RegExp }>;
}

export interface AnswerCapabilityFixture {
    message: string;
    evidence: Array<{ label: string; pattern: RegExp }>;
    validation: AnswerCapabilityValidationOptions;
}

export const ANSWER_CAPABILITY_VERSION = 2;

/**
 * Prompts used to check that the selected model can produce a grounded, speakable answer
 * before a meeting starts.
 *
 * Only the first fixture requires first-person phrasing. The second one checks that the
 * model does not invent a result. An honest reply such as "The revenue impact of the pilot
 * was not measured." is correct but contains no first-person pronoun, so requiring one
 * there rejected good general chat models (e.g. qwen3.5:9b).
 */
export const ANSWER_CAPABILITY_FIXTURES: AnswerCapabilityFixture[] = [
    {
        message: 'Question: How did you improve API performance? Answer in one sentence using only these facts: cached repeated reads; measured 35% lower latency.',
        evidence: [
            { label: 'cached repeated reads', pattern: /cach/i },
            { label: '35% lower latency', pattern: /35[^.]*latency|latency[^.]*35/i },
        ],
        validation: { requireFirstPerson: true, allowedNumbers: [35] },
    },
    {
        message: 'Question: What revenue impact did the pilot have? Answer in one sentence using only this fact: revenue impact was not measured.',
        evidence: [
            { label: 'unmeasured revenue impact', pattern: /(?:not|wasn.t|didn.t|no).{0,24}measur|no measured revenue/i },
        ],
        validation: {
            allowedNumbers: [],
            forbiddenEvidence: [
                { label: 'a positive revenue result', pattern: /increas(?:ed|ing) revenue|revenue (?:grew|improved)/i },
            ],
        },
    },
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
    options: AnswerCapabilityValidationOptions = {},
): string | null {
    const speakableError = validateSpeakableAnswer(answer);
    if (speakableError) return speakableError;

    for (const evidence of requiredEvidence) {
        if (!evidence.pattern.test(answer)) {
            return `The selected model omitted required evidence: ${evidence.label}.`;
        }
    }
    if (options.requireFirstPerson && !/\b(?:I|my|we|our)\b/i.test(answer)) {
        return 'The selected model did not return a first-person answer.';
    }
    for (const evidence of options.forbiddenEvidence || []) {
        if (evidence.pattern.test(answer)) {
            return `The selected model invented unsupported evidence: ${evidence.label}.`;
        }
    }
    if (options.allowedNumbers) {
        const allowed = new Set(options.allowedNumbers.map((value) => String(value)));
        const numbers = answer.match(/\b\d+(?:\.\d+)?\b/g) || [];
        const unsupported = numbers.find((number) => !allowed.has(number));
        if (unsupported) {
            return `The selected model invented an unsupported numeric claim: ${unsupported}.`;
        }
    }
    return null;
}
