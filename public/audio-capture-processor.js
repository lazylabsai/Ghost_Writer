class GhostWriterAudioCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.sequence = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input.length || !input[0]?.length) return true;
    const length = input[0].length;
    const mono = new Float32Array(length);
    for (let channel = 0; channel < input.length; channel += 1) {
      const samples = input[channel];
      for (let index = 0; index < length; index += 1) mono[index] += samples[index] / input.length;
    }
    this.port.postMessage({
      samples: mono,
      sequence: this.sequence++,
      currentFrame,
      sampleRate,
    }, [mono.buffer]);
    return true;
  }
}

registerProcessor('ghost-writer-audio-capture', GhostWriterAudioCaptureProcessor);
