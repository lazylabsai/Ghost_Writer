import { EventEmitter } from 'events';
import type { NativeAudioModuleBindings, NativeAudioMonitor } from './nativeAudioTypes';
import { logger } from '../utils/logger';
const log = logger.createChild('MicrophoneCapture');

// Load the native module
let NativeModule: NativeAudioModuleBindings | null = null;

try {
    NativeModule = require('ghost-writer-audio') as NativeAudioModuleBindings;
} catch (e) {
    log.error('Failed to load native module:', e);
}

const { MicrophoneCapture: RustMicCapture } = NativeModule || {};

export class MicrophoneCapture extends EventEmitter {
    private monitor: NativeAudioMonitor | null = null;
    private isRecording: boolean = false;
    private deviceId: string | null = null;
    private static isNativeAvailable: boolean = !!RustMicCapture;

    constructor(deviceId?: string | null) {
        super();
        this.deviceId = deviceId || null;
        if (!RustMicCapture) {
            log.error('Rust class implementation not found.');
            MicrophoneCapture.isNativeAvailable = false;
        } else {
            log.info(`Initialized wrapper. Device ID: ${this.deviceId || 'default'}`);
            try {
                log.info('Creating native monitor (Eager Init)...');
                this.monitor = new RustMicCapture(this.deviceId);
            } catch (e) {
                log.error('Failed to create native monitor:', e);
                // RE-THROW so callers can catch and fall back to default device
                throw e;
            }
        }
    }

    public static isAvailable(): boolean {
        return this.isNativeAvailable;
    }

    public getSampleRate(): number {
        // Return 16000 default as we effectively downsample to this now
        return this.monitor?.getSampleRate() || 16000;
    }

    /**
     * Start capturing microphone audio
     */
    public start(): void {
        if (this.isRecording) return;

        if (!RustMicCapture) {
            log.error('Cannot start: Rust module missing');
            return;
        }

        // Monitor should be ready from constructor
        // Monitor should be ready from constructor
        if (!this.monitor) {
            log.info('Monitor not initialized. Re-initializing...');
            try {
                this.monitor = new RustMicCapture(this.deviceId);
            } catch (e) {
                this.emit('error', e);
                return;
            }
        }

        try {
            log.info('Starting native capture...');

            this.monitor.start((chunk: Uint8Array) => {
                if (chunk && chunk.length > 0) {
                    this.emit('data', Buffer.from(chunk));
                }
            });

            this.isRecording = true;
            this.emit('start');
        } catch (error) {
            log.error('Failed to start:', error);
            this.emit('error', error);
        }
    }

    /**
     * Stop capturing
     */
    public stop(): void {
        if (!this.isRecording) return;

        log.info('Stopping capture...');
        try {
            this.monitor?.stop();
        } catch (e) {
            log.error('Error stopping:', e);
        }

        // DO NOT destroy monitor here. Keep it alive for seamless restart.
        // this.monitor = null; 

        this.isRecording = false;
        this.emit('stop');
    }

    public destroy(): void {
        this.stop();
        this.monitor = null;
    }
}
