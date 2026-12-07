import { EventEmitter } from 'events';
import { LocalSttModelManager } from './LocalSttModelManager';
import { resolveLocalSttChunkIntervalMs, resolveMinBufferBytesForInterval } from '../utils/localSttTiming';
import type { NativeLocalTranscriptionEngine, NativeTranscriptionResult } from './nativeAudioTypes';
import { getErrorMessage } from '../../shared/errorUtils';

const SILENCE_RMS_THRESHOLD = 300;
const NON_SPEECH_TRANSCRIPT_PATTERNS = [
    /^\[(?:MUSIC(?: PLAYING)?|PHONE RINGING|NOISE|END PLAYBACK|APPLAUSE|LAUGHTER|INAUDIBLE|SILENCE|BLANK_AUDIO)\]$/i,
    /^\((?:music|upbeat music|gentle music|ambient noise|noise|mouse clicking|keyboard clicking|clicking|tapping|phone ringing|computer chimes|silence)\)$/i,
    /^(?:music|gentle music|upbeat music|speaking in foreign language|foreign speech|low chatter|\[blank_audio\])$/i,
];
const ONNX_ENGINE_TYPES = new Set([
    'parakeet',
    'moonshine',
    'moonshine-streaming',
    'sense-voice',
    'gigaam',
    'canary',
    'cohere',
]);
const directMlRuntimeFallbackModels = new Set<string>();

let sharedEngine: NativeLocalTranscriptionEngine | null = null;
let sharedLoadedModelId: string | null = null;
let sharedLoadedAccelKey: string | null = null;
let sharedLoadPromise: Promise<void> | null = null;
let sharedLoadKey: string | null = null;
let sharedRefCount = 0;

export class LocalNativeSTT extends EventEmitter {
    public readonly prefersUtteranceInput = true;
    private manager = LocalSttModelManager.getInstance();
    private chunks: Buffer[] = [];
    private totalBufferedBytes = 0;
    private processTimer: NodeJS.Timeout | null = null;
    private isActive = false;
    private isProcessing = false;
    private sampleRate = 16000;
    private numChannels = 1;
    private processIntervalMs = resolveLocalSttChunkIntervalMs();
    private minBufferBytes = resolveMinBufferBytesForInterval(this.processIntervalMs);
    private language = 'en';
    private totalBytesProcessed = 0;
    private utteranceQueue: Promise<void> = Promise.resolve();

    public async checkHealth(): Promise<{ success: boolean; error?: string }> {
        try {
            const NativeModule = require('ghost-writer-audio');
            if (!NativeModule.LocalTranscriptionEngine) {
                return { success: false, error: 'Native local STT bridge is not exported by ghost-writer-audio' };
            }
            const selected = this.manager.getSelectedModel();
            if (!this.manager.isReady()) {
                return { success: false, error: `Selected local native STT model is not downloaded: ${selected.name}` };
            }
            return { success: true };
        } catch (error: unknown) {
            return { success: false, error: getErrorMessage(error) };
        }
    }

    public getIsAvailable(): boolean {
        return this.manager.isReady();
    }

    public setSampleRate(rate: number): void {
        this.sampleRate = rate;
    }

    public setAudioChannelCount(count: number): void {
        this.numChannels = count;
    }

    public setRecognitionLanguage(key: string): void {
        this.language = key || 'en';
    }

    public setCredentials(_keyFilePath: string): void {}

    public async start(): Promise<void> {
        if (this.isActive) return;
        await this.ensureEngineLoaded();
        this.isActive = true;
        sharedRefCount++;
        this.processTimer = setInterval(() => {
            this.processBufferedAudio().catch((error) => {
                this.emit('error', error instanceof Error ? error : new Error(String(error)));
            });
        }, this.processIntervalMs);
        this.emit('ready');
    }

    public async stop(): Promise<void> {
        this.isActive = false;
        if (this.processTimer) {
            clearInterval(this.processTimer);
            this.processTimer = null;
        }
        if (this.totalBufferedBytes > 0) {
            await this.processBufferedAudio();
        }
        await this.utteranceQueue;
        sharedRefCount = Math.max(0, sharedRefCount - 1);
        this.totalBytesProcessed = 0;
    }

    public write(audioData: Buffer): void {
        if (!this.isActive || !audioData?.length) return;
        this.chunks.push(Buffer.from(audioData));
        this.totalBufferedBytes += audioData.length;
    }

    public writeUtterance(
        audioData: Buffer,
        metadata: { segmentId: string; start: number; end: number; capturedAt: number },
    ): void {
        if (!this.isActive || !audioData?.length) return;
        const immutableAudio = Buffer.from(audioData);
        this.utteranceQueue = this.utteranceQueue
            .then(() => this.processUtterance(immutableAudio, metadata))
            .catch((error) => {
                this.emit('error', error instanceof Error ? error : new Error(String(error)));
            });
    }

    public static async prewarm(): Promise<void> {
        try {
            const manager = LocalSttModelManager.getInstance();
            if (!manager.isReady()) {
                return;
            }
            await LocalNativeSTT.ensureSharedEngineLoaded(manager);
        } catch (error) {
            console.warn('[LocalNativeSTT] Background prewarm skipped:', error);
        }
    }

    public static unloadSharedEngine(): void {
        if (sharedEngine) {
            try {
                sharedEngine.unloadModel();
            } catch (error) {
                console.warn('[LocalNativeSTT] Failed to unload shared engine:', error);
            }
        }
        sharedEngine = null;
        sharedLoadedModelId = null;
        sharedLoadedAccelKey = null;
        sharedLoadPromise = null;
        sharedLoadKey = null;
        sharedRefCount = 0;
    }

    private static resolveOrtAcceleratorForModel(
        manager: LocalSttModelManager,
        selected: { id: string; name: string; engineType: string },
    ): string {
        const accelerator = manager.getAccelerator();
        const requestedOrt = accelerator.ort || 'auto';
        if (!ONNX_ENGINE_TYPES.has(selected.engineType)) {
            return requestedOrt;
        }

        if (requestedOrt === 'directml' && selected.engineType === 'moonshine-streaming') {
            console.warn(`[LocalNativeSTT] ${selected.name} is not reliable on DirectML in this runtime; using CPU for ONNX.`);
            manager.setAccelerator({ ort: 'cpu' });
            directMlRuntimeFallbackModels.add(selected.id);
            return 'cpu';
        }

        if (requestedOrt === 'directml' && directMlRuntimeFallbackModels.has(selected.id)) {
            return 'cpu';
        }

        return requestedOrt;
    }

    private static async ensureSharedEngineLoaded(manager: LocalSttModelManager): Promise<void> {
        const selected = manager.getSelectedModel();
        const selectedPath = manager.getSelectedModelPath();
        const accelerator = manager.getAccelerator();
        const requestKey = `${selected.id}:${selectedPath}:${accelerator.whisper || 'auto'}:${accelerator.ort || 'auto'}:${accelerator.gpuDevice ?? -1}`;

        if (
            sharedEngine
            && sharedLoadedModelId === selected.id
            && sharedLoadedAccelKey === requestKey
            && sharedEngine.getLoadedModel?.() === selected.id
        ) {
            return;
        }

        if (sharedLoadPromise) {
            const pending = sharedLoadPromise;
            const pendingKey = sharedLoadKey;
            await pending;
            if (
                pendingKey === requestKey
                && sharedEngine
                && sharedLoadedModelId === selected.id
                && sharedLoadedAccelKey === requestKey
                && sharedEngine.getLoadedModel?.() === selected.id
            ) {
                return;
            }
        }

        const loadPromise = (async () => {
            const NativeModule = require('ghost-writer-audio');
            if (!sharedEngine) {
                sharedEngine = new NativeModule.LocalTranscriptionEngine();
            }

            let whisperAccel = accelerator.whisper || 'auto';
            if (whisperAccel === 'auto') {
                try {
                    const { GPUHelper } = require('../utils/GPUHelper');
                    const gpu = await GPUHelper.detectGPU();
                    whisperAccel = (process.platform === 'darwin' || gpu.isNvidia) ? 'gpu' : 'cpu';
                } catch (err) {
                    console.warn('[LocalNativeSTT] auto GPU detection failed, fallback CPU', err);
                    whisperAccel = 'cpu';
                }
            }

            const ortAccel = LocalNativeSTT.resolveOrtAcceleratorForModel(manager, selected);
            sharedEngine.setSttAccelerator?.({
                whisper: whisperAccel,
                ort: ortAccel,
                gpuDevice: accelerator.gpuDevice ?? -1,
            });

            if (sharedLoadedModelId !== selected.id || sharedEngine.getLoadedModel?.() !== selected.id) {
                const loadOptions = {
                    modelId: selected.id,
                    modelPath: selectedPath,
                    engineType: selected.engineType,
                };
                if (typeof sharedEngine.loadModelAsync === 'function') {
                    await sharedEngine.loadModelAsync(loadOptions);
                } else {
                    sharedEngine.loadModel(loadOptions);
                }
                sharedLoadedModelId = selected.id;
            }
            sharedLoadedAccelKey = requestKey;
        })();

        sharedLoadPromise = loadPromise;
        sharedLoadKey = requestKey;
        try {
            await loadPromise;
        } finally {
            if (sharedLoadPromise === loadPromise) {
                sharedLoadPromise = null;
                sharedLoadKey = null;
            }
        }
    }

    private async ensureEngineLoaded(): Promise<void> {
        await LocalNativeSTT.ensureSharedEngineLoaded(this.manager);
    }

    private async processBufferedAudio(): Promise<void> {
        if (this.isProcessing || this.totalBufferedBytes < this.minBufferBytes) {
            return;
        }

        this.isProcessing = true;
        const audioBuffer = Buffer.concat(this.chunks, this.totalBufferedBytes);
        const start = this.totalBytesProcessed / (this.sampleRate * this.numChannels * 2);
        const end = start + (audioBuffer.length / (this.sampleRate * this.numChannels * 2));
        this.totalBytesProcessed += audioBuffer.length;
        this.chunks = [];
        this.totalBufferedBytes = 0;

        try {
            if (this.isSilent(audioBuffer)) {
                return;
            }

            const result = await this.transcribeWithRuntimeFallback(audioBuffer);
            const text = this.cleanTranscript(String(result?.text || ''));
            if (!text) {
                return;
            }
            this.emit('transcript', {
                text,
                isFinal: true,
                confidence: 1.0,
                provider: 'local-native',
                elapsedMs: Number(result?.elapsedMs || 0),
                start,
                end,
                speakerId: null,
                overlap: false,
            });
        } catch (error: unknown) {
            sharedLoadedModelId = null;
            sharedLoadedAccelKey = null;
            this.emit('error', error instanceof Error ? error : new Error(getErrorMessage(error)));
        } finally {
            this.isProcessing = false;
        }
    }

    private async transcribeWithRuntimeFallback(audioBuffer: Buffer): Promise<NativeTranscriptionResult> {
        await this.ensureEngineLoaded();
        if (!sharedEngine) {
            throw new Error('Native transcription engine is not loaded');
        }
        try {
            return sharedEngine.transcribePcm16(audioBuffer, {
                language: this.language || 'en',
                translate: false,
            });
        } catch (error: unknown) {
            const selected = this.manager.getSelectedModel();
            const accelerator = this.manager.getAccelerator();
            if (!this.shouldRetryDirectMlOnCpu(selected, accelerator, error)) {
                throw error;
            }

            console.warn(`[LocalNativeSTT] DirectML failed for ${selected.name}; retrying this model on CPU.`, getErrorMessage(error));
            directMlRuntimeFallbackModels.add(selected.id);
            this.manager.setAccelerator({ ort: 'cpu' });
            LocalNativeSTT.unloadSharedEngine();
            await this.ensureEngineLoaded();
            if (!sharedEngine) {
                throw new Error('Native transcription engine failed to reload on CPU');
            }
            return sharedEngine.transcribePcm16(audioBuffer, {
                language: this.language || 'en',
                translate: false,
            });
        }
    }

    private async processUtterance(
        audioBuffer: Buffer,
        metadata: { segmentId: string; start: number; end: number; capturedAt: number },
    ): Promise<void> {
        if (this.isSilent(audioBuffer)) return;
        const result = await this.transcribeWithRuntimeFallback(audioBuffer);
        const text = this.cleanTranscript(String(result?.text || ''));
        if (!text) return;
        this.emit('transcript', {
            segmentId: metadata.segmentId,
            text,
            isFinal: true,
            confidence: Number.isFinite(result?.confidence) ? Number(result.confidence) : 0.8,
            provider: 'local-native',
            elapsedMs: Number(result?.elapsedMs || 0),
            start: metadata.start,
            end: metadata.end,
            capturedAt: metadata.capturedAt,
            speakerId: null,
            overlap: false,
        });
    }

    private shouldRetryDirectMlOnCpu(
        selected: { id: string; engineType: string },
        accelerator: { ort?: string },
        error: unknown,
    ): boolean {
        if (!ONNX_ENGINE_TYPES.has(selected.engineType)) return false;
        if ((accelerator.ort || 'auto') !== 'directml') return false;
        const message = getErrorMessage(error, '');
        return /directml|providers\/dml|mloperatorauthorhelper|0x?80070057|80070057/i.test(message);
    }

    private isSilent(buffer: Buffer): boolean {
        if (buffer.length < 2) return true;

        let sumSquares = 0;
        let sampleCount = 0;
        for (let i = 0; i + 1 < buffer.length; i += 2) {
            const sample = buffer.readInt16LE(i);
            sumSquares += sample * sample;
            sampleCount++;
        }
        const rms = Math.sqrt(sumSquares / Math.max(1, sampleCount));
        return rms < SILENCE_RMS_THRESHOLD;
    }

    private cleanTranscript(text: string): string {
        const cleaned = text
            .replace(/\s+/g, ' ')
            .replace(/\[[^\]]*BLANK_AUDIO[^\]]*\]/gi, '')
            .trim();

        if (!cleaned) return '';
        if (NON_SPEECH_TRANSCRIPT_PATTERNS.some((pattern) => pattern.test(cleaned))) {
            return '';
        }
        return cleaned;
    }
}
