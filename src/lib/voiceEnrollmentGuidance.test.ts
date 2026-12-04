import { describe, expect, it } from 'vitest';
import {
    getVoiceEnrollmentStep,
    VOICE_ENROLLMENT_SAMPLE_DURATION_SECONDS,
    VOICE_ENROLLMENT_SENTENCES,
} from './voiceEnrollmentGuidance';

describe('voice enrollment guidance', () => {
    it('provides three speech-rich eight-second prompts', () => {
        expect(VOICE_ENROLLMENT_SAMPLE_DURATION_SECONDS).toBe(8);
        expect(VOICE_ENROLLMENT_SENTENCES).toHaveLength(3);
        for (const sentence of VOICE_ENROLLMENT_SENTENCES) {
            const wordCount = sentence.trim().split(/\s+/).length;
            expect(wordCount).toBeGreaterThanOrEqual(18);
            expect(wordCount).toBeLessThanOrEqual(22);
        }
    });

    it('advances safely through the three enrollment steps', () => {
        expect(getVoiceEnrollmentStep(-1)).toMatchObject({
            completed: false,
            sampleNumber: 1,
            sentence: VOICE_ENROLLMENT_SENTENCES[0],
        });
        expect(getVoiceEnrollmentStep(1)).toMatchObject({
            completed: false,
            sampleNumber: 2,
            sentence: VOICE_ENROLLMENT_SENTENCES[1],
        });
        expect(getVoiceEnrollmentStep(3)).toEqual({
            completed: true,
            sampleNumber: 3,
            sentence: null,
        });
    });
});
