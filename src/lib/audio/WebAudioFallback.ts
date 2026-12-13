import { Pcm16Resampler } from './Pcm16Resampler';
import type { AudioSource, RawAudioFrame } from '../../../shared/meetingTypes';

interface FallbackCapture {
    stream: MediaStream;
    audioContext: AudioContext;
    node: AudioWorkletNode;
    source: MediaStreamAudioSourceNode;
    sink: GainNode;
    resampler: Pcm16Resampler;
    captureId: string;
    sequence: number;
    queue: RawAudioFrame[];
    sending: boolean;
    stopped: boolean;
}

const MAX_QUEUED_FRAMES = 8;

/**
 * Renderer audio fallback used only when native Windows capture is unavailable.
 * AudioWorklet keeps capture off the UI thread, and every frame is resampled to
 * PCM16 16 kHz mono before crossing IPC.
 */
export class WebAudioFallback {
    private static instance: WebAudioFallback;
    private captures = new Map<AudioSource, FallbackCapture>();

    private constructor() {}

    public static getInstance(): WebAudioFallback {
        if (!WebAudioFallback.instance) WebAudioFallback.instance = new WebAudioFallback();
        return WebAudioFallback.instance;
    }

    public async startSystemCapture(): Promise<void> {
        const stream = await navigator.mediaDevices.getDisplayMedia({
            video: true,
            audio: {
                echoCancellation: false,
                noiseSuppression: false,
                autoGainControl: false,
            },
        });
        if (!stream.getAudioTracks().length) {
            stream.getTracks().forEach((track) => track.stop());
            throw new Error('The shared display did not include audio. Enable Share audio and try again.');
        }
        await this.setupProcessor('system', stream);
    }

    public async startMicCapture(deviceId?: string, deviceName?: string): Promise<void> {
        const browserDeviceId = await this.resolveBrowserMicrophone(deviceId, deviceName);
        const selectedDevice = browserDeviceId
            ? { exact: browserDeviceId }
            : undefined;
        const stream = await navigator.mediaDevices.getUserMedia({
            audio: {
                ...(selectedDevice ? { deviceId: selectedDevice } : {}),
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
                channelCount: 1,
            },
        });
        await this.setupProcessor('microphone', stream);
    }

    private async resolveBrowserMicrophone(deviceId?: string, deviceName?: string): Promise<string | undefined> {
        if (!deviceId || deviceId === 'default') return undefined;
        const devices = (await navigator.mediaDevices.enumerateDevices())
            .filter((device) => device.kind === 'audioinput');
        const exact = devices.find((device) => device.deviceId === deviceId);
        if (exact) return exact.deviceId;
        const normalizedName = String(deviceName || '').trim().toLocaleLowerCase();
        const labelMatch = normalizedName
            ? devices.find((device) => {
                const label = device.label.trim().toLocaleLowerCase();
                if (!label) return false;
                return label === normalizedName || label.includes(normalizedName) || normalizedName.includes(label);
            })
            : undefined;
        if (labelMatch) return labelMatch.deviceId;
        void window.electronAPI?.reportAudioFallbackIssue?.(
            'microphone',
            'The selected native microphone could not be mapped to the fallback capture device. Using the Windows default microphone.',
        );
        return undefined;
    }

    private async setupProcessor(sourceType: AudioSource, stream: MediaStream): Promise<void> {
        this.stop(sourceType);
        const audioContext = new AudioContext();
        await audioContext.audioWorklet.addModule('/audio-capture-processor.js');
        if (audioContext.state === 'suspended') await audioContext.resume();
        const source = audioContext.createMediaStreamSource(stream);
        const node = new AudioWorkletNode(audioContext, 'ghost-writer-audio-capture', {
            numberOfInputs: 1,
            numberOfOutputs: 1,
            outputChannelCount: [1],
        });
        const sink = audioContext.createGain();
        sink.gain.value = 0;
        source.connect(node);
        node.connect(sink);
        sink.connect(audioContext.destination);

        const capture: FallbackCapture = {
            stream,
            audioContext,
            node,
            source,
            sink,
            resampler: new Pcm16Resampler(audioContext.sampleRate),
            captureId: crypto.randomUUID(),
            sequence: 0,
            queue: [],
            sending: false,
            stopped: false,
        };
        const epochMs = Date.now() - (audioContext.currentTime * 1_000);
        node.port.onmessage = (event: MessageEvent<{
            samples: Float32Array;
            currentFrame: number;
            sampleRate: number;
        }>) => {
            const pcm = capture.resampler.process(new Float32Array(event.data.samples));
            if (!pcm.byteLength || capture.stopped) return;
            const capturedAt = Math.round(epochMs + (event.data.currentFrame / event.data.sampleRate * 1_000));
            this.enqueue(sourceType, capture, {
                source: sourceType,
                pcm,
                sampleRate: 16_000,
                channels: 1,
                capturedAt,
                captureId: capture.captureId,
                sequence: capture.sequence++,
            });
        };
        node.onprocessorerror = () => {
            void window.electronAPI?.reportAudioFallbackIssue?.(
                sourceType,
                'Audio fallback processor stopped. Re-select the audio device.',
            );
        };
        for (const track of stream.getTracks()) {
            track.addEventListener('ended', () => {
                if (!capture.stopped) {
                    void window.electronAPI?.reportAudioFallbackIssue?.(
                        sourceType,
                        sourceType === 'microphone'
                            ? 'Microphone was unplugged or permission was revoked. Reconnect it and restart capture.'
                            : 'Shared meeting audio ended. Share the meeting window with audio again.',
                    );
                }
            });
        }
        this.captures.set(sourceType, capture);
    }

    private enqueue(source: AudioSource, capture: FallbackCapture, frame: RawAudioFrame): void {
        if (capture.queue.length >= MAX_QUEUED_FRAMES) {
            capture.queue.shift();
            void window.electronAPI?.reportAudioFallbackIssue?.(
                source,
                'Audio processing fell behind. One fallback frame was dropped.',
            );
        }
        capture.queue.push(frame);
        void this.drain(capture);
    }

    private async drain(capture: FallbackCapture): Promise<void> {
        if (capture.sending) return;
        capture.sending = true;
        try {
            while (capture.queue.length && !capture.stopped) {
                const frame = capture.queue.shift();
                if (!frame) continue;
                const acknowledgement = await window.electronAPI?.sendRawAudio?.(frame);
                if (acknowledgement && !acknowledgement.accepted) {
                    capture.queue = [];
                    break;
                }
            }
        } finally {
            capture.sending = false;
        }
    }

    public stop(sourceType?: AudioSource): void {
        const targets = sourceType
            ? [[sourceType, this.captures.get(sourceType)] as const]
            : Array.from(this.captures.entries());
        for (const [key, capture] of targets) {
            if (!capture) continue;
            capture.stopped = true;
            capture.queue = [];
            capture.node.port.onmessage = null;
            capture.node.disconnect();
            capture.source.disconnect();
            capture.sink.disconnect();
            capture.stream.getTracks().forEach((track) => track.stop());
            void capture.audioContext.close();
            this.captures.delete(key);
        }
    }
}
