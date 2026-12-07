import { EventEmitter } from 'events';
import type { NativeAudioModuleBindings, NativeAudioMonitor } from './nativeAudioTypes';

let NativeModule: NativeAudioModuleBindings | null = null;

try {
    NativeModule = require('ghost-writer-audio') as NativeAudioModuleBindings;
} catch (e) {
    console.error('[SystemAudioCapture] Failed to load native module:', e);
}

const { SystemAudioCapture: RustAudioCapture } = NativeModule || {};

export class SystemAudioCapture extends EventEmitter {
    private monitor: NativeAudioMonitor | null = null;
    private isRecording: boolean = false;
    private deviceId: string | null = null;
    private detectedSampleRate: number = 16000;
    private static isNativeAvailable: boolean = !!RustAudioCapture;

    constructor(deviceId?: string | null) {
        super();
        this.deviceId = deviceId || null;
        if (!RustAudioCapture) {
            console.error('[SystemAudioCapture] Rust class implementation not found.');
            SystemAudioCapture.isNativeAvailable = false;
        } else {
            // LAZY INIT: Don't create native monitor here - it causes 1-second audio mute + quality drop
            // The monitor will be created in start() when the meeting actually begins
            const platform = process.platform === 'darwin' ? 'macOS' : 'Windows';
            console.log(`[SystemAudioCapture] Initialized (lazy) for ${platform}. Device ID: ${this.deviceId || 'default'}`);
        }
    }

    public static isAvailable(): boolean {
        return this.isNativeAvailable;
    }

    public getSampleRate(): number {
        // Return 16000 default as we effectively downsample to this now
        // Force return 16000 to avoid stale binary issues reporting device rate
        return 16000;
    }

    /**
     * Start capturing audio
     */
    public start(): void {
        if (this.isRecording) return;

        if (!RustAudioCapture) {
            console.error('[SystemAudioCapture] Cannot start: Rust module missing');
            return;
        }

        // LAZY INIT: Create monitor here when meeting starts (not in constructor)
        // This prevents the 1-second audio mute + quality drop at app launch
        if (!this.monitor) {
            console.log('[SystemAudioCapture] Creating native monitor (lazy init)...');
            try {
                this.monitor = new RustAudioCapture(this.deviceId);
            } catch (e) {
                console.error('[SystemAudioCapture] Failed to create native monitor:', e);
                this.emit('error', e);
                return;
            }
        }

        try {
            let receivedData = false;
            this.monitor.start((chunk: Uint8Array) => {
                // The native module sends raw PCM bytes (Uint8Array)
                if (chunk && chunk.length > 0) {
                    receivedData = true;
                    const buffer = Buffer.from(chunk);
                    this.emit('data', buffer);
                }
            });

            this.isRecording = true;
            this.emit('start');

            // Health check: verify audio data is actually arriving
            // Loopback only generates events when audio plays through speakers,
            // so use a longer timeout and don't kill the stream on failure
            let warningShown = false;
            setTimeout(() => {
                if (this.isRecording && !receivedData && !warningShown) {
                    console.warn('[SystemAudioCapture] No audio detected yet. (Normal if no system audio is currently playing)');
                    warningShown = true;
                    // Don't emit error - loopback will deliver data once audio plays
                }
            }, 8000);
        } catch (error) {
            console.error('[SystemAudioCapture] Failed to start:', error);
            this.emit('error', error);
        }
    }

    /**
     * Stop capturing
     */
    public stop(): void {
        if (!this.isRecording) return;

        console.log('[SystemAudioCapture] Stopping capture...');
        try {
            this.monitor?.stop();
        } catch (e) {
            console.error('[SystemAudioCapture] Error stopping:', e);
        }

        // Destroy monitor
        this.monitor = null;
        this.isRecording = false;
        this.emit('stop');
    }
}
