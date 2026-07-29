/**
 * WebAudioFallback - Renderer-side audio capture fallback
 * 
 * Uses standard Web APIs (getDisplayMedia, getUserMedia) to capture audio
 * when the native Rust module fails to load or initialize.
 */

export class WebAudioFallback {
    private static instance: WebAudioFallback;
    private captures = new Map<'system' | 'microphone', {
        stream: MediaStream;
        audioContext: AudioContext;
        processor: ScriptProcessorNode;
        source: MediaStreamAudioSourceNode;
    }>();

    private constructor() { }

    public static getInstance(): WebAudioFallback {
        if (!WebAudioFallback.instance) {
            WebAudioFallback.instance = new WebAudioFallback();
        }
        return WebAudioFallback.instance;
    }

    /**
     * Start capturing system audio via getDisplayMedia
     */
    public async startSystemCapture(): Promise<void> {
        try {
            console.log('[WebAudioFallback] Requesting display media for system audio...');
            const stream = await navigator.mediaDevices.getDisplayMedia({
                video: true, // Required for getDisplayMedia, but we only want audio
                audio: {
                    echoCancellation: false,
                    noiseSuppression: false,
                    autoGainControl: false
                }
            });

            const audioTracks = stream.getAudioTracks();
            if (audioTracks.length === 0) {
                stream.getTracks().forEach((track) => track.stop());
                throw new Error('No audio track found in display media stream');
            }

            await this.setupProcessor('system', stream);
            console.log('[WebAudioFallback] System audio capture started.');
        } catch (err) {
            console.error('[WebAudioFallback] Failed to start system capture:', err);
            throw err;
        }
    }

    /**
     * Start capturing microphone audio via getUserMedia
     */
    public async startMicCapture(): Promise<void> {
        try {
            console.log('[WebAudioFallback] Requesting user media for microphone...');
            const micStream = await navigator.mediaDevices.getUserMedia({
                audio: {
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true
                }
            });

            await this.setupProcessor('microphone', micStream);
            console.log('[WebAudioFallback] Microphone capture started.');
        } catch (err) {
            console.error('[WebAudioFallback] Failed to start mic capture:', err);
            throw err;
        }
    }

    private async setupProcessor(sourceType: 'system' | 'microphone', stream: MediaStream): Promise<void> {
        this.stop(sourceType);
        const audioContext = new AudioContext({ sampleRate: 16000 });
        const source = audioContext.createMediaStreamSource(stream);

        // Use 2 channels input to capture stereo system audio, out 1 channel mono
        const processor = audioContext.createScriptProcessor(4096, 2, 1);

        processor.onaudioprocess = (e) => {
            const left = e.inputBuffer.getChannelData(0);
            const right = e.inputBuffer.numberOfChannels > 1 ? e.inputBuffer.getChannelData(1) : left;

            // Convert Stereo Float32 to Mono Int16 PCM
            const pcmData = new Int16Array(left.length);
            for (let i = 0; i < left.length; i++) {
                // Sum and average channels for mono
                const s = Math.max(-1, Math.min(1, (left[i] + right[i]) / 2));
                pcmData[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
            }

            // Stream to Main process
            if (window.electronAPI?.sendRawAudio) {
                window.electronAPI.sendRawAudio({
                    source: sourceType,
                    pcm: new Uint8Array(pcmData.buffer),
                    sampleRate: audioContext.sampleRate,
                    channels: 1,
                    capturedAt: Date.now(),
                });
            }
        };

        source.connect(processor);
        processor.connect(audioContext.destination);
        this.captures.set(sourceType, { stream, audioContext, processor, source });
    }

    public stop(sourceType?: 'system' | 'microphone'): void {
        const targets = sourceType
            ? [[sourceType, this.captures.get(sourceType)] as const]
            : Array.from(this.captures.entries());
        for (const [key, capture] of targets) {
            if (!capture) continue;
            capture.processor.disconnect();
            capture.source.disconnect();
            capture.stream.getTracks().forEach((track) => track.stop());
            void capture.audioContext.close();
            this.captures.delete(key);
        }
    }
}
