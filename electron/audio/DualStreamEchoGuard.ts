const FRAME_MS = 20;
const SAMPLE_RATE = 16_000;
const FRAME_SAMPLES = Math.round((SAMPLE_RATE * FRAME_MS) / 1_000);
const FRAME_BYTES = FRAME_SAMPLES * 2;
const RING_RETENTION_MS = 9_000;
const MIN_LAG_MS = -100;
const MAX_LAG_MS = 450;
const SYSTEM_ACTIVE_RMS = 0.008;
const MIC_ACTIVE_RMS = 0.012;

export interface EchoEvaluationResult {
    isEcho: boolean;
    systemWasActive: boolean;
    maxCorrelation: number;
    bestLagMs: number;
    systemOverlapRatio: number;
    micToSystemRatio: number;
    reason?: 'correlated-speaker-bleed' | 'attenuated-speaker-bleed';
}

function computeNormalizedRms(pcm16: Buffer, byteOffset: number, byteLength: number): number {
    const sampleCount = Math.floor(byteLength / 2);
    if (sampleCount <= 0) return 0;

    let sumSquares = 0;
    for (let i = 0; i < sampleCount; i += 1) {
        const sample = pcm16.readInt16LE(byteOffset + i * 2) / 32768;
        sumSquares += sample * sample;
    }
    return Math.sqrt(sumSquares / sampleCount);
}

function extractEnvelopeFrames(pcm16: Buffer): number[] {
    const frames: number[] = [];
    const totalFrames = Math.floor(pcm16.length / FRAME_BYTES);
    for (let i = 0; i < totalFrames; i += 1) {
        frames.push(computeNormalizedRms(pcm16, i * FRAME_BYTES, FRAME_BYTES));
    }
    const remainder = pcm16.length % FRAME_BYTES;
    if (remainder >= 32) {
        frames.push(computeNormalizedRms(pcm16, totalFrames * FRAME_BYTES, remainder - (remainder % 2)));
    }
    return frames;
}

/**
 * Audio-level cross-stream envelope detector for dual-stream (This PC) mode.
 *
 * Compares the 20 ms RMS envelope of each microphone utterance against the
 * system loopback envelope across acoustic and Bluetooth delays (-100 ms..+450 ms)
 * so speaker bleed is rejected before STT without blocking user barge-in on
 * headphones or speech when system audio is silent.
 */
export class DualStreamEchoGuard {
    private systemBuckets = new Map<number, number>();
    private microphoneBuckets = new Map<number, number>();

    public reset(): void {
        this.systemBuckets.clear();
        this.microphoneBuckets.clear();
    }

    public recordFrame(source: 'system' | 'microphone', pcm16: Buffer, timestampMs = Date.now()): void {
        const envelope = extractEnvelopeFrames(pcm16);
        if (!envelope.length) return;

        const targetMap = source === 'system' ? this.systemBuckets : this.microphoneBuckets;
        const endBucket = Math.floor(timestampMs / FRAME_MS);
        const startBucket = endBucket - (envelope.length - 1);

        for (let i = 0; i < envelope.length; i += 1) {
            const bucket = startBucket + i;
            const prev = targetMap.get(bucket) ?? 0;
            if (envelope[i] > prev) {
                targetMap.set(bucket, envelope[i]);
            }
        }

        const cutoffBucket = endBucket - Math.ceil(RING_RETENTION_MS / FRAME_MS);
        for (const bucket of targetMap.keys()) {
            if (bucket < cutoffBucket) {
                targetMap.delete(bucket);
            } else {
                break;
            }
        }
    }

    public wasSystemAudioActive(
        startMs: number,
        endMs: number,
        leadPaddingMs = 450,
        trailPaddingMs = 150,
    ): boolean {
        const minBucket = Math.floor((startMs - leadPaddingMs) / FRAME_MS);
        const maxBucket = Math.ceil((endMs + trailPaddingMs) / FRAME_MS);
        for (let b = minBucket; b <= maxBucket; b += 1) {
            if ((this.systemBuckets.get(b) ?? 0) >= SYSTEM_ACTIVE_RMS) {
                return true;
            }
        }
        return false;
    }

    public evaluateMicrophoneUtterance(
        utterancePcm: Buffer,
        endTimestampMs = Date.now(),
    ): EchoEvaluationResult {
        const micEnvelope = extractEnvelopeFrames(utterancePcm);
        const n = micEnvelope.length;
        const durationMs = n * FRAME_MS;
        const startMs = endTimestampMs - durationMs;
        const systemWasActive = this.wasSystemAudioActive(startMs, endTimestampMs);

        if (n < 5 || !systemWasActive) {
            return {
                isEcho: false,
                systemWasActive,
                maxCorrelation: 0,
                bestLagMs: 0,
                systemOverlapRatio: 0,
                micToSystemRatio: 0,
            };
        }

        const endBucket = Math.floor(endTimestampMs / FRAME_MS);
        const micStartBucket = endBucket - (n - 1);

        let meanMic = 0;
        let activeMicCount = 0;
        let activeMicSum = 0;
        for (let i = 0; i < n; i += 1) {
            meanMic += micEnvelope[i];
            if (micEnvelope[i] >= MIC_ACTIVE_RMS) {
                activeMicCount += 1;
                activeMicSum += micEnvelope[i];
            }
        }
        meanMic /= n;

        if (activeMicCount === 0) {
            return {
                isEcho: false,
                systemWasActive,
                maxCorrelation: 0,
                bestLagMs: 0,
                systemOverlapRatio: 0,
                micToSystemRatio: 0,
            };
        }

        let micVar = 0;
        for (let i = 0; i < n; i += 1) {
            const diff = micEnvelope[i] - meanMic;
            micVar += diff * diff;
        }

        const minLagFrames = Math.floor(MIN_LAG_MS / FRAME_MS);
        const maxLagFrames = Math.ceil(MAX_LAG_MS / FRAME_MS);

        let bestCorrelation = -1;
        let bestLagFrames = 0;
        let bestOverlapRatio = 0;
        let bestMicToSystemRatio = 0;

        for (let lagFrames = minLagFrames; lagFrames <= maxLagFrames; lagFrames += 1) {
            let meanSys = 0;
            let overlapCount = 0;
            let overlappingSysSum = 0;

            for (let i = 0; i < n; i += 1) {
                const sysRms = this.systemBuckets.get(micStartBucket + i - lagFrames) ?? 0;
                meanSys += sysRms;
                if (micEnvelope[i] >= MIC_ACTIVE_RMS && sysRms >= SYSTEM_ACTIVE_RMS) {
                    overlapCount += 1;
                    overlappingSysSum += sysRms;
                }
            }
            meanSys /= n;

            let cov = 0;
            let sysVar = 0;
            for (let i = 0; i < n; i += 1) {
                const sysRms = this.systemBuckets.get(micStartBucket + i - lagFrames) ?? 0;
                const dm = micEnvelope[i] - meanMic;
                const ds = sysRms - meanSys;
                cov += dm * ds;
                sysVar += ds * ds;
            }

            const denom = Math.sqrt(micVar * sysVar);
            const correlation = denom > 1e-9 ? cov / denom : 0;
            const overlapRatio = overlapCount / activeMicCount;
            const micToSystemRatio = overlappingSysSum > 1e-6
                ? activeMicSum / overlappingSysSum
                : Number.POSITIVE_INFINITY;

            if (
                correlation > bestCorrelation + 1e-6
                || (Math.abs(correlation - bestCorrelation) <= 1e-6 && overlapRatio > bestOverlapRatio)
            ) {
                bestCorrelation = correlation;
                bestLagFrames = lagFrames;
                bestOverlapRatio = overlapRatio;
                bestMicToSystemRatio = micToSystemRatio;
            }
        }

        const maxCorrelation = Math.max(0, bestCorrelation);
        const bestLagMs = bestLagFrames * FRAME_MS;

        const isAcousticLagAcceptable = bestLagMs <= 140 || bestMicToSystemRatio <= 0.85;
        if (bestOverlapRatio >= 0.75 && maxCorrelation >= 0.70 && isAcousticLagAcceptable) {
            return {
                isEcho: true,
                systemWasActive,
                maxCorrelation,
                bestLagMs,
                systemOverlapRatio: bestOverlapRatio,
                micToSystemRatio: bestMicToSystemRatio,
                reason: 'correlated-speaker-bleed',
            };
        }

        if (bestOverlapRatio >= 0.85 && maxCorrelation >= 0.55 && bestMicToSystemRatio <= 0.65) {
            return {
                isEcho: true,
                systemWasActive,
                maxCorrelation,
                bestLagMs,
                systemOverlapRatio: bestOverlapRatio,
                micToSystemRatio: bestMicToSystemRatio,
                reason: 'attenuated-speaker-bleed',
            };
        }

        return {
            isEcho: false,
            systemWasActive,
            maxCorrelation,
            bestLagMs,
            systemOverlapRatio: bestOverlapRatio,
            micToSystemRatio: bestMicToSystemRatio,
        };
    }
}
