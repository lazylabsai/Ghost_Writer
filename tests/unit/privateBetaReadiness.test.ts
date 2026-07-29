import { describe, expect, it } from 'vitest';
import { validateAnswerCapability, validateSpeakableAnswer } from '../../shared/answerValidation';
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
});
