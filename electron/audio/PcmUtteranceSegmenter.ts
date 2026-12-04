import crypto from 'crypto';

export interface PcmUtterance {
    segmentId: string;
    pcm: Buffer;
    startSeconds: number;
    endSeconds: number;
    capturedAt: number;
    speechDurationMs: number;
    silenceRatio: number;
}

export interface PcmUtteranceSegmenterOptions {
    sampleRate?: number;
    frameMs?: number;
    preRollMs?: number;
    endSilenceMs?: number;
    minSpeechMs?: number;
    maxUtteranceMs?: number;
}

/**
 * One PCM16 mono VAD boundary source for both local STT and speaker identity.
 * The emitted Buffer is immutable by convention and must be passed unchanged
 * to both consumers.
 */
export class PcmUtteranceSegmenter {
    private readonly sampleRate: number;
    private readonly frameSamples: number;
    private readonly preRollFrames: number;
    private readonly endSilenceFrames: number;
    private readonly minSpeechFrames: number;
    private readonly maxFrames: number;
    private pending = Buffer.alloc(0);
    private preRoll: Buffer[] = [];
    private active: Buffer[] = [];
    private activeId: string | null = null;
    private activeStartSample = 0;
    private processedSamples = 0;
    private silenceFrames = 0;
    private speechFrames = 0;
    private noiseFloor = 0.006;

    public constructor(options: PcmUtteranceSegmenterOptions = {}) {
        this.sampleRate = options.sampleRate || 16_000;
        const frameMs = options.frameMs || 20;
        this.frameSamples = Math.round(this.sampleRate * frameMs / 1_000);
        this.preRollFrames = Math.ceil((options.preRollMs || 200) / frameMs);
        this.endSilenceFrames = Math.ceil((options.endSilenceMs || 650) / frameMs);
        this.minSpeechFrames = Math.ceil((options.minSpeechMs || 300) / frameMs);
        this.maxFrames = Math.ceil((options.maxUtteranceMs || 15_000) / frameMs);
    }

    public push(pcm: Buffer, capturedAt = Date.now()): PcmUtterance[] {
        if (!pcm.length) return [];
        this.pending = this.pending.length ? Buffer.concat([this.pending, pcm]) : Buffer.from(pcm);
        const frameBytes = this.frameSamples * 2;
        const output: PcmUtterance[] = [];
        while (this.pending.length >= frameBytes) {
            const frame = Buffer.from(this.pending.subarray(0, frameBytes));
            this.pending = this.pending.subarray(frameBytes);
            const rms = this.rms(frame);
            const speech = rms >= Math.max(0.012, this.noiseFloor * 2.8);
            if (!speech) this.noiseFloor = (this.noiseFloor * 0.97) + (rms * 0.03);

            if (!this.activeId) {
                this.preRoll.push(frame);
                if (this.preRoll.length > this.preRollFrames) this.preRoll.shift();
                if (speech) {
                    this.activeId = crypto.randomUUID();
                    this.active = this.preRoll.map((item) => Buffer.from(item));
                    this.activeStartSample = Math.max(0, this.processedSamples - ((this.active.length - 1) * this.frameSamples));
                    this.speechFrames = 1;
                    this.silenceFrames = 0;
                    this.preRoll = [];
                }
            } else {
                this.active.push(frame);
                if (speech) {
                    this.speechFrames += 1;
                    this.silenceFrames = 0;
                } else {
                    this.silenceFrames += 1;
                }
                if (this.silenceFrames >= this.endSilenceFrames || this.active.length >= this.maxFrames) {
                    const result = this.finalize(capturedAt);
                    if (result) output.push(result);
                }
            }
            this.processedSamples += this.frameSamples;
        }
        return output;
    }

    public flush(capturedAt = Date.now()): PcmUtterance | null {
        if (this.pending.length && this.activeId) {
            const aligned = Buffer.alloc(Math.ceil(this.pending.length / 2) * 2);
            this.pending.copy(aligned);
            this.active.push(aligned);
            this.processedSamples += aligned.length / 2;
        }
        this.pending = Buffer.alloc(0);
        return this.finalize(capturedAt);
    }

    public reset(): void {
        this.pending = Buffer.alloc(0);
        this.preRoll = [];
        this.active = [];
        this.activeId = null;
        this.activeStartSample = 0;
        this.processedSamples = 0;
        this.silenceFrames = 0;
        this.speechFrames = 0;
        this.noiseFloor = 0.006;
    }

    private finalize(capturedAt: number): PcmUtterance | null {
        if (!this.activeId) return null;
        const id = this.activeId;
        const chunks = this.active;
        const speechFrames = this.speechFrames;
        const endSample = this.activeStartSample + chunks.reduce((sum, chunk) => sum + chunk.length / 2, 0);
        this.activeId = null;
        this.active = [];
        this.silenceFrames = 0;
        this.speechFrames = 0;
        if (speechFrames < this.minSpeechFrames) return null;
        const pcm = Buffer.concat(chunks);
        return {
            segmentId: id,
            pcm,
            startSeconds: this.activeStartSample / this.sampleRate,
            endSeconds: endSample / this.sampleRate,
            capturedAt,
            speechDurationMs: Math.round(speechFrames * this.frameSamples / this.sampleRate * 1_000),
            silenceRatio: Math.max(0, 1 - (speechFrames / Math.max(1, chunks.length))),
        };
    }

    private rms(frame: Buffer): number {
        let sumSquares = 0;
        const count = Math.floor(frame.length / 2);
        for (let index = 0; index < count; index += 1) {
            const sample = frame.readInt16LE(index * 2) / 32768;
            sumSquares += sample * sample;
        }
        return Math.sqrt(sumSquares / Math.max(1, count));
    }
}
