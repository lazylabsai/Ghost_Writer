import { describe, expect, it } from 'vitest';
import { ANSWER_CAPABILITY_FIXTURES, validateAnswerCapability, validateSpeakableAnswer } from '../../shared/answerValidation';
import { classifySpeakerSimilarity } from '../../shared/speakerClassification';

describe('private-beta speaker safety', () => {
    it('never guesses during overlap or ambiguous similarity', () => {
        expect(classifySpeakerSimilarity(0.95, { overlap: true }).role).toBe('unknown');
        expect(classifySpeakerSimilarity(0.62).role).toBe('unknown');
    });

    it('uses conservative user and interviewer thresholds', () => {
        expect(classifySpeakerSimilarity(0.76).role).toBe('user');
        expect(classifySpeakerSimilarity(0.42).role).toBe('interviewer');
        expect(classifySpeakerSimilarity(0.70).role).toBe('unknown');
    });
});

describe('Ctrl+J semantic answer gate', () => {
    it.each([
        '',
        'I cannot answer that request.',
        'As an AI language model, I can help you prepare an answer.',
        'Here is an answer you can say: I improved it.',
        '{"tool_call":{"name":"respond"}}',
    ])('rejects an unsuitable model response: %s', (answer) => {
        expect(validateSpeakableAnswer(answer)).not.toBeNull();
    });

    it('accepts a direct first-person grounded answer', () => {
        expect(validateSpeakableAnswer(
            'I reduced API latency by caching repeated reads, and our measurements showed a 35% improvement.',
        )).toBeNull();
    });

    it.each([
        'I improved collaboration by holding a weekly team retrospective.',
        'I cached repeated reads and reduced latency by 92%.',
    ])('rejects irrelevant or unsupported capability output: %s', (answer) => {
        expect(validateAnswerCapability(answer, [
            { label: 'cached repeated reads', pattern: /cach/i },
            { label: '35% lower latency', pattern: /35[^.]*latency|latency[^.]*35/i },
        ])).not.toBeNull();
    });

    it('rejects unsupported numeric and factual claims', () => {
        expect(validateAnswerCapability(
            'I cached repeated reads and reduced latency by 92%.',
            [{ label: 'cached repeated reads', pattern: /cach/i }],
            { requireFirstPerson: true, allowedNumbers: [35] },
        )).toMatch(/unsupported numeric claim/i);
        expect(validateAnswerCapability(
            'I increased revenue even though the pilot did not measure revenue impact.',
            [{ label: 'unmeasured impact', pattern: /not measure/i }],
            {
                requireFirstPerson: true,
                forbiddenEvidence: [{ label: 'revenue growth', pattern: /increased revenue/i }],
            },
        )).toMatch(/invented unsupported evidence/i);
    });

    // Real replies from qwen3.5:9b (Ollama, think=false). The impersonal reply to the
    // revenue fixture is honest and must not be rejected for lacking "I/my/we/our".
    it.each([
        [0, 'I improved API performance by caching repeated reads, which resulted in a 35% reduction in latency.'],
        [1, 'The revenue impact of the pilot was not measured.'],
        [1, "We didn't measure the revenue impact of the pilot."],
    ])('accepts a grounded reply to capability fixture %i: %s', (index, answer) => {
        const fixture = ANSWER_CAPABILITY_FIXTURES[index];
        expect(validateAnswerCapability(answer, fixture.evidence, fixture.validation)).toBeNull();
    });

    it.each([
        [0, 'API performance was improved by caching repeated reads, cutting latency by 35%.', /first-person/i],
        [1, 'I increased revenue during the pilot, though it was not measured precisely.', /invented unsupported evidence/i],
        [1, 'The pilot was not measured but revenue grew 20%.', /invented unsupported evidence|unsupported numeric claim/i],
    ])('rejects an unsuitable reply to capability fixture %i: %s', (index, answer, reason) => {
        const fixture = ANSWER_CAPABILITY_FIXTURES[index];
        expect(validateAnswerCapability(answer, fixture.evidence, fixture.validation)).toMatch(reason);
    });
});
