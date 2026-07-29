interface AudioChunk {
    startByte: number;
    endByte: number;
    data: Buffer;
}

/**
 * Keeps a bounded copy of raw PCM while preserving stream-relative offsets.
 * STT timestamps can therefore extract the exact utterance audio used for
 * speaker identity without maintaining a second, drifting segmentation clock.
 */
export class AudioRingBuffer {
    private chunks: AudioChunk[] = [];
    private totalBytesWritten = 0;

    public constructor(
        private readonly sampleRate: number,
        private readonly channels = 1,
        private readonly maxDurationSeconds = 120,
    ) {}

    public append(data: Buffer): void {
        if (!data.length) return;
        const startByte = this.totalBytesWritten;
        this.totalBytesWritten += data.length;
        this.chunks.push({
            startByte,
            endByte: this.totalBytesWritten,
            data: Buffer.from(data),
        });
        this.prune();
    }

    public getRecent(durationSeconds: number): Buffer {
        const endSeconds = this.bytesToSeconds(this.totalBytesWritten);
        return this.slice(Math.max(0, endSeconds - durationSeconds), endSeconds);
    }

    public slice(startSeconds: number, endSeconds: number): Buffer {
        const startByte = this.alignSample(this.secondsToBytes(Math.max(0, startSeconds)));
        const endByte = this.alignSample(this.secondsToBytes(Math.max(startSeconds, endSeconds)));
        const pieces: Buffer[] = [];

        for (const chunk of this.chunks) {
            if (chunk.endByte <= startByte) continue;
            if (chunk.startByte >= endByte) break;
            const localStart = Math.max(0, startByte - chunk.startByte);
            const localEnd = Math.min(chunk.data.length, endByte - chunk.startByte);
            if (localEnd > localStart) {
                pieces.push(chunk.data.subarray(localStart, localEnd));
            }
        }
        return Buffer.concat(pieces);
    }

    public reset(): void {
        this.chunks = [];
        this.totalBytesWritten = 0;
    }

    private prune(): void {
        const retainedBytes = this.secondsToBytes(this.maxDurationSeconds);
        const earliestByte = Math.max(0, this.totalBytesWritten - retainedBytes);
        while (this.chunks.length && this.chunks[0].endByte <= earliestByte) {
            this.chunks.shift();
        }
    }

    private secondsToBytes(seconds: number): number {
        return Math.round(seconds * this.sampleRate * this.channels * 2);
    }

    private bytesToSeconds(bytes: number): number {
        return bytes / (this.sampleRate * this.channels * 2);
    }

    private alignSample(byteOffset: number): number {
        return byteOffset - (byteOffset % 2);
    }
}
