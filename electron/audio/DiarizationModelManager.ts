import { app } from 'electron';
import { EventEmitter, once } from 'events';
import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';

const EMBEDDING_MODEL = {
    fileName: '3dspeaker_speech_eres2net_base_sv_zh-cn_3dspeaker_16k.onnx',
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_eres2net_base_sv_zh-cn_3dspeaker_16k.onnx',
    bytes: 39_593_761,
    sha256: '1a331345f04805badbb495c775a6ddffcdd1a732567d5ec8b3d5749e3c7a5e4b',
};

const SEGMENTATION_ARCHIVE = {
    fileName: 'sherpa-onnx-pyannote-segmentation-3-0.tar.bz2',
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-segmentation-models/sherpa-onnx-pyannote-segmentation-3-0.tar.bz2',
    bytes: 6_958_444,
    sha256: '24615ee884c897d9d2ba09bb4d30da6bb1b15e685065962db5b02e76e4996488',
};

export interface DiarizationModelStatus {
    state: 'not-downloaded' | 'downloading' | 'ready' | 'failed';
    progress: number;
    embeddingModelPath: string | null;
    segmentationModelPath: string | null;
    error?: string;
}

interface DownloadAsset {
    fileName: string;
    url: string;
    bytes: number;
    sha256: string;
}

export class DiarizationModelManager extends EventEmitter {
    private static instance: DiarizationModelManager;
    private state: DiarizationModelStatus['state'] = 'not-downloaded';
    private progress = 0;
    private error: string | undefined;
    private abortController: AbortController | null = null;

    public static getInstance(): DiarizationModelManager {
        if (!DiarizationModelManager.instance) {
            DiarizationModelManager.instance = new DiarizationModelManager();
        }
        return DiarizationModelManager.instance;
    }

    public getModelDirectory(): string {
        return path.join(app.getPath('userData'), 'diarization', 'sherpa-onnx-v1');
    }

    public getEmbeddingModelPath(): string {
        return path.join(this.getModelDirectory(), EMBEDDING_MODEL.fileName);
    }

    public getSegmentationModelPath(): string {
        return path.join(
            this.getModelDirectory(),
            'sherpa-onnx-pyannote-segmentation-3-0',
            'model.onnx',
        );
    }

    public isIdentityReady(): boolean {
        return this.isVerifiedFile(this.getEmbeddingModelPath(), EMBEDDING_MODEL);
    }

    public isDiarizationReady(): boolean {
        return this.isIdentityReady() && fs.existsSync(this.getSegmentationModelPath());
    }

    public getStatus(): DiarizationModelStatus {
        if (this.state !== 'downloading' && this.isDiarizationReady()) {
            this.state = 'ready';
            this.progress = 1;
            this.error = undefined;
        }

        return {
            state: this.state,
            progress: this.progress,
            embeddingModelPath: this.isIdentityReady() ? this.getEmbeddingModelPath() : null,
            segmentationModelPath: fs.existsSync(this.getSegmentationModelPath())
                ? this.getSegmentationModelPath()
                : null,
            error: this.error,
        };
    }

    public async download(): Promise<DiarizationModelStatus> {
        if (this.state === 'downloading') {
            return this.getStatus();
        }
        if (this.isDiarizationReady()) {
            return this.getStatus();
        }

        this.state = 'downloading';
        this.progress = 0;
        this.error = undefined;
        this.abortController = new AbortController();
        this.emitStatus();

        const modelDirectory = this.getModelDirectory();
        fs.mkdirSync(modelDirectory, { recursive: true });

        try {
            await this.downloadAsset(EMBEDDING_MODEL, 0, 0.8);
            const archivePath = await this.downloadAsset(SEGMENTATION_ARCHIVE, 0.8, 0.95);
            await this.extractSegmentationArchive(archivePath);

            if (!this.isDiarizationReady()) {
                throw new Error('The diarization model pack did not contain the expected model files.');
            }

            this.state = 'ready';
            this.progress = 1;
            this.error = undefined;
            this.abortController = null;
            this.emitStatus();
            return this.getStatus();
        } catch (error) {
            this.state = 'failed';
            this.error = error instanceof Error ? error.message : String(error);
            this.abortController = null;
            this.emitStatus();
            throw error;
        }
    }

    public cancelDownload(): DiarizationModelStatus {
        this.abortController?.abort();
        this.abortController = null;
        this.state = this.isDiarizationReady() ? 'ready' : 'not-downloaded';
        this.progress = this.state === 'ready' ? 1 : 0;
        this.error = undefined;
        this.emitStatus();
        return this.getStatus();
    }

    public delete(): DiarizationModelStatus {
        this.cancelDownload();
        const modelDirectory = path.resolve(this.getModelDirectory());
        const expectedParent = path.resolve(app.getPath('userData'), 'diarization');
        if (!modelDirectory.startsWith(`${expectedParent}${path.sep}`)) {
            throw new Error('Refusing to delete an unexpected diarization model path.');
        }
        fs.rmSync(modelDirectory, { recursive: true, force: true });
        this.state = 'not-downloaded';
        this.progress = 0;
        this.emitStatus();
        return this.getStatus();
    }

    private async downloadAsset(asset: DownloadAsset, progressStart: number, progressEnd: number): Promise<string> {
        const destination = path.join(this.getModelDirectory(), asset.fileName);
        if (this.isVerifiedFile(destination, asset)) {
            this.progress = progressEnd;
            this.emitStatus();
            return destination;
        }

        const partial = `${destination}.partial`;
        fs.rmSync(partial, { force: true });
        const signal = this.abortController?.signal;

        const response = await fetch(asset.url, {
            headers: { 'User-Agent': 'Ghost-Writer' },
            redirect: 'follow',
            signal,
        });
        if (!response.ok || !response.body) {
            throw new Error(`Model download failed with HTTP ${response.status}.`);
        }

        const hash = createHash('sha256');
        let received = 0;
        const output = fs.createWriteStream(partial, { flags: 'wx' });

        try {
            for await (const value of response.body) {
                const chunk = Buffer.from(value);
                received += chunk.length;
                hash.update(chunk);
                if (!output.write(chunk)) {
                    await once(output, 'drain');
                }
                const ratio = Math.min(received / asset.bytes, 1);
                this.progress = progressStart + ((progressEnd - progressStart) * ratio);
                this.emitStatus();
            }
            await new Promise<void>((resolve, reject) => {
                output.once('error', reject);
                output.end(resolve);
            });

            const digest = hash.digest('hex');
            if (received !== asset.bytes || digest !== asset.sha256) {
                throw new Error(`Checksum verification failed for ${asset.fileName}.`);
            }
            fs.renameSync(partial, destination);
        } catch (error) {
            output.destroy();
            fs.rmSync(partial, { force: true });
            if (signal?.aborted) {
                throw new Error('Diarization model download cancelled.');
            }
            throw error;
        }

        return destination;
    }

    private async extractSegmentationArchive(archivePath: string): Promise<void> {
        await new Promise<void>((resolve, reject) => {
            const child = spawn('tar', ['-xjf', archivePath, '-C', this.getModelDirectory()], {
                windowsHide: true,
                stdio: ['ignore', 'ignore', 'pipe'],
            });
            let stderr = '';
            child.stderr.on('data', (chunk: Buffer) => {
                stderr += chunk.toString();
            });
            child.on('error', reject);
            child.on('close', (code) => {
                if (code === 0) {
                    this.progress = 1;
                    this.emitStatus();
                    resolve();
                } else {
                    reject(new Error(`Could not extract the diarization model pack: ${stderr.trim() || `tar exited ${code}`}`));
                }
            });
        });
    }

    private isVerifiedFile(filePath: string, asset: DownloadAsset): boolean {
        if (!fs.existsSync(filePath)) return false;
        const stat = fs.statSync(filePath);
        if (stat.size !== asset.bytes) return false;
        const digest = createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
        return digest === asset.sha256;
    }

    private emitStatus(): void {
        this.emit('status', this.getStatus());
    }
}
