import { EventEmitter } from 'events';
import { ChildProcess, execFile, spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as http from 'http';
import * as net from 'net';
import { GPUHelper } from '../utils/GPUHelper';
import { resolveLocalSttChunkIntervalMs, resolveMinBufferBytesForInterval } from '../utils/localSttTiming';

const SILENCE_RMS_THRESHOLD = 300;

const PARAKEET_SERVER_PORT = 8179; // Different port from Whisper
const PARAKEET_SERVER_HOST = '127.0.0.1';
const SERVER_STARTUP_TIMEOUT_MS = 60000;
const SERVER_HEALTH_POLL_MS = 500;

let sharedServerProcess: ChildProcess | null = null;
let sharedServerReady = false;
let sharedServerModelPath: string | null = null;
let sharedServerRefCount = 0;
let sharedServerStarting = false;
let sharedServerFailed = false;
let sharedServerPromise: Promise<void> | null = null;

export async function cleanupOrphanedParakeetServers(): Promise<void> {
    console.log('[LocalParakeetSTT] Checking for orphaned parakeet-server processes...');
    try {
        const { exec } = require('child_process');
        const command = process.platform === 'win32'
            ? 'taskkill /F /IM parakeet-server.exe /T'
            : 'pkill -9 parakeet-server';

        return new Promise((resolve) => {
            exec(command, (err: any) => {
                resolve();
            });
        });
    } catch (e) { }
}

export class LocalParakeetSTT extends EventEmitter {
    private binaryPath: string;
    private modelPath: string;
    private isAvailable: boolean = false;

    private chunks: Buffer[] = [];
    private totalBufferedBytes = 0;
    private processTimer: NodeJS.Timeout | null = null;
    private isActive = false;
    private isProcessing = false;
    private currentProcessingPromise: Promise<void> | null = null;

    private sampleRate = 16000;
    private numChannels = 1;
    private bitsPerSample = 16;
    private tempDir: string;
    private serverBinaryPath: string;
    private processIntervalMs = resolveLocalSttChunkIntervalMs();
    private minBufferBytes = resolveMinBufferBytesForInterval(this.processIntervalMs);

    constructor(binaryPath: string, modelPath: string) {
        super();
        this.binaryPath = binaryPath;
        this.modelPath = modelPath;
        this.tempDir = path.join(os.tmpdir(), 'ghost-writer-parakeet');
        this.serverBinaryPath = binaryPath; // assuming binaryPath points to the server for parakeet or we can deduce it

        // Deduce CLI vs server path
        if (this.binaryPath.includes('parakeet-cli')) {
            const ext = path.extname(this.binaryPath);
            this.serverBinaryPath = path.join(path.dirname(this.binaryPath), 'parakeet-server' + ext);
        } else if (this.binaryPath.includes('parakeet-server')) {
            this.serverBinaryPath = this.binaryPath;
            const ext = path.extname(this.binaryPath);
            this.binaryPath = path.join(path.dirname(this.binaryPath), 'parakeet-cli' + ext);
        }

        if (!fs.existsSync(this.tempDir)) {
            fs.mkdirSync(this.tempDir, { recursive: true });
        }

        this.checkAvailability();
    }

    private checkAvailability(): void {
        const binaryExists = fs.existsSync(this.binaryPath) || fs.existsSync(this.serverBinaryPath);
        const modelExists = fs.existsSync(this.modelPath);
        this.isAvailable = binaryExists && modelExists;
    }

    public async checkHealth(): Promise<{ success: boolean; error?: string }> {
        if (!fs.existsSync(this.serverBinaryPath) && !fs.existsSync(this.binaryPath)) {
            return { success: false, error: `Parakeet binary not found` };
        }
        if (!fs.existsSync(this.modelPath)) {
            return { success: false, error: `Parakeet model not found` };
        }
        return { success: true };
    }

    public getIsAvailable(): boolean {
        return this.isAvailable;
    }

    public setSampleRate(rate: number): void {
        this.sampleRate = rate;
    }

    public setAudioChannelCount(count: number): void {
        this.numChannels = count;
    }

    public setRecognitionLanguage(_key: string): void {}
    public setCredentials(_keyFilePath: string): void {}

    private async shouldUseCpuOnlyMode(): Promise<boolean> {
        if (process.platform === 'darwin') {
            return process.arch !== 'arm64';
        }

        if (process.platform === 'win32') {
            const gpu = await GPUHelper.detectGPU();
            return !gpu.isNvidia;
        }

        return true;
    }

    private async startServer(): Promise<void> {
        if (sharedServerProcess && sharedServerReady && sharedServerModelPath === this.modelPath) {
            sharedServerRefCount++;
            return;
        }

        if (sharedServerProcess) {
            this.killServer();
        }

        if (!fs.existsSync(this.serverBinaryPath)) {
            console.log('[LocalParakeetSTT] parakeet-server not found; using CLI transcription mode');
            sharedServerFailed = false;
            return;
        }

        if (sharedServerPromise) {
            sharedServerRefCount++;
            return sharedServerPromise;
        }

        sharedServerRefCount = 1;
        sharedServerPromise = (async () => {
            sharedServerStarting = true;
            sharedServerFailed = false;

            const cpuOnly = await this.shouldUseCpuOnlyMode();
            const args = [
                '-m', this.modelPath,
                '--port', String(PARAKEET_SERVER_PORT),
                '--host', PARAKEET_SERVER_HOST
            ];

            if (cpuOnly) {
                console.log('[LocalParakeetSTT] CPU mode enabled for parakeet-server');
                args.push('-ng');
            } else if (process.platform === 'win32') {
                const gpu = await GPUHelper.detectGPU();
                console.log(`[LocalParakeetSTT] GPU acceleration active (${gpu.name})`);
            } else {
                console.log('[LocalParakeetSTT] Apple Silicon Metal acceleration enabled');
            }

            const binDir = path.dirname(this.serverBinaryPath);
            const spawnEnv = { ...process.env };
            if (process.platform === 'win32') {
                spawnEnv.PATH = `${binDir}${path.delimiter}${spawnEnv.PATH || ''}`;
                spawnEnv.CUDA_VISIBLE_DEVICES = '0';
            }

            try {
                sharedServerProcess = spawn(this.serverBinaryPath, args, {
                    cwd: binDir,
                    env: spawnEnv,
                    stdio: ['ignore', 'pipe', 'pipe'],
                    windowsHide: true,
                });

                sharedServerModelPath = this.modelPath;

                sharedServerProcess.on('exit', () => {
                    sharedServerProcess = null;
                    sharedServerReady = false;
                    sharedServerModelPath = null;
                    sharedServerRefCount = 0;
                    sharedServerPromise = null;
                });

                await this.waitForServerReady();

                if (!sharedServerReady) {
                    sharedServerFailed = true;
                }

            } catch (err: any) {
                console.error(`[LocalParakeetSTT] Failed to start server: ${err?.message}`);
                sharedServerFailed = true;
                this.killServer();
            } finally {
                sharedServerStarting = false;
                sharedServerPromise = null;
            }
        })();

        return sharedServerPromise;
    }

    private waitForServerReady(): Promise<void> {
        return new Promise((resolve) => {
            const startTime = Date.now();

            const poll = () => {
                const elapsed = Date.now() - startTime;
                if (elapsed > SERVER_STARTUP_TIMEOUT_MS) {
                    resolve();
                    return;
                }
                if (!sharedServerProcess) {
                    resolve();
                    return;
                }

                const socket = new net.Socket();
                socket.on('error', () => {
                    socket.destroy();
                    setTimeout(poll, SERVER_HEALTH_POLL_MS);
                });

                socket.connect(PARAKEET_SERVER_PORT, PARAKEET_SERVER_HOST, () => {
                    socket.destroy();
                    this.verifyHttpReadiness()
                        .then((ready) => {
                            if (ready) {
                                sharedServerReady = true;
                                resolve();
                            } else {
                                setTimeout(poll, SERVER_HEALTH_POLL_MS);
                            }
                        })
                        .catch(() => setTimeout(poll, SERVER_HEALTH_POLL_MS));
                });
            };
            poll();
        });
    }

    private async verifyHttpReadiness(): Promise<boolean> {
        return new Promise((resolve) => {
            const req = http.get({
                hostname: PARAKEET_SERVER_HOST,
                port: PARAKEET_SERVER_PORT,
                path: '/',
                timeout: 1000,
            }, (res) => {
                res.resume();
                resolve(res.statusCode !== undefined);
            });
            req.on('error', () => resolve(false));
            req.end();
        });
    }

    private killServer(): void {
        if (sharedServerProcess) {
            try {
                sharedServerProcess.kill('SIGTERM');
                setTimeout(() => {
                    if (sharedServerProcess) {
                        try { sharedServerProcess.kill('SIGKILL'); } catch { }
                    }
                }, 2000);
            } catch { }
            sharedServerProcess = null;
            sharedServerReady = false;
            sharedServerModelPath = null;
            sharedServerRefCount = 0;
            sharedServerStarting = false;
            sharedServerFailed = false;
            sharedServerPromise = null;
        }
    }

    private releaseServer(): void {
        sharedServerRefCount = Math.max(0, sharedServerRefCount - 1);
        if (sharedServerRefCount === 0) {
            this.killServer();
        }
    }

    public start(): void {
        if (this.isActive) return;
        if (!this.isAvailable) return;

        this.isActive = true;
        this.chunks = [];
        this.totalBufferedBytes = 0;
        this.processIntervalMs = resolveLocalSttChunkIntervalMs();
        this.minBufferBytes = resolveMinBufferBytesForInterval(this.processIntervalMs);

        this.startServer()
            .then(() => {
                if (!this.isActive) return;
                this.processTimer = setInterval(() => this.flushAndProcess(), this.processIntervalMs);
            })
            .catch(() => {
                if (!this.isActive) return;
                this.processTimer = setInterval(() => this.flushAndProcess(), this.processIntervalMs);
            });
    }

    public async stop(): Promise<void> {
        if (!this.isActive) return;
        this.isActive = false;

        if (this.processTimer) {
            clearInterval(this.processTimer);
            this.processTimer = null;
        }

        if (this.currentProcessingPromise) {
            await this.currentProcessingPromise;
        }

        await this.flushAndProcess();
        this.releaseServer();
    }

    public write(audioData: Buffer): void {
        if (!this.isActive) return;
        this.chunks.push(audioData);
        this.totalBufferedBytes += audioData.length;
    }

    private isSilent(pcmData: Buffer): boolean {
        let sumSquares = 0;
        const samples = new Int16Array(pcmData.buffer, pcmData.byteOffset, pcmData.byteLength / 2);
        for (let i = 0; i < samples.length; i++) {
            sumSquares += samples[i] * samples[i];
        }
        const rms = Math.sqrt(sumSquares / samples.length);
        return rms < SILENCE_RMS_THRESHOLD;
    }

    private addWavHeader(pcmData: Buffer, sampleRate: number): Buffer {
        const wavHeader = Buffer.alloc(44);
        wavHeader.write('RIFF', 0);
        wavHeader.writeUInt32LE(36 + pcmData.length, 4);
        wavHeader.write('WAVE', 8);
        wavHeader.write('fmt ', 12);
        wavHeader.writeUInt32LE(16, 16);
        wavHeader.writeUInt16LE(1, 20);
        wavHeader.writeUInt16LE(1, 22);
        wavHeader.writeUInt32LE(sampleRate, 24);
        wavHeader.writeUInt32LE(sampleRate * 2, 28);
        wavHeader.writeUInt16LE(2, 32);
        wavHeader.writeUInt16LE(16, 34);
        wavHeader.write('data', 36);
        wavHeader.writeUInt32LE(pcmData.length, 40);
        return Buffer.concat([wavHeader, pcmData]);
    }

    private async flushAndProcess(): Promise<void> {
        if (this.chunks.length === 0 || this.totalBufferedBytes < this.minBufferBytes) return;
        if (this.isProcessing) return;

        this.currentProcessingPromise = (async () => {
            this.isProcessing = true;
            try {
                const currentChunks = this.chunks;
                this.chunks = [];
                this.totalBufferedBytes = 0;

                const rawPcm = Buffer.concat(currentChunks);
                if (this.isSilent(rawPcm)) return;

                const wavBuffer = this.addWavHeader(rawPcm, this.sampleRate);
                const tempFile = path.join(this.tempDir, `parakeet_${Date.now()}.wav`);
                fs.writeFileSync(tempFile, wavBuffer);

                try {
                    let transcript: string;
                    if (sharedServerReady && sharedServerProcess) {
                        transcript = await this.transcribeViaServer(tempFile);
                    } else if (sharedServerStarting && !sharedServerFailed) {
                        this.chunks.unshift(currentChunks[0]);
                        return;
                    } else {
                        transcript = await this.transcribeViaCli(tempFile);
                    }

                    if (transcript && transcript.length > 0) {
                        this.emit('transcript', {
                            text: transcript,
                            isFinal: true,
                            confidence: 0.85,
                        });
                    }
                } finally {
                    try { fs.unlinkSync(tempFile); } catch { }
                }
            } catch (err) {
                this.emit('error', err instanceof Error ? err : new Error(String(err)));
            } finally {
                this.isProcessing = false;
                this.currentProcessingPromise = null;
            }
        })();

        return this.currentProcessingPromise;
    }

    private transcribeViaServer(wavFilePath: string): Promise<string> {
        return new Promise((resolve, reject) => {
            try {
                const fileData = fs.readFileSync(wavFilePath);
                const boundary = `----ParakeetBoundary${Date.now()}`;
                const parts: Buffer[] = [];

                parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${path.basename(wavFilePath)}"\r\nContent-Type: audio/wav\r\n\r\n`));
                parts.push(fileData);
                parts.push(Buffer.from('\r\n'));
                parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="response_format"\r\n\r\njson\r\n`));
                parts.push(Buffer.from(`--${boundary}--\r\n`));

                const body = Buffer.concat(parts);
                const options: http.RequestOptions = {
                    hostname: PARAKEET_SERVER_HOST,
                    port: PARAKEET_SERVER_PORT,
                    // Typically parakeet.cpp server aligns with whisper.cpp endpoint for OpenAI API compatibility
                    path: '/inference',
                    method: 'POST',
                    headers: {
                        'Content-Type': `multipart/form-data; boundary=${boundary}`,
                        'Content-Length': body.length,
                    },
                    timeout: 30000,
                };

                const req = http.request(options, (res) => {
                    const chunks: Buffer[] = [];
                    res.on('data', (chunk: Buffer) => chunks.push(chunk));
                    res.on('end', () => {
                        const responseBody = Buffer.concat(chunks).toString();
                        if (res.statusCode !== 200) {
                            this.transcribeViaCli(wavFilePath).then(resolve).catch(reject);
                            return;
                        }

                        try {
                            const json = JSON.parse(responseBody);
                            resolve((json.text || '').trim());
                        } catch (parseErr) {
                            this.transcribeViaCli(wavFilePath).then(resolve).catch(reject);
                        }
                    });
                });

                req.on('error', () => {
                    this.transcribeViaCli(wavFilePath).then(resolve).catch(reject);
                });

                req.on('timeout', () => {
                    req.destroy();
                    this.transcribeViaCli(wavFilePath).then(resolve).catch(reject);
                });

                req.write(body);
                req.end();
            } catch (err: any) {
                this.transcribeViaCli(wavFilePath).then(resolve).catch(reject);
            }
        });
    }

    private transcribeViaCli(wavFilePath: string): Promise<string> {
        return this.shouldUseCpuOnlyMode().then((cpuOnly) => new Promise((resolve, reject) => {
            const exePath = fs.existsSync(this.binaryPath) ? this.binaryPath : this.serverBinaryPath; // use whatever we have if separate cli missing
            if (!fs.existsSync(exePath)) {
                return reject(new Error('No parakeet binary found for CLI fallback'));
            }

            const isTdt = this.modelPath.toLowerCase().includes('tdt');
            const CPU_COUNT = os.cpus().length;
            const optimalThreads = Math.max(2, CPU_COUNT - 2);

            const args = [
                'transcribe',
                '--model', this.modelPath,
                '--input', wavFilePath,
                '--decoder', isTdt ? 'tdt' : 'ctc',
                '--threads', String(optimalThreads),
            ];

            if (cpuOnly) {
                args.push('-ng');
            }

            execFile(exePath, args, {
                timeout: 60000,
                maxBuffer: 1024 * 1024,
                cwd: path.dirname(exePath)
            }, (error, stdout, stderr) => {
                if (error && !error.killed && (stdout || '').trim().length === 0) {
                    return reject(error);
                }

                // Parse output similar to whisper.cpp
                let text = stdout
                    .split('\n')
                    .map(line => line.trim())
                    .filter(line => line.length > 0)
                    .map(line => line.replace(/^\[\d{2}:\d{2}:\d{2}\.\d{3}\s-->\s\d{2}:\d{2}:\d{2}\.\d{3}\]\s*/, '').trim())
                    .join(' ')
                    .trim();

                resolve(text);
            });
        }));
    }
}
