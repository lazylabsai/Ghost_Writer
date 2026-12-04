import { describe, expect, it } from 'vitest';
import { PcmUtteranceSegmenter } from '../../electron/audio/PcmUtteranceSegmenter';
import { TranscriptSegmentRegistry } from '../../electron/audio/TranscriptSegmentRegistry';
import { Pcm16Resampler } from '../../src/lib/audio/Pcm16Resampler';
import { buildDeepgramStreamingUrl } from '../../electron/audio/DeepgramStreamingSTT';
import { DualStreamEchoGuard } from '../../electron/audio/DualStreamEchoGuard';
import {
    findRetroactiveEchoUserSegments,
    isLikelyEchoTranscript,
} from '../../electron/audio/echoSuppression';

function pcm(amplitude: number, milliseconds: number, sampleRate = 16_000): Buffer {
    const samples = Math.round(sampleRate * milliseconds / 1_000);
    const output = Buffer.alloc(samples * 2);
    for (let index = 0; index < samples; index += 1) {
        output.writeInt16LE(Math.round(Math.sin(index / 8) * amplitude), index * 2);
    }
    return output;
}

function modulatedEnvelopePcm(amplitudesPer20ms: number[], sampleRate = 16_000): Buffer {
    const frameSamples = Math.round(sampleRate * 20 / 1_000);
    const output = Buffer.alloc(amplitudesPer20ms.length * frameSamples * 2);
    let offset = 0;
    for (const amp of amplitudesPer20ms) {
        for (let i = 0; i < frameSamples; i += 1) {
            output.writeInt16LE(Math.round(Math.sin(i / 6) * amp), offset);
            offset += 2;
        }
    }
    return output;
}

describe('meeting audio reliability primitives', () => {
    it('finalizes one stable VAD utterance with the original PCM buffer', () => {
        const vad = new PcmUtteranceSegmenter();
        const utterances = [
            ...vad.push(pcm(0, 200)),
            ...vad.push(pcm(8_000, 700)),
            ...vad.push(pcm(0, 700)),
        ];
        expect(utterances).toHaveLength(1);
        expect(utterances[0].segmentId).toMatch(/^[0-9a-f-]{36}$/);
        expect(utterances[0].pcm.length).toBeGreaterThan(pcm(8_000, 700).length);
    });

    it('keeps interim, final, and replayed final on one segment ID', () => {
        const registry = new TranscriptSegmentRegistry();
        const base = { source: 'microphone' as const, startTimestamp: 1_000, endTimestamp: 2_000 };
        const interim = registry.resolve({ ...base, final: false });
        const final = registry.resolve({ ...base, endTimestamp: 2_300, final: true });
        const replay = registry.resolve({ ...base, endTimestamp: 2_300, final: true });
        expect(final.segmentId).toBe(interim.segmentId);
        expect(final.revision).toBeGreaterThan(interim.revision);
        expect(replay.segmentId).toBe(final.segmentId);
        expect(replay.duplicateFinal).toBe(true);
    });

    it('resamples 48 kHz blocks to canonical 16 kHz PCM16', () => {
        const resampler = new Pcm16Resampler(48_000);
        const block = Float32Array.from({ length: 4_800 }, (_, index) => Math.sin(index / 10) * 0.5);
        const output = resampler.process(block);
        expect(output.byteLength).toBeGreaterThanOrEqual(3_196);
        expect(output.byteLength).toBeLessThanOrEqual(3_202);
    });

    it('uses only Deepgram diarize_model=latest', () => {
        const url = new URL(buildDeepgramStreamingUrl(16_000, 1, 'en-US'));
        expect(url.searchParams.get('diarize_model')).toBe('latest');
        expect(url.searchParams.has('diarize')).toBe(false);
    });

    it('suppresses speaker bleed across laptop, external speaker, and Bluetooth AirPods delays', () => {
        const speechEnvelope = [
            0, 0, 0, 0, 0,
            6000, 9000, 11000, 8000, 2000,
            0, 0,
            7000, 10500, 12000, 9000, 4000,
            0, 0, 0, 0, 0,
        ];
        const sysPcm = modulatedEnvelopePcm(speechEnvelope);
        const sysEndMs = 10_000;

        for (const [delayMs, scale] of [[40, 0.5], [100, 0.35], [300, 0.5]]) {
            const guard = new DualStreamEchoGuard();
            guard.recordFrame('system', sysPcm, sysEndMs);
            const bleedPcm = modulatedEnvelopePcm(speechEnvelope.map((v) => Math.round(v * scale)));
            const res = guard.evaluateMicrophoneUtterance(bleedPcm, sysEndMs + delayMs);
            expect(res.systemWasActive).toBe(true);
            expect(res.isEcho).toBe(true);
            expect(Math.abs(res.bestLagMs - delayMs)).toBeLessThanOrEqual(20);
        }
    });

    it('preserves user barge-in speech, turn-taking replies, and user speech during silence', () => {
        const guard = new DualStreamEchoGuard();
        const sysBargeInEnvelope = [
            0, 0, 10000, 11000, 10000, 9000, 10500, 10000, 9500, 11000,
            10000, 9000, 0, 0, 10000, 11000, 9500, 9000, 0, 0,
        ];
        const userBargeInEnvelope = [
            0, 0, 0, 0, 0, 0, 12000, 14000, 13000, 0,
            0, 13500, 14000, 12000, 0, 0, 0, 11500, 13000, 0,
        ];

        guard.recordFrame('system', modulatedEnvelopePcm(sysBargeInEnvelope), 20_000);
        const bargeIn = guard.evaluateMicrophoneUtterance(
            modulatedEnvelopePcm(userBargeInEnvelope),
            20_000,
        );
        expect(bargeIn.isEcho).toBe(false);

        const turnTakingGuard = new DualStreamEchoGuard();
        const sysQuestion = [
            0, 0, 9000, 10000, 9500, 0, 0, 9000, 10000, 8000,
            0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
        ];
        const userReplyAfterPause = [
            0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
            12000, 14000, 13000, 12500, 0, 11000, 13500, 12000, 0, 0,
        ];
        turnTakingGuard.recordFrame('system', modulatedEnvelopePcm(sysQuestion), 25_000);
        const turnReply = turnTakingGuard.evaluateMicrophoneUtterance(
            modulatedEnvelopePcm(userReplyAfterPause),
            25_000,
        );
        expect(turnReply.isEcho).toBe(false);

        const quietGuard = new DualStreamEchoGuard();
        const quietResult = quietGuard.evaluateMicrophoneUtterance(
            modulatedEnvelopePcm(userBargeInEnvelope),
            30_000,
        );
        expect(quietResult.systemWasActive).toBe(false);
        expect(quietResult.isEcho).toBe(false);
    });

    it('retroactively flags user bleed that finalizes before the longer interviewer utterance', () => {
        const userTs = 1_796_356_484_744;
        const interviewerTs = 1_796_356_491_264;
        const interviewerFull = "They're all kind of called 5.5 because that's the most recent version, but in the future we'll see six and we will see seven and eight. Now we also do have another model that's even more intelligent and it's called Fable, but for right now you can say that the majority of work, even Opus is overkill.";

        const matchedIds = findRetroactiveEchoUserSegments(
            interviewerFull,
            [
                { segmentId: 'u1', text: 'Now we also do have another model.', timestamp: userTs, activeSystemAudio: true },
                { segmentId: 'u2', text: 'But for right now.', timestamp: userTs + 3340, activeSystemAudio: true },
                { segmentId: 'u3', text: 'Usually cheaper than Opus, but Opus won the task.', timestamp: userTs + 4500, activeSystemAudio: true },
            ],
            interviewerTs,
            15_000,
        );
        expect(matchedIds).toEqual(['u1', 'u2']);

        expect(
            isLikelyEchoTranscript(
                'But the way I think about them is',
                [{ text: 'But the way I think about them is like', timestamp: interviewerTs + 5000, final: true }],
                interviewerTs + 4300,
                15_000,
                { activeSystemAudio: true },
            ),
        ).toBe(true);
    });
});
