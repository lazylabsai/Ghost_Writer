import { describe, expect, it } from 'vitest';
import { analyzeEnrollmentSample, getEnrollmentQualityError } from '../../electron/audio/enrollmentQuality';

function sampleWithSpeech(speechAmplitude: number): Buffer {
    const rate = 16_000;
    const output = Buffer.alloc(rate * 8 * 2);
    for (let index = 0; index < rate * 8; index += 1) {
        const speaking = index >= rate && index < rate * 7;
        const value = speaking ? Math.round(Math.sin(index / 9) * speechAmplitude) : 20;
        output.writeInt16LE(value, index * 2);
    }
    return output;
}

describe('voice enrollment quality', () => {
    it('accepts an eight-second sample with clear speech and quiet margins', () => {
        const quality = analyzeEnrollmentSample(sampleWithSpeech(7_000));
        expect(quality.speechDurationMs).toBeGreaterThan(3_000);
        expect(getEnrollmentQualityError(quality)).toBeNull();
    });

    it('explains a sample that is too quiet', () => {
        const quality = analyzeEnrollmentSample(sampleWithSpeech(100));
        expect(getEnrollmentQualityError(quality)).toMatch(/not enough|quiet/i);
    });
});
