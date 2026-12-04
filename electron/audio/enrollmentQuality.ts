export interface EnrollmentSampleQuality {
    durationMs: number;
    speechDurationMs: number;
    rms: number;
    clippingRatio: number;
    snrDb: number;
    silencePercentage: number;
}

export function analyzeEnrollmentSample(
    pcm: Buffer,
    sampleRate = 16_000,
): EnrollmentSampleQuality {
    const sampleCount = Math.floor(pcm.length / 2);
    if (!sampleCount) throw new Error('the recording is empty');
    const frameSamples = Math.round(sampleRate * 0.02);
    const frameRms: number[] = [];
    let totalSquares = 0;
    let clipped = 0;
    for (let offset = 0; offset < sampleCount; offset += frameSamples) {
        const end = Math.min(sampleCount, offset + frameSamples);
        let squares = 0;
        for (let index = offset; index < end; index += 1) {
            const value = pcm.readInt16LE(index * 2) / 32768;
            squares += value * value;
            totalSquares += value * value;
            if (Math.abs(value) >= 0.976) clipped += 1;
        }
        frameRms.push(Math.sqrt(squares / Math.max(1, end - offset)));
    }
    const sorted = [...frameRms].sort((left, right) => left - right);
    const percentile = (ratio: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * ratio))] || 0;
    const noiseRms = Math.max(0.0005, percentile(0.2));
    const speechThreshold = Math.max(0.012, noiseRms * 2.8);
    const speechFrames = frameRms.filter((value) => value >= speechThreshold);
    const speechRms = speechFrames.length
        ? Math.sqrt(speechFrames.reduce((sum, value) => sum + (value * value), 0) / speechFrames.length)
        : 0;
    return {
        durationMs: Math.round(sampleCount / sampleRate * 1_000),
        speechDurationMs: Math.round(speechFrames.length * 20),
        rms: Math.sqrt(totalSquares / sampleCount),
        clippingRatio: clipped / sampleCount,
        snrDb: 20 * Math.log10(Math.max(speechRms, 0.0005) / noiseRms),
        silencePercentage: Math.round((1 - (speechFrames.length / Math.max(1, frameRms.length))) * 100),
    };
}

export function getEnrollmentQualityError(quality: EnrollmentSampleQuality): string | null {
    if (quality.durationMs < 7_500) return 'the recording ended too early; record the full eight seconds';
    if (quality.speechDurationMs < 3_000) return 'not enough clear speech was detected; read the full sentence';
    if (quality.rms < 0.012) return 'your voice is too quiet; move closer to the microphone';
    if (quality.clippingRatio > 0.01) return 'the microphone is clipping; lower its gain or move farther away';
    if (quality.snrDb < 8) return 'background noise is too loud; move to a quieter room';
    if (quality.silencePercentage > 70) return 'too much of the sample is silent; read at a natural, steady pace';
    if (quality.silencePercentage < 5) return 'continuous background sound was detected; record in a quieter room';
    return null;
}
