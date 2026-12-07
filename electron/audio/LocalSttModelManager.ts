import { app, BrowserWindow } from 'electron';
import { EventEmitter } from 'events';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import {
    getLocalSttModelInfo,
    getRecommendedLocalSttModel,
    LOCAL_STT_MODEL_CATALOG,
    LocalSttBenchmarkResult,
    LocalSttModelInfo,
    LocalSttModelStatus,
} from './LocalSttModelCatalog';
import { getErrorMessage } from '../../shared/errorUtils';
import type { AvailableLocalSttAccelerators } from '../../shared/ipcTypes';
import type { NativeAudioModuleBindings } from './nativeAudioTypes';

export interface LocalSttModelDownloadSource {
    url?: string;
    mirrorBaseUrl?: string;
}

export interface LocalSttAcceleratorSettings {
    whisper?: 'auto' | 'cpu' | 'gpu';
    ort?: 'auto' | 'cpu' | 'cuda' | 'directml' | 'rocm';
    gpuDevice?: number;
}

interface PersistedLocalSttState {
    selectedModelId?: string;
    accelerator?: LocalSttAcceleratorSettings;
    benchmarks?: Record<string, LocalSttBenchmarkResult>;
}

interface DownloadTask {
    controller: AbortController;
    modelId: string;
}

const STATE_FILE = 'local-stt-state.json';
const BENCHMARK_SAMPLE_RATE = 16000;
const BENCHMARK_MAX_SECONDS = 3;
const BENCHMARK_FALLBACK_SECONDS = 1;
const BYTES_PER_MIB = 1024 * 1024;

export class LocalSttModelManager extends EventEmitter {
    private static instance: LocalSttModelManager;
    private rootDir: string;
    private modelsDir: string;
    private statePath: string;
    private state: PersistedLocalSttState = {};
    private downloads = new Map<string, DownloadTask>();
    private downloadErrors = new Map<string, string>();
    private downloadProgress = new Map<string, {
        downloadedBytes: number;
        partialSize: number;
        totalBytes: number;
        progress: number;
        downloadSpeedMbps?: number;
    }>();

    private constructor() {
        super();
        this.rootDir = path.join(app.getPath('userData'), 'local-stt');
        this.modelsDir = path.join(this.rootDir, 'models');
        this.statePath = path.join(this.rootDir, STATE_FILE);
        fs.mkdirSync(this.modelsDir, { recursive: true });
        this.cleanupInterruptedWork();
        this.loadState();
    }

    public static getInstance(): LocalSttModelManager {
        if (!LocalSttModelManager.instance) {
            LocalSttModelManager.instance = new LocalSttModelManager();
        }
        return LocalSttModelManager.instance;
    }

    public listModels(): LocalSttModelStatus[] {
        return LOCAL_STT_MODEL_CATALOG.map((model) => this.toStatus(model));
    }

    public getStatus(): {
        selectedModelId: string;
        selectedModel?: LocalSttModelStatus;
        explicitSelectedModelId: string | null;
        recommendedModelId: string;
        hasSelectedModel: boolean;
        models: LocalSttModelStatus[];
        isDownloading: boolean;
        downloadingModel: string | null;
        storageDir: string;
        accelerator: LocalSttAcceleratorSettings;
    } {
        const models = this.listModels();
        const selectedModelId = this.getSelectedModelId();
        const selectedModel = models.find((model) => model.id === selectedModelId && model.isDownloaded);
        return {
            selectedModelId,
            selectedModel,
            explicitSelectedModelId: this.getExplicitSelectedModelId(),
            recommendedModelId: getRecommendedLocalSttModel('balanced').id,
            hasSelectedModel: !!selectedModel,
            models,
            isDownloading: this.downloads.size > 0,
            downloadingModel: this.downloads.keys().next().value || null,
            storageDir: this.modelsDir,
            accelerator: this.getAccelerator(),
        };
    }

    public isReady(): boolean {
        const selected = getLocalSttModelInfo(this.getSelectedModelId());
        return !!selected && this.isModelDownloaded(selected);
    }

    public getSelectedModelId(): string {
        const stored = this.state.selectedModelId;
        if (stored) {
            const storedModel = getLocalSttModelInfo(stored);
            if (storedModel && this.isModelDownloaded(storedModel)) {
                return storedModel.id;
            }
        }

        const recommended = getRecommendedLocalSttModel('balanced');
        if (this.isModelDownloaded(recommended)) {
            return recommended.id;
        }

        const downloaded = LOCAL_STT_MODEL_CATALOG.find((model) => this.isModelDownloaded(model));
        if (downloaded) {
            return downloaded.id;
        }

        return recommended.id;
    }

    public getExplicitSelectedModelId(): string | null {
        const stored = this.state.selectedModelId;
        if (stored && getLocalSttModelInfo(stored)) {
            return stored;
        }
        return null;
    }

    public setSelectedModel(modelId: string): LocalSttModelStatus {
        const model = this.requireModel(modelId);
        if (!this.isModelDownloaded(model)) {
            throw new Error(`Download ${model.name} before selecting it.`);
        }
        this.state.selectedModelId = model.id;
        this.saveState();
        this.emitStatus();
        return this.toStatus(model);
    }

    public getSelectedModelPath(): string {
        const model = this.requireModel(this.getSelectedModelId());
        return this.getModelPath(model);
    }

    public getSelectedModel(): LocalSttModelInfo {
        return this.requireModel(this.getSelectedModelId());
    }

    public getAccelerator(): LocalSttAcceleratorSettings {
        return this.state.accelerator || { whisper: 'auto', ort: 'auto', gpuDevice: -1 };
    }

    public setAccelerator(settings: LocalSttAcceleratorSettings): void {
        this.state.accelerator = {
            ...this.getAccelerator(),
            ...settings,
        };
        this.saveState();
        this.emitStatus();
    }

    public async downloadModel(modelId: string, source?: LocalSttModelDownloadSource): Promise<LocalSttModelStatus> {
        const model = this.requireModel(modelId);
        if (this.isModelDownloaded(model)) {
            return this.toStatus(model);
        }
        if (this.downloads.has(modelId)) {
            return this.toStatus(model);
        }

        const controller = new AbortController();
        this.downloads.set(modelId, { controller, modelId });
        this.downloadErrors.delete(modelId);
        this.emitStatus();

        try {
            await this.downloadToPartial(model, controller, source);
            const partialPath = this.getPartialPath(model);
            await this.verifySha256(partialPath, model.sha256);
            await this.installPartial(model);
            this.downloadProgress.delete(modelId);
            this.downloadErrors.delete(modelId);
            if (!this.state.selectedModelId || !this.isExplicitSelectionUsable()) {
                this.state.selectedModelId = model.id;
                this.saveState();
            }
            return this.toStatus(model);
        } catch (error: unknown) {
            if (controller.signal.aborted) {
                this.downloadErrors.set(modelId, 'Download cancelled');
                console.warn(`[LocalSttModelManager] Download cancelled for model ${modelId}`);
            } else {
                this.downloadErrors.set(modelId, getErrorMessage(error));
                console.error(`[LocalSttModelManager] Download error for model ${modelId}:`, error);
            }
            throw error;
        } finally {
            this.downloads.delete(modelId);
            this.emitStatus();
        }
    }

    public cancelDownload(modelId: string): LocalSttModelStatus {
        const task = this.downloads.get(modelId);
        if (task) {
            task.controller.abort();
        }
        return this.toStatus(this.requireModel(modelId));
    }

    public deleteModel(modelId: string): LocalSttModelStatus {
        const model = this.requireModel(modelId);
        this.cancelDownload(modelId);
        fs.rmSync(this.getModelPath(model), { recursive: true, force: true });
        fs.rmSync(this.getPartialPath(model), { force: true });
        fs.rmSync(this.getExtractingPath(model), { recursive: true, force: true });
        delete this.state.benchmarks?.[modelId];
        if (this.state.selectedModelId === modelId) {
            delete this.state.selectedModelId;
        }
        this.saveState();
        this.emitStatus();
        return this.toStatus(model);
    }

    public async benchmarkModels(modelIds?: string[]): Promise<Record<string, LocalSttBenchmarkResult>> {
        const ids = modelIds?.length ? modelIds : [this.getSelectedModelId()];
        const NativeModule = require('ghost-writer-audio');
        const results: Record<string, LocalSttBenchmarkResult> = {};

        for (const modelId of ids) {
            const model = this.requireModel(modelId);
            const benchmark: LocalSttBenchmarkResult = {
                elapsedMs: 0,
                testedAt: new Date().toISOString(),
                acceleratorKey: this.getAcceleratorKey(),
            };

            try {
                if (!this.isModelDownloaded(model)) {
                    throw new Error('Model is not downloaded');
                }
                const engine = new NativeModule.LocalTranscriptionEngine();
                engine.setSttAccelerator?.(this.toNativeAcceleratorSettings(model));
                engine.loadModel({
                    modelId: model.id,
                    modelPath: this.getModelPath(model),
                    engineType: model.engineType,
                });
                const benchmarkAudio = this.getBenchmarkPcm16();
                benchmark.audioSeconds = benchmarkAudio.length / 2 / BENCHMARK_SAMPLE_RATE;
                const result = engine.transcribePcm16(benchmarkAudio, { language: 'en', translate: false });
                engine.unloadModel();
                benchmark.elapsedMs = Number(result?.elapsedMs || 0);
                benchmark.textPreview = String(result?.text || '').slice(0, 80);
            } catch (error: unknown) {
                benchmark.error = getErrorMessage(error);
            }

            results[modelId] = benchmark;
            this.state.benchmarks = {
                ...(this.state.benchmarks || {}),
                [modelId]: benchmark,
            };
        }

        this.saveState();
        this.emitStatus();
        return results;
    }

    private getBenchmarkPcm16(): Buffer {
        for (const fixturePath of this.getBenchmarkFixtureCandidates()) {
            try {
                if (fs.existsSync(fixturePath)) {
                    return this.readWavPcm16Mono16k(fixturePath, BENCHMARK_MAX_SECONDS);
                }
            } catch (error) {
                console.warn('[LocalSttModelManager] Benchmark fixture could not be used:', error);
            }
        }
        return Buffer.alloc(BENCHMARK_SAMPLE_RATE * BENCHMARK_FALLBACK_SECONDS * 2);
    }

    private getBenchmarkFixtureCandidates(): string[] {
        const candidates = [
            path.join(process.cwd(), 'assets', 'fixtures', 'stt-benchmark.wav'),
            path.join(app.getAppPath(), 'assets', 'fixtures', 'stt-benchmark.wav'),
        ];
        if (process.resourcesPath) {
            candidates.push(path.join(process.resourcesPath, 'assets', 'fixtures', 'stt-benchmark.wav'));
        }
        return Array.from(new Set(candidates));
    }

    private readWavPcm16Mono16k(filePath: string, maxSeconds: number): Buffer {
        const wav = fs.readFileSync(filePath);
        if (wav.length < 44 || wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') {
            throw new Error(`Unsupported benchmark WAV: ${filePath}`);
        }

        let offset = 12;
        let audioFormat = 0;
        let channels = 0;
        let sampleRate = 0;
        let bitsPerSample = 0;
        let dataStart = -1;
        let dataSize = 0;

        while (offset + 8 <= wav.length) {
            const chunkId = wav.toString('ascii', offset, offset + 4);
            const chunkSize = wav.readUInt32LE(offset + 4);
            const chunkStart = offset + 8;
            if (chunkId === 'fmt ') {
                audioFormat = wav.readUInt16LE(chunkStart);
                channels = wav.readUInt16LE(chunkStart + 2);
                sampleRate = wav.readUInt32LE(chunkStart + 4);
                bitsPerSample = wav.readUInt16LE(chunkStart + 14);
            } else if (chunkId === 'data') {
                dataStart = chunkStart;
                dataSize = chunkSize;
                break;
            }
            offset = chunkStart + chunkSize + (chunkSize % 2);
        }

        if (audioFormat !== 1 || channels !== 1 || sampleRate !== BENCHMARK_SAMPLE_RATE || bitsPerSample !== 16 || dataStart < 0) {
            throw new Error(`Benchmark WAV must be 16 kHz mono PCM16: ${filePath}`);
        }

        const maxBytes = Math.max(1, Math.floor(maxSeconds * BENCHMARK_SAMPLE_RATE * 2));
        return wav.subarray(dataStart, Math.min(dataStart + dataSize, dataStart + maxBytes));
    }

    public async getAvailableAccelerators(): Promise<AvailableLocalSttAccelerators> {
        try {
            const NativeModule = require('ghost-writer-audio') as NativeAudioModuleBindings;
            if (!NativeModule.LocalTranscriptionEngine) {
                throw new Error('Native local STT engine unavailable');
            }
            const engine = new NativeModule.LocalTranscriptionEngine();
            return engine.getAvailableAccelerators();
        } catch (error: unknown) {
            return {
                whisper: ['auto', 'cpu'],
                ort: ['auto', 'cpu'],
                gpuDevices: [],
                error: getErrorMessage(error),
            };
        }
    }

    private async downloadToPartial(model: LocalSttModelInfo, controller: AbortController, source?: LocalSttModelDownloadSource): Promise<void> {
        const url = this.resolveDownloadUrl(model, source);
        const partialPath = this.getPartialPath(model);
        fs.mkdirSync(path.dirname(partialPath), { recursive: true });

        // Dynamically generated files cannot be resumed via HTTP Range requests because the
        // server generates a new file every time. Wipe the partial file to start fresh.
        if (!model.sha256 && fs.existsSync(partialPath)) {
            fs.rmSync(partialPath, { force: true });
        }

        const existingSize = fs.existsSync(partialPath) ? fs.statSync(partialPath).size : 0;
        const headers: Record<string, string> = existingSize > 0 ? { Range: `bytes=${existingSize}-` } : {};

        // Use axios to bypass Electron's Chromium network stack which corrupts large binary web streams
        const axios = require('axios');
        const response = await axios.get(url, {
            headers,
            signal: controller.signal,
            responseType: 'stream',
            validateStatus: () => true // Allow us to handle status manually
        });

        if (response.status !== 200 && response.status !== 206) {
            throw new Error(`Download failed for ${model.name}: HTTP ${response.status}`);
        }
        if (existingSize > 0 && response.status !== 206) {
            fs.rmSync(partialPath, { force: true });
        }

        const append = existingSize > 0 && response.status === 206;
        const writeStream = fs.createWriteStream(partialPath, { flags: append ? 'a' : 'w' });
        const contentLength = Number(response.headers['content-length'] || '0');
        const fallbackTotalBytes = Math.max(model.sizeMb * BYTES_PER_MIB, existingSize);
        const totalBytes = contentLength > 0 ? (append ? existingSize + contentLength : contentLength) : fallbackTotalBytes;
        let downloadedBytes = append ? existingSize : 0;
        let sessionDownloadedBytes = 0;
        const startedAt = Date.now();

        if (!response.data) {
            throw new Error(`Download failed for ${model.name}: empty response body`);
        }

        const body = response.data;
        await new Promise<void>((resolve, reject) => {
            body.on('data', (chunk: Buffer) => {
                downloadedBytes += chunk.length;
                sessionDownloadedBytes += chunk.length;
                const elapsedSeconds = Math.max((Date.now() - startedAt) / 1000, 0.001);
                this.downloadProgress.set(model.id, {
                    downloadedBytes,
                    partialSize: downloadedBytes,
                    totalBytes,
                    progress: totalBytes > 0 ? Math.round((downloadedBytes / totalBytes) * 100) : 0,
                    downloadSpeedMbps: sessionDownloadedBytes / BYTES_PER_MIB / elapsedSeconds,
                });
                this.emitStatus();
            });
            body.on('error', reject);
            writeStream.on('error', reject);
            writeStream.on('finish', () => {
                if (contentLength > 0 && downloadedBytes < totalBytes) {
                    reject(new Error(`Download interrupted: received ${downloadedBytes} of ${totalBytes} bytes.`));
                } else {
                    resolve();
                }
            });
            body.pipe(writeStream);
        });
    }

    private async installPartial(model: LocalSttModelInfo): Promise<void> {
        const partialPath = this.getPartialPath(model);
        const finalPath = this.getModelPath(model);

        if (!model.isDirectory) {
            fs.renameSync(partialPath, finalPath);
            return;
        }

        const extractingPath = this.getExtractingPath(model);
        fs.rmSync(extractingPath, { recursive: true, force: true });
        fs.mkdirSync(extractingPath, { recursive: true });
        await this.extractTarGz(partialPath, extractingPath);
        const extractedModelPath = this.resolveExtractedModelPath(extractingPath, model);
        fs.rmSync(finalPath, { recursive: true, force: true });
        if (extractedModelPath === extractingPath) {
            fs.renameSync(extractingPath, finalPath);
        } else {
            fs.renameSync(extractedModelPath, finalPath);
            fs.rmSync(extractingPath, { recursive: true, force: true });
        }
        fs.rmSync(partialPath, { force: true });
    }

    private resolveExtractedModelPath(extractingPath: string, model: LocalSttModelInfo): string {
        const directChild = path.join(extractingPath, model.filename);
        if (fs.existsSync(directChild) && fs.statSync(directChild).isDirectory()) {
            return directChild;
        }

        const entries = fs.readdirSync(extractingPath);
        if (entries.length === 1) {
            const onlyChild = path.join(extractingPath, entries[0]);
            if (fs.statSync(onlyChild).isDirectory()) {
                return onlyChild;
            }
        }

        return extractingPath;
    }

    private async extractTarGz(archivePath: string, outputDir: string): Promise<void> {
        const fileBuffer = fs.readFileSync(archivePath);
        let tarBuffer: Buffer;

        // Check gzip magic bytes (1F 8B). Electron's Chromium network stack can sometimes
        // silently auto-decompress gzip streams on the fly.
        if (fileBuffer.length > 2 && fileBuffer[0] === 0x1f && fileBuffer[1] === 0x8b) {
            tarBuffer = zlib.gunzipSync(fileBuffer);
        } else {
            tarBuffer = fileBuffer;
        }

        let offset = 0;

        while (offset + 512 <= tarBuffer.length) {
            const header = tarBuffer.subarray(offset, offset + 512);
            offset += 512;
            if (header.every((byte) => byte === 0)) {
                break;
            }

            const rawName = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
            const prefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
            const name = path.normalize(prefix ? path.join(prefix, rawName) : rawName);
            if (!name || name.startsWith('..') || path.isAbsolute(name)) {
                throw new Error(`Unsafe tar entry path: ${name}`);
            }

            const type = header.subarray(156, 157).toString('utf8');
            const sizeOctal = header.subarray(124, 136).toString('utf8').replace(/\0.*$/, '').trim();
            const size = parseInt(sizeOctal || '0', 8);
            const targetPath = path.join(outputDir, name);

            if (type === '5') {
                fs.mkdirSync(targetPath, { recursive: true });
            } else if (type === '0' || type === '') {
                fs.mkdirSync(path.dirname(targetPath), { recursive: true });
                fs.writeFileSync(targetPath, tarBuffer.subarray(offset, offset + size));
            }

            offset += Math.ceil(size / 512) * 512;
        }
    }

    private async verifySha256(filePath: string, expectedSha256?: string): Promise<void> {
        if (!expectedSha256) return;
        const hash = crypto.createHash('sha256');
        await new Promise<void>((resolve, reject) => {
            const stream = fs.createReadStream(filePath);
            stream.on('data', (chunk) => hash.update(chunk));
            stream.on('error', reject);
            stream.on('end', resolve);
        });
        const actual = hash.digest('hex');
        if (actual !== expectedSha256) {
            fs.rmSync(filePath, { force: true });
            throw new Error(`SHA256 mismatch for ${path.basename(filePath)}. Expected ${expectedSha256}, got ${actual}`);
        }
    }

    private resolveDownloadUrl(model: LocalSttModelInfo, source?: LocalSttModelDownloadSource): string {
        if (source?.url) {
            return source.url;
        }
        if (source?.mirrorBaseUrl) {
            return `${source.mirrorBaseUrl.replace(/\/$/, '')}/${path.basename(model.url)}`;
        }
        return model.url;
    }

    private toStatus(model: LocalSttModelInfo): LocalSttModelStatus {
        const progress = this.downloadProgress.get(model.id);
        const localPath = this.getModelPath(model);
        const partialPath = this.getPartialPath(model);
        const partialSize = progress?.partialSize ?? (fs.existsSync(partialPath) ? fs.statSync(partialPath).size : 0);
        const isDownloaded = this.isModelDownloaded(model);
        const isDownloading = this.downloads.has(model.id);
        const totalBytes = progress?.totalBytes ?? Math.max(model.sizeMb * BYTES_PER_MIB, partialSize);
        const computedProgress = progress?.progress ?? (isDownloaded ? 100 : totalBytes > 0 ? Math.round((partialSize / totalBytes) * 100) : 0);

        return {
            ...model,
            isDownloaded,
            isDownloading,
            partialSize,
            downloadedBytes: progress?.downloadedBytes ?? partialSize,
            totalBytes,
            downloadSpeedMbps: progress?.downloadSpeedMbps,
            progress: Math.max(0, Math.min(100, computedProgress)),
            state: isDownloaded ? 'downloaded' : isDownloading ? 'downloading' : this.downloadErrors.has(model.id) ? 'error' : 'not-downloaded',
            selected: this.getSelectedModelId() === model.id && isDownloaded,
            localPath,
            error: this.downloadErrors.get(model.id),
            benchmark: this.state.benchmarks?.[model.id],
        };
    }

    private isModelDownloaded(model: LocalSttModelInfo): boolean {
        const modelPath = this.getModelPath(model);
        if (!fs.existsSync(modelPath)) {
            return false;
        }
        return model.isDirectory ? fs.statSync(modelPath).isDirectory() : fs.statSync(modelPath).isFile();
    }

    private getModelPath(model: LocalSttModelInfo): string {
        return path.join(this.modelsDir, model.filename);
    }

    private getPartialPath(model: LocalSttModelInfo): string {
        return path.join(this.modelsDir, `${model.filename}.partial`);
    }

    private getExtractingPath(model: LocalSttModelInfo): string {
        return path.join(this.modelsDir, `${model.filename}.extracting`);
    }

    private requireModel(modelId: string): LocalSttModelInfo {
        const model = getLocalSttModelInfo(modelId);
        if (!model) {
            throw new Error(`Unknown local STT model: ${modelId}`);
        }
        return model;
    }

    private isExplicitSelectionUsable(): boolean {
        const selectedModelId = this.state.selectedModelId;
        if (!selectedModelId) return false;
        const selectedModel = getLocalSttModelInfo(selectedModelId);
        return !!selectedModel && this.isModelDownloaded(selectedModel);
    }

    private cleanupInterruptedWork(): void {
        if (!fs.existsSync(this.modelsDir)) return;
        for (const entry of fs.readdirSync(this.modelsDir)) {
            if (entry.endsWith('.extracting')) {
                fs.rmSync(path.join(this.modelsDir, entry), { recursive: true, force: true });
            }
        }
    }

    private loadState(): void {
        try {
            if (fs.existsSync(this.statePath)) {
                this.state = JSON.parse(fs.readFileSync(this.statePath, 'utf8'));
            }
        } catch (error) {
            console.warn('[LocalSttModelManager] Failed to load state:', error);
            this.state = {};
        }
    }

    private saveState(): void {
        fs.mkdirSync(this.rootDir, { recursive: true });
        fs.writeFileSync(this.statePath, JSON.stringify(this.state, null, 2));
    }

    private getAcceleratorKey(): string {
        const settings = this.getAccelerator();
        return `whisper:${settings.whisper || 'auto'}|ort:${settings.ort || 'auto'}|gpu:${settings.gpuDevice ?? -1}`;
    }

    private toNativeAcceleratorSettings(model?: LocalSttModelInfo): { whisper?: string; ort?: string; gpuDevice: number } {
        const settings = this.getAccelerator();
        const ort = model?.engineType === 'moonshine-streaming' && settings.ort === 'directml'
            ? 'cpu'
            : settings.ort;
        return {
            whisper: settings.whisper,
            ort,
            gpuDevice: settings.gpuDevice ?? -1,
        };
    }

    private emitStatus(): void {
        const status = this.getStatus();
        this.emit('status', status);
        for (const win of BrowserWindow.getAllWindows()) {
            if (!win.isDestroyed()) {
                win.webContents.send('local-stt-model-status', status);
            }
        }
    }
}
