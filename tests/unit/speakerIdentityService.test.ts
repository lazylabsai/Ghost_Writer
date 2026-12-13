import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../electron/services/CredentialsManager', () => ({
    CredentialsManager: {
        getInstance: vi.fn(),
    },
}));

vi.mock('../../electron/audio/DiarizationModelManager', () => ({
    DiarizationModelManager: {
        getInstance: vi.fn(),
    },
}));

import { SpeakerIdentityService } from '../../electron/audio/SpeakerIdentityService';

describe('SpeakerIdentityService embedding buffers', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('requests V8-owned embedding output from sherpa in Electron', () => {
        const stream = {
            acceptWaveform: vi.fn(),
        };
        const compute = vi.fn(() => new Float32Array([0.25, 0.5, 0.75]));
        const service = new SpeakerIdentityService();

        Object.assign(service, {
            extractor: {
                createStream: vi.fn(() => stream),
                compute,
            },
        });

        const computeEmbedding = (
            service as unknown as {
                computeEmbedding(pcm: Buffer, sampleRate: number): number[];
            }
        ).computeEmbedding.bind(service);

        const embedding = computeEmbedding(Buffer.from([0, 0, 0, 64]), 16_000);

        expect(stream.acceptWaveform).toHaveBeenCalledTimes(1);
        expect(compute).toHaveBeenCalledWith(stream, false);
        expect(embedding).toEqual([0.25, 0.5, 0.75]);
    });
});
