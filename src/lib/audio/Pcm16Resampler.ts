/**
 * Stateful linear resampler for mono Float32 Web Audio blocks. It preserves
 * the fractional position between blocks and emits canonical PCM16 16 kHz.
 */
export class Pcm16Resampler {
    private readonly ratio: number;
    private tail = new Float32Array(0);
    private position = 0;

    public constructor(
        private readonly sourceRate: number,
        private readonly targetRate = 16_000,
    ) {
        if (sourceRate <= 0 || targetRate <= 0) throw new Error('Sample rates must be positive.');
        this.ratio = sourceRate / targetRate;
    }

    public process(input: Float32Array): Uint8Array {
        if (!input.length) return new Uint8Array();
        const samples = new Float32Array(this.tail.length + input.length);
        samples.set(this.tail);
        samples.set(input, this.tail.length);
        const output: number[] = [];
        while (this.position + 1 < samples.length) {
            const left = Math.floor(this.position);
            const fraction = this.position - left;
            output.push(samples[left] + ((samples[left + 1] - samples[left]) * fraction));
            this.position += this.ratio;
        }
        const consumed = Math.floor(this.position);
        this.tail = samples.slice(Math.max(0, consumed));
        this.position -= consumed;

        const pcm = new Int16Array(output.length);
        for (let index = 0; index < output.length; index += 1) {
            const value = Math.max(-1, Math.min(1, output[index]));
            pcm[index] = value < 0 ? Math.round(value * 0x8000) : Math.round(value * 0x7fff);
        }
        return new Uint8Array(pcm.buffer);
    }
}
