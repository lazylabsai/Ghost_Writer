/**
 * DeepgramStreamingSTT - WebSocket-based streaming Speech-to-Text using Deepgram Nova-3
 *
 * Implements the same EventEmitter interface as GoogleSTT:
 *   Events: 'transcript' ({ text, isFinal, confidence }), 'error' (Error)
 *   Methods: start(), stop(), write(chunk), setSampleRate(), setAudioChannelCount()
 *
 * Sends raw PCM (linear16, 16-bit LE) over WebSocket - NO WAV header.
 * Receives interim and final transcription results in real time.
 */

import { EventEmitter } from 'events';
import crypto from 'crypto';
import WebSocket from 'ws';
import { ENGLISH_VARIANTS } from '../config/languages';
import { getErrorMessage } from '../../shared/errorUtils';
import { logger } from '../utils/logger';
const log = logger.createChild('DeepgramStreamingSTT');

interface DeepgramStreamingMessage {
    type?: string;
    is_final?: boolean;
    speech_final?: boolean;
    start?: number;
    duration?: number;
    channel?: {
        alternatives?: Array<{
            transcript?: string;
            confidence?: number;
            words?: DeepgramWord[];
        }>;
    };
}

const RECONNECT_BASE_DELAY_MS = 1000;
const RECONNECT_MAX_DELAY_MS = 30000;
const KEEPALIVE_INTERVAL_MS = 3000;
const CONNECT_TIMEOUT_MS = 15000;
const DEFAULT_LANGUAGE = 'en-US';
const MAX_RECONNECT_BUFFER_SECONDS = 5;

export function buildDeepgramStreamingUrl(
    sampleRate: number,
    channels: number,
    language: string,
): string {
    const query = new URLSearchParams({
        model: 'nova-3',
        language,
        encoding: 'linear16',
        sample_rate: String(sampleRate),
        channels: String(channels),
        smart_format: 'true',
        interim_results: 'true',
        endpointing: '300',
        utterance_end_ms: '1000',
        vad_events: 'true',
        // diarize_model both enables diarization and selects the supported
        // streaming model. Deepgram rejects it when combined with diarize=true.
        diarize_model: 'latest',
    });
    return `wss://api.deepgram.com/v1/listen?${query.toString()}`;
}

interface DeepgramWord {
    word?: string;
    punctuated_word?: string;
    start?: number;
    end?: number;
    confidence?: number;
    speaker?: number;
}

interface ActiveDeepgramUtterance {
    segmentId: string;
    speakerId: string | null;
    finalizedWords: Map<string, DeepgramWord>;
}

export class DeepgramStreamingSTT extends EventEmitter {
    private apiKey: string;
    private ws: WebSocket | null = null;
    private isActive = false;
    private shouldReconnect = false;

    private sampleRate = 16000;
    private numChannels = 1;
    private language = DEFAULT_LANGUAGE;

    private reconnectAttempts = 0;
    private reconnectTimer: NodeJS.Timeout | null = null;
    private keepAliveTimer: NodeJS.Timeout | null = null;
    private pendingAudio: Buffer[] = [];
    private pendingAudioBytes = 0;
    private totalAudioBytesAccepted = 0;
    private connectionBaseSeconds = 0;
    private activeUtterances = new Map<string, ActiveDeepgramUtterance>();

    constructor(apiKey: string) {
        super();
        this.apiKey = apiKey.trim();
    }

    // =========================================================================
    // Configuration (match GoogleSTT / RestSTT interface)
    // =========================================================================

    public setSampleRate(rate: number): void {
        this.sampleRate = rate;
        log.info(`[DeepgramStreaming] Sample rate set to ${rate}`);
    }

    public setAudioChannelCount(count: number): void {
        this.numChannels = count;
        log.info(`[DeepgramStreaming] Channel count set to ${count}`);
    }

    /** Set Deepgram recognition language from the configured app language key. */
    public setRecognitionLanguage(key: string): void {
        const variant = ENGLISH_VARIANTS[key];
        this.language = variant?.primary || key || DEFAULT_LANGUAGE;
        log.info(`[DeepgramStreaming] Language set to ${this.language}`);
    }

    /** No-op - no Google credentials needed */
    public setCredentials(_path: string): void { }

    // =========================================================================
    // Lifecycle
    // =========================================================================

    public async start(): Promise<void> {
        if (this.isActive) return;
        this.shouldReconnect = true;
        this.reconnectAttempts = 0;
        await this.connect(true);
    }

    public stop(): void {
        this.shouldReconnect = false;
        this.clearTimers();

        if (this.ws) {
            try {
                // Send Deepgram's graceful close message
                if (this.ws.readyState === WebSocket.OPEN) {
                    this.ws.send(JSON.stringify({ type: 'CloseStream' }));
                }
            } catch {
                // Ignore send errors during shutdown
            }
            this.ws.close();
            this.ws = null;
        }

        this.isActive = false;
        this.pendingAudio = [];
        this.pendingAudioBytes = 0;
        this.totalAudioBytesAccepted = 0;
        this.connectionBaseSeconds = 0;
        this.activeUtterances.clear();
        log.info('[DeepgramStreaming] Stopped');
    }

    public recover(): void {
        if (!this.shouldReconnect) return;
        if (this.ws && this.ws.readyState !== WebSocket.CLOSED) {
            this.ws.terminate();
            return;
        }
        this.scheduleReconnect();
    }

    // =========================================================================
    // Audio Data
    // =========================================================================

    /**
     * Write raw PCM audio data (linear16, 16-bit LE).
     * Do NOT include a WAV header — Deepgram WebSocket expects raw PCM.
     */
    public write(chunk: Buffer): void {
        if (!chunk?.length || !this.shouldReconnect) return;
        this.totalAudioBytesAccepted += chunk.length;

        if (this.isActive && this.ws?.readyState === WebSocket.OPEN) {
            try {
                this.ws.send(chunk);
            } catch (error: unknown) {
                this.emit('error', new Error(`Deepgram audio send failed: ${getErrorMessage(error, 'unknown error')}`));
            }
            return;
        }
        this.bufferAudio(chunk);
    }

    // =========================================================================
    // WebSocket Connection
    // =========================================================================

    private connect(awaitReady = false): Promise<void> {
        if (!this.apiKey) {
            const error = new Error('Deepgram API key is missing.');
            this.emit('error', error);
            return Promise.reject(error);
        }

        const url = buildDeepgramStreamingUrl(this.sampleRate, this.numChannels, this.language);

        log.info(`[DeepgramStreaming] Connecting (rate=${this.sampleRate}, ch=${this.numChannels})...`);

        return new Promise<void>((resolve, reject) => {
            let settled = false;
            this.ws = new WebSocket(url, {
                headers: {
                    Authorization: `Token ${this.apiKey}`,
                },
            });

            const failInitialConnection = (error: Error) => {
                if (!settled && awaitReady) {
                    settled = true;
                    reject(error);
                }
            };
            const connectTimeout = setTimeout(() => {
                if (this.ws?.readyState !== WebSocket.OPEN) {
                    const error = new Error('Deepgram connection timed out.');
                    this.ws?.terminate();
                    this.emit('error', error);
                    failInitialConnection(error);
                }
            }, CONNECT_TIMEOUT_MS);

            this.ws.on('open', () => {
                clearTimeout(connectTimeout);
                this.isActive = true;
                this.reconnectAttempts = 0;
                this.connectionBaseSeconds = this.bytesToSeconds(
                    Math.max(0, this.totalAudioBytesAccepted - this.pendingAudioBytes),
                );
                this.flushBufferedAudio();
                this.startKeepAlive();
                this.emit('ready');
                if (!settled) {
                    settled = true;
                    resolve();
                }
            });

            this.ws.on('message', (data: WebSocket.Data) => {
                try {
                    this.handleMessage(JSON.parse(data.toString()));
                } catch (err) {
                    log.error('[DeepgramStreaming] Parse error:', err);
                }
            });

            this.ws.on('error', (err: Error) => {
                clearTimeout(connectTimeout);
                log.error('[DeepgramStreaming] WebSocket error:', err.message);
                this.emit('error', err);
                failInitialConnection(err);
            });

            this.ws.on('close', (code: number, reason: Buffer) => {
                clearTimeout(connectTimeout);
                this.isActive = false;
                this.clearKeepAlive();
                const reasonText = reason.toString();
                this.emit('disconnected', { code, reason: reasonText });

                if (this.isNonRecoverableClose(code, reasonText)) {
                    this.shouldReconnect = false;
                    const error = new Error(reasonText || `Deepgram connection closed with code ${code}. Check the API key and request settings.`);
                    this.emit('error', error);
                    failInitialConnection(error);
                    return;
                }
                if (this.shouldReconnect && code !== 1000) {
                    this.scheduleReconnect();
                }
            });
        });
    }

    // =========================================================================
    // Reconnection
    // =========================================================================

    private scheduleReconnect(): void {
        if (!this.shouldReconnect || this.reconnectTimer) return;

        const delay = Math.min(
            RECONNECT_BASE_DELAY_MS * Math.pow(2, this.reconnectAttempts),
            RECONNECT_MAX_DELAY_MS
        );
        this.reconnectAttempts++;

        log.info(`[DeepgramStreaming] Reconnecting in ${delay}ms (attempt ${this.reconnectAttempts})...`);

        this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            if (this.shouldReconnect) {
                void this.connect();
            }
        }, delay);
    }

    // =========================================================================
    // Keep-alive
    // =========================================================================

    private startKeepAlive(): void {
        this.clearKeepAlive();
        this.keepAliveTimer = setInterval(() => {
            if (this.ws?.readyState === WebSocket.OPEN) {
                try {
                    // Send a Deepgram-specific KeepAlive message to avoid connection timeouts
                    this.ws.send(JSON.stringify({ type: 'KeepAlive' }));
                } catch {
                    // Ignore errors
                }
            }
        }, KEEPALIVE_INTERVAL_MS);
    }

    private clearKeepAlive(): void {
        if (this.keepAliveTimer) {
            clearInterval(this.keepAliveTimer);
            this.keepAliveTimer = null;
        }
    }

    private clearTimers(): void {
        this.clearKeepAlive();
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
        }
    }

    private isNonRecoverableClose(code: number, reason: string): boolean {
        const normalizedReason = reason.toLowerCase();
        return (
            code === 1008 ||
            code === 4001 ||
            code === 4003 ||
            normalizedReason.includes('auth') ||
            normalizedReason.includes('unauthorized') ||
            normalizedReason.includes('forbidden') ||
            normalizedReason.includes('invalid')
        );
    }

    private bufferAudio(chunk: Buffer): void {
        this.pendingAudio.push(Buffer.from(chunk));
        this.pendingAudioBytes += chunk.length;
        const maxBytes = this.sampleRate * this.numChannels * 2 * MAX_RECONNECT_BUFFER_SECONDS;
        while (this.pendingAudioBytes > maxBytes && this.pendingAudio.length) {
            const removed = this.pendingAudio.shift();
            this.pendingAudioBytes -= removed?.length || 0;
            this.emit('audio-dropped', { bytes: removed?.length || 0 });
        }
    }

    private flushBufferedAudio(): void {
        if (this.ws?.readyState !== WebSocket.OPEN) return;
        for (const chunk of this.pendingAudio) {
            this.ws.send(chunk);
        }
        this.pendingAudio = [];
        this.pendingAudioBytes = 0;
    }

    private handleMessage(msg: DeepgramStreamingMessage): void {
        if (msg.type === 'UtteranceEnd') {
            this.finalizeActiveUtterances();
            return;
        }
        if (msg.type !== 'Results') return;
        const alternative = msg.channel?.alternatives?.[0];
        const transcript = String(alternative?.transcript || '').trim();
        if (!transcript) return;

        const words = Array.isArray(alternative.words)
            ? alternative.words as DeepgramWord[]
            : [];
        const isFinal = Boolean(msg.speech_final);
        if (!words.length) {
            const start = Number(msg.start || 0) + this.connectionBaseSeconds;
            const duration = Number(msg.duration || 0);
            this.emit('transcript', {
                text: transcript,
                isFinal,
                confidence: alternative?.confidence ?? 1,
                provider: 'deepgram',
                start,
                end: start + duration,
                speakerId: null,
                overlap: false,
            });
            return;
        }

        const groups: DeepgramWord[][] = [];
        for (const word of words) {
            const current = groups[groups.length - 1];
            if (!current || current[current.length - 1]?.speaker !== word.speaker) {
                groups.push([word]);
            } else {
                current.push(word);
            }
        }

        const touchedKeys = new Set<string>();
        for (const group of groups) {
            const first = group[0];
            const speakerId = first.speaker === undefined ? null : `deepgram-${first.speaker}`;
            const key = speakerId || 'unknown';
            touchedKeys.add(key);
            let active = this.activeUtterances.get(key);
            if (!active) {
                active = {
                    segmentId: crypto.randomUUID(),
                    speakerId,
                    finalizedWords: new Map(),
                };
                this.activeUtterances.set(key, active);
            }
            const normalizedGroup = group.map((word) => ({
                ...word,
                start: Number(word.start ?? msg.start ?? 0) + this.connectionBaseSeconds,
                end: Number(word.end ?? (Number(msg.start || 0) + Number(msg.duration || 0))) + this.connectionBaseSeconds,
            }));
            if (msg.is_final) {
                for (const word of normalizedGroup) {
                    active.finalizedWords.set(this.wordKey(word), word);
                }
            }
            const combined = [
                ...active.finalizedWords.values(),
                ...(msg.is_final ? [] : normalizedGroup),
            ]
                .filter((word, index, all) => all.findIndex((candidate) => this.wordKey(candidate) === this.wordKey(word)) === index)
                .sort((left, right) => Number(left.start || 0) - Number(right.start || 0));
            const firstCombined = combined[0];
            const lastCombined = combined[combined.length - 1];
            const start = Number(firstCombined?.start ?? msg.start ?? 0);
            const end = Number(lastCombined?.end ?? (Number(msg.start || 0) + Number(msg.duration || 0)));
            const overlap = words.some((word, index) => (
                index > 0
                && word.speaker !== words[index - 1].speaker
                && Number(word.start || 0) < Number(words[index - 1].end || 0)
            ));
            this.emit('transcript', {
                segmentId: active.segmentId,
                text: combined.map((word) => word.punctuated_word || word.word || '').join(' ').trim(),
                isFinal,
                confidence: combined.reduce((sum, word) => sum + Number(word.confidence ?? 1), 0) / Math.max(1, combined.length),
                provider: 'deepgram',
                start,
                end,
                speakerId,
                overlap,
            });
        }
        if (msg.speech_final) {
            for (const key of [...this.activeUtterances.keys()]) {
                if (!touchedKeys.has(key)) this.emitFinalizedUtterance(key);
            }
            this.activeUtterances.clear();
        }
    }

    private finalizeActiveUtterances(): void {
        for (const key of [...this.activeUtterances.keys()]) this.emitFinalizedUtterance(key);
        this.activeUtterances.clear();
    }

    private emitFinalizedUtterance(key: string): void {
        const active = this.activeUtterances.get(key);
        if (!active || !active.finalizedWords.size) return;
        const words = [...active.finalizedWords.values()]
            .sort((left, right) => Number(left.start || 0) - Number(right.start || 0));
        this.emit('transcript', {
            segmentId: active.segmentId,
            text: words.map((word) => word.punctuated_word || word.word || '').join(' ').trim(),
            isFinal: true,
            confidence: words.reduce((sum, word) => sum + Number(word.confidence ?? 1), 0) / words.length,
            provider: 'deepgram',
            start: Number(words[0]?.start || 0),
            end: Number(words[words.length - 1]?.end || words[0]?.start || 0),
            speakerId: active.speakerId,
            overlap: false,
        });
    }

    private wordKey(word: DeepgramWord): string {
        return `${Number(word.start || 0).toFixed(3)}:${Number(word.end || 0).toFixed(3)}:${word.word || ''}`;
    }

    private bytesToSeconds(bytes: number): number {
        return bytes / (this.sampleRate * this.numChannels * 2);
    }
}
