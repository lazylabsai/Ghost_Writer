/**
 * ParakeetModelManager - Manages parakeet.cpp binary and model downloads
 *
 * Handles:
 *   - Downloading pre-built parakeet.cpp binaries for Windows, macOS, and Linux
 *   - Downloading GGUF parakeet model files from Hugging Face
 *   - Providing paths to LocalParakeetSTT
 *
 * Storage location: {app.getPath('userData')}/parakeet/
 *   ├── bin/
 *   │   ├── parakeet-cli (required binary)
 *   │   └── parakeet-server (optional binary, when available)
 *   └── models/
 *       └── parakeet-rnnt-0.6b-q8_0.gguf (model)
 */

import * as fs from 'fs';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { app } from 'electron';
import {
    buildParakeetFallbackBinaryUrls,
    buildParakeetModelUrl,
    getDefaultParakeetModelKey,
    getParakeetGitHubReleaseApiUrl,
    getParakeetModelCatalog,
    getParakeetReleaseSettings,
    isParakeetSupportedPlatform,
    isParakeetVersionCompatible,
    parseParakeetVersion,
} from './parakeetReleaseConfig';

let PARAKEET_CPP_VERSION = getParakeetReleaseSettings().fallbackVersion;
let cachedBinaryUrls: {
    cpu: string;
    cuda: string;
    macosCpu: string;
    macosMetal: string;
    linuxCpuX64: string;
    linuxCudaX64: string;
    linuxCpuArm64: string;
} | null = null;
const PARAKEET_SERVER_VALIDATION_TIMEOUT_MS = 15000;
const BINARY_RETRY_COOLDOWN_MS = 2 * 60 * 1000;

type ParakeetBinaryMode = 'cpu' | 'cuda' | 'metal' | 'unknown';

interface ParakeetBinaryMetadata {
    mode: ParakeetBinaryMode;
    url?: string;
    version?: string;
    installedAt?: string;
}

export interface ParakeetBinaryValidation {
    ok: boolean;
    error?: string;
    detectedVersion?: string | null;
    hasCliBinary: boolean;
    hasServerBinary: boolean;
    executionMode: 'server' | 'cli';
}

function exactReleaseAssetUrl(assets: any[], name: string): string | undefined {
    return assets.find((asset: any) => asset?.name === name)?.browser_download_url;
}

const getParakeetBinaryUrls = async (): Promise<typeof cachedBinaryUrls> => {
    if (!isParakeetSupportedPlatform()) return null;
    if (cachedBinaryUrls) return cachedBinaryUrls;

    const settings = getParakeetReleaseSettings();

    try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 5000);
        const res = await fetch(getParakeetGitHubReleaseApiUrl(), {
            headers: { 'User-Agent': 'GhostWriter-App' },
            signal: controller.signal
        });
        clearTimeout(timeoutId);

        if (res.ok) {
            const data = await res.json();
            PARAKEET_CPP_VERSION = data.tag_name;

            const releaseAssets = Array.isArray(data.assets) ? data.assets : [];
            const releaseVersion = data.tag_name || settings.fallbackVersion;
            const winCpu = exactReleaseAssetUrl(releaseAssets, `parakeet-${releaseVersion}-bin-win-cpu-x64.zip`);
            const winCuda = exactReleaseAssetUrl(releaseAssets, `parakeet-${releaseVersion}-bin-win-cuda-x64.zip`);
            const macCpu = exactReleaseAssetUrl(releaseAssets, `parakeet-${releaseVersion}-bin-macos-cpu-x64.tar.gz`);
            const macMetal = exactReleaseAssetUrl(releaseAssets, `parakeet-${releaseVersion}-bin-macos-metal-arm64.tar.gz`);
            const linuxCpuX64 = exactReleaseAssetUrl(releaseAssets, `parakeet-${releaseVersion}-bin-linux-cpu-x64.tar.gz`);
            const linuxCudaX64 = exactReleaseAssetUrl(releaseAssets, `parakeet-${releaseVersion}-bin-linux-cuda-x64.tar.gz`);
            const linuxCpuArm64 = exactReleaseAssetUrl(releaseAssets, `parakeet-${releaseVersion}-bin-linux-cpu-arm64.tar.gz`);

            if (winCpu && winCuda && macCpu && macMetal && linuxCpuX64 && linuxCudaX64 && linuxCpuArm64) {
                cachedBinaryUrls = {
                    cpu: winCpu,
                    cuda: winCuda,
                    macosCpu: macCpu,
                    macosMetal: macMetal,
                    linuxCpuX64,
                    linuxCudaX64,
                    linuxCpuArm64,
                };
                return cachedBinaryUrls;
            }
        }
    } catch (e) { /* Silent fallback */ }

    cachedBinaryUrls = buildParakeetFallbackBinaryUrls(settings.fallbackVersion);
    PARAKEET_CPP_VERSION = settings.fallbackVersion;
    return cachedBinaryUrls;
};

const PARAKEET_MODELS: Record<string, { url: string; size: string }> = Object.fromEntries(
    Object.entries(getParakeetModelCatalog()).map(([modelKey, model]) => [
        modelKey,
        {
            url: buildParakeetModelUrl(modelKey) || '',
            size: model.size,
        },
    ])
);

const DEFAULT_MODEL = getDefaultParakeetModelKey();

export interface ParakeetPaths {
    binaryPath: string;
    modelPath: string;
    isReady: boolean;
}

export class ParakeetModelManager {
    private static instance: ParakeetModelManager | null = null;
    private parakeetDir: string;
    private binDir: string;
    private modelsDir: string;
    private selectedModel: string;
    private isDownloading: boolean = false;
    private downloadProgress: number = 0;
    private downloadingModelName: string | null = null;
    private binarySetupPromise: Promise<boolean> | null = null;
    private lastBinaryDownloadFailureAt: number = 0;
    private lastBinaryDownloadFailureReason: string | null = null;

    constructor(model: string = DEFAULT_MODEL) {
        this.selectedModel = model;

        const userDataPath = app.getPath('userData');
        this.parakeetDir = path.join(userDataPath, 'parakeet');
        this.binDir = path.join(this.parakeetDir, 'bin');
        this.modelsDir = path.join(this.parakeetDir, 'models');

        this.ensureDirectories();
    }

    public static getInstance(model?: string): ParakeetModelManager {
        if (!ParakeetModelManager.instance) {
            let initialModel = model;
            if (!initialModel) {
                try {
                    const { CredentialsManager } = require('../services/CredentialsManager');
                    const saved = CredentialsManager.getInstance().getLocalParakeetModel();
                    if (saved) {
                        initialModel = saved;
                    }
                } catch (e) {
                    console.error('Failed to load saved parakeet model:', e);
                }
            }
            ParakeetModelManager.instance = new ParakeetModelManager(initialModel || DEFAULT_MODEL);
        }
        return ParakeetModelManager.instance;
    }

    private ensureDirectories(): void {
        [this.parakeetDir, this.binDir, this.modelsDir].forEach(dir => {
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        });
    }

    public setModel(model: string): void {
        if (PARAKEET_MODELS[model]) {
            if (this.selectedModel === model) return;
            this.selectedModel = model;
            try {
                const { CredentialsManager } = require('../services/CredentialsManager');
                CredentialsManager.getInstance().setLocalParakeetModel(model);
            } catch (e) {
                console.error('Failed to save parakeet model preference:', e);
            }
            console.log(`[ParakeetModelManager] Model switched to: ${model}`);
        } else {
            console.error(`[ParakeetModelManager] Invalid model requested: ${model}`);
        }
    }

    public getPaths(): ParakeetPaths {
        const binaryPath = this.getBinaryPath();
        const modelPath = this.getModelPath();

        return {
            binaryPath,
            modelPath,
            isReady: this.isReady(),
        };
    }

    public getBinaryPath(): string {
        const { CredentialsManager } = require('../services/CredentialsManager');
        const customPath = CredentialsManager.getInstance().getLocalParakeetBinaryPath();
        if (customPath && fs.existsSync(customPath)) {
            return customPath;
        }

        const defaultName = process.platform === 'win32' ? 'parakeet-cli.exe' : 'parakeet-cli';
        return path.join(this.binDir, defaultName);
    }

    public getServerBinaryPath(): string {
        const cliPath = this.getBinaryPath();
        const ext = path.extname(cliPath);
        return path.join(path.dirname(cliPath), `parakeet-server${ext}`);
    }

    private ensureBinaryExecutable(): void {
        if (process.platform === 'win32') {
            return;
        }

        for (const binPath of [this.getBinaryPath(), this.getServerBinaryPath()]) {
            if (fs.existsSync(binPath)) {
                fs.chmodSync(binPath, 0o755);
            }
        }
    }

    public getModelPath(): string {
        const modelKey = this.selectedModel;
        const url = PARAKEET_MODELS[modelKey]?.url || PARAKEET_MODELS['small'].url;
        const modelName = url.split('/').pop() || 'parakeet-rnnt-0.6b-q8_0.gguf';
        const standardPath = path.join(this.modelsDir, modelName);
        if (fs.existsSync(standardPath)) {
            return standardPath;
        }

        const { CredentialsManager } = require('../services/CredentialsManager');
        const customPath = CredentialsManager.getInstance().getLocalParakeetModelPath();
        if (customPath && fs.existsSync(customPath)) {
            return customPath;
        }

        return standardPath;
    }

    public isReady(): boolean {
        return this.validateBinaryBundle(false).ok && fs.existsSync(this.getModelPath());
    }

    public hasBinary(): boolean {
        return fs.existsSync(this.getBinaryPath());
    }

    public hasModel(): boolean {
        return fs.existsSync(this.getModelPath());
    }

    public hasServerBinary(): boolean {
        return fs.existsSync(this.getServerBinaryPath());
    }

    private getBinaryMetadataPath(): string {
        return path.join(this.binDir, 'parakeet-bundle.json');
    }

    private readBinaryMetadata(): ParakeetBinaryMetadata | null {
        try {
            const metadataPath = this.getBinaryMetadataPath();
            if (!fs.existsSync(metadataPath)) return null;
            return JSON.parse(fs.readFileSync(metadataPath, 'utf8')) as ParakeetBinaryMetadata;
        } catch {
            return null;
        }
    }

    private writeBinaryMetadata(metadata: ParakeetBinaryMetadata): void {
        try {
            fs.writeFileSync(this.getBinaryMetadataPath(), JSON.stringify(metadata, null, 2));
        } catch (error) {
            console.warn('[ParakeetModelManager] Failed to write binary metadata:', error);
        }
    }

    private recordBinaryDownloadFailure(reason: string): void {
        this.lastBinaryDownloadFailureAt = Date.now();
        this.lastBinaryDownloadFailureReason = reason;
    }

    private clearBinaryDownloadFailure(): void {
        this.lastBinaryDownloadFailureAt = 0;
        this.lastBinaryDownloadFailureReason = null;
    }

    private getBinaryRetryCooldownRemainingMs(): number {
        if (!this.lastBinaryDownloadFailureAt) return 0;
        return Math.max(0, BINARY_RETRY_COOLDOWN_MS - (Date.now() - this.lastBinaryDownloadFailureAt));
    }

    public validateBinaryBundle(logFailures: boolean = true): ParakeetBinaryValidation {
        const exePath = this.getBinaryPath();
        const serverPath = this.getServerBinaryPath();
        const hasCliBinary = fs.existsSync(exePath);
        const hasServerBinary = fs.existsSync(serverPath);
        const executionMode = hasServerBinary ? 'server' : 'cli';

        if (!hasCliBinary) {
            return {
                ok: false,
                error: `Parakeet CLI binary not found: ${exePath}`,
                detectedVersion: null,
                hasCliBinary,
                hasServerBinary,
                executionMode,
            };
        }

        const binDir = path.dirname(exePath);
        const env = { ...process.env };
        if (process.platform === 'win32') {
            env.PATH = `${binDir}${path.delimiter}${env.PATH || ''}`;
            env.CUDA_VISIBLE_DEVICES = env.CUDA_VISIBLE_DEVICES || '0';
        }

        const result = spawnSync(exePath, ['--help'], {
            cwd: binDir,
            env,
            windowsHide: true,
            timeout: PARAKEET_SERVER_VALIDATION_TIMEOUT_MS,
            encoding: 'utf8',
        });

        if (result.error) {
            const error = `Parakeet validation failed: ${result.error.message}`;
            if (logFailures) console.warn(`[ParakeetModelManager] ${error}`);
            return { ok: false, error, detectedVersion: null, hasCliBinary, hasServerBinary, executionMode };
        }

        const output = `${result.stdout || ''}\n${result.stderr || ''}`;
        const lowerOutput = output.toLowerCase();
        const detectedVersion = parseParakeetVersion(output);
        const minimumVersion = getParakeetReleaseSettings().minimumCompatibleVersion;

        if (!(result.status === 0 || lowerOutput.includes('usage:') || lowerOutput.includes('parakeet-cli'))) {
            const firstLines = output.trim().split(/\r?\n/).slice(0, 3).join(' | ');
            const exitCode = result.status ?? result.signal ?? 'unknown';
            const error = `Parakeet validation exited with code ${exitCode}${firstLines ? `: ${firstLines}` : ''}`;
            if (logFailures) console.warn(`[ParakeetModelManager] ${error}`);
            return { ok: false, error, detectedVersion, hasCliBinary, hasServerBinary, executionMode };
        }

        if (!isParakeetVersionCompatible(detectedVersion, minimumVersion)) {
            const error = `Parakeet binary version ${detectedVersion} is below the minimum compatible version ${minimumVersion}`;
            if (logFailures) console.warn(`[ParakeetModelManager] ${error}`);
            return { ok: false, error, detectedVersion, hasCliBinary, hasServerBinary, executionMode };
        }

        return { ok: true, detectedVersion, hasCliBinary, hasServerBinary, executionMode };
    }

    public async ensureBinary(): Promise<boolean> {
        if (this.binarySetupPromise) return this.binarySetupPromise;
        this.binarySetupPromise = this.ensureBinaryInternal();
        try {
            return await this.binarySetupPromise;
        } finally {
            this.binarySetupPromise = null;
        }
    }

    private async ensureBinaryInternal(): Promise<boolean> {
        if (this.isDownloading) return false;

        let useGPU = false;
        try {
            const { GPUHelper } = require('../utils/GPUHelper');
            const gpu = await GPUHelper.detectGPU();
            useGPU = gpu.isNvidia;
        } catch (e) { }

        if (this.hasBinary()) {
            const validation = this.validateBinaryBundle(false);
            if (validation.ok) return true;
        }

        const retryCooldownMs = this.getBinaryRetryCooldownRemainingMs();
        if (retryCooldownMs > 0) {
            console.warn(`[ParakeetModelManager] Skipping automatic binary download after recent failure (${Math.ceil(retryCooldownMs / 1000)}s cooldown remaining): ${this.lastBinaryDownloadFailureReason || 'unknown error'}`);
            return false;
        }

        if (useGPU && process.platform === 'win32') {
            console.log('[ParakeetModelManager] Downloading CUDA-enabled parakeet bundle...');
            const gpuOk = await this.downloadBinary(true);
            if (gpuOk) return true;
        }

        console.log('[ParakeetModelManager] Downloading CPU parakeet bundle...');
        const cpuOk = await this.downloadBinary(false);
        if (!cpuOk) {
            this.recordBinaryDownloadFailure('Failed to download or validate the Parakeet binary bundle.');
        }
        return cpuOk;
    }

    private flattenDirectory(dir: string): void {
        try {
            const items = fs.readdirSync(dir);
            if (items.length === 1) {
                const subPath = path.join(dir, items[0]);
                if (fs.statSync(subPath).isDirectory()) {
                    const subItems = fs.readdirSync(subPath);
                    subItems.forEach(item => {
                        const src = path.join(subPath, item);
                        const dest = path.join(dir, item);
                        fs.renameSync(src, dest);
                    });
                    fs.rmdirSync(subPath);
                }
            }
        } catch (e) {
            console.error('[ParakeetModelManager] Error flattening directory:', e);
        }
    }

    private async downloadBinary(cuda: boolean): Promise<boolean> {
        const urls = await getParakeetBinaryUrls();
        if (!urls) return false;

        let url = urls.cpu;
        let binaryMode: ParakeetBinaryMode = 'cpu';
        if (process.platform === 'win32' && cuda) {
            url = urls.cuda;
            binaryMode = 'cuda';
        }
        if (process.platform === 'darwin') {
            const isArm = process.arch === 'arm64';
            url = isArm ? urls.macosMetal : urls.macosCpu;
            binaryMode = isArm ? 'metal' : 'cpu';
        }
        if (process.platform === 'linux') {
            const isArm = process.arch === 'arm64';
            url = isArm ? urls.linuxCpuArm64 : (cuda ? urls.linuxCudaX64 : urls.linuxCpuX64);
            binaryMode = cuda && !isArm ? 'cuda' : 'cpu';
        }

        this.isDownloading = true;

        try {
            fs.rmSync(this.binDir, { recursive: true, force: true });
            fs.mkdirSync(this.binDir, { recursive: true });

            const archivePath = path.join(this.parakeetDir, process.platform === 'win32' ? 'parakeet-bin.zip' : 'parakeet-bin.tar.gz');
            this.downloadingModelName = 'binary';
            await this.downloadFile(url, archivePath);

            if (process.platform === 'win32') {
                await this.extractZip(archivePath, this.binDir);
            } else {
                const { execSync } = require('child_process');
                execSync(`tar -xzf "${archivePath}" -C "${this.binDir}"`, { timeout: 60000 });
            }

            this.flattenDirectory(this.binDir);

            try { fs.unlinkSync(archivePath); } catch { }

            this.ensureBinaryExecutable();

            const validation = this.validateBinaryBundle();
            if (!validation.ok) {
                console.error(`[ParakeetModelManager] Bundle validation failed: ${validation.error}`);
                return false;
            }

            this.writeBinaryMetadata({
                mode: binaryMode,
                url,
                version: PARAKEET_CPP_VERSION,
                installedAt: new Date().toISOString(),
            });
            this.clearBinaryDownloadFailure();
            console.log(`[ParakeetModelManager] Binary ready: ${this.getBinaryPath()} (${PARAKEET_CPP_VERSION})`);
            return true;
        } catch (err) {
            console.error('[ParakeetModelManager] Failed to download binary:', err);
            return false;
        } finally {
            this.isDownloading = false;
            this.downloadProgress = 0;
            this.downloadingModelName = null;
        }
    }

    public async ensureModel(): Promise<boolean> {
        const modelKey = this.selectedModel;
        const url = PARAKEET_MODELS[modelKey]?.url || PARAKEET_MODELS['small'].url;
        const modelName = url.split('/').pop() || 'parakeet-rnnt-0.6b-q8_0.gguf';
        const standardPath = path.join(this.modelsDir, modelName);
        if (fs.existsSync(standardPath)) return true;

        const modelConfig = PARAKEET_MODELS[this.selectedModel];
        if (!modelConfig) return false;
        if (this.isDownloading) return false;

        console.log(`[ParakeetModelManager] Downloading ${modelName}...`);
        this.isDownloading = true;
        this.downloadingModelName = modelKey;

        try {
            await this.downloadFile(modelConfig.url, standardPath);
            console.log(`[ParakeetModelManager] Model ready: ${standardPath}`);
            return true;
        } catch (err) {
            console.error('[ParakeetModelManager] Failed to download model:', err);
            try { fs.unlinkSync(standardPath); } catch { }
            return false;
        } finally {
            this.isDownloading = false;
            this.downloadProgress = 0;
        }
    }

    public isPlatformSupported(): boolean {
        return isParakeetSupportedPlatform();
    }

    public hasAcceleratedSupport(): boolean {
        if (!this.hasBinary()) {
            return false;
        }

        const metadata = this.readBinaryMetadata();
        if (metadata?.mode === 'cuda' || metadata?.mode === 'metal') {
            return true;
        }

        if (process.platform === 'darwin') {
            return process.arch === 'arm64';
        }

        if (process.platform === 'win32') {
            const binDir = path.dirname(this.getBinaryPath());
            if (!fs.existsSync(binDir)) {
                return false;
            }

            return fs.readdirSync(binDir).some((fileName) => {
                const lower = fileName.toLowerCase();
                return lower.includes('cuda') || lower.includes('cublas');
            });
        }

        return false;
    }

    public async downloadSpecificModel(model: string): Promise<boolean> {
        const modelConfig = PARAKEET_MODELS[model];
        if (!modelConfig) {
            console.error(`[ParakeetModelManager] Unknown model: ${model}`);
            return false;
        }

        const modelName = modelConfig.url.split('/').pop() || 'parakeet-rnnt-0.6b-q8_0.gguf';
        const standardPath = path.join(this.modelsDir, modelName);
        if (fs.existsSync(standardPath)) {
            console.log(`[ParakeetModelManager] Model ${modelName} already exists`);
            return true;
        }

        if (this.isDownloading) {
            console.log('[ParakeetModelManager] Download already in progress');
            return false;
        }

        console.log(`[ParakeetModelManager] Downloading ${modelName} (${modelConfig.size})...`);
        this.isDownloading = true;
        this.downloadingModelName = model;
        this.downloadProgress = 0;
        this.broadcastDownloadProgress(model, 0);

        try {
            await this.downloadFile(modelConfig.url, standardPath);
            console.log(`[ParakeetModelManager] Model ready: ${standardPath}`);
            this.broadcastDownloadProgress(model, 100);
            return true;
        } catch (err) {
            console.error('[ParakeetModelManager] Failed to download model:', err);
            try { fs.unlinkSync(standardPath); } catch { }
            return false;
        } finally {
            this.isDownloading = false;
            this.downloadingModelName = null;
            this.downloadProgress = 0;
        }
    }

    public async ensureReady(): Promise<boolean> {
        const binaryOk = await this.ensureBinary();
        if (!binaryOk) return false;

        if (!this.hasModel()) {
            return await this.ensureModel();
        }

        return true;
    }

    public getStatus(): {
        hasBinary: boolean;
        hasModel: boolean;
        hasOperationalBinary: boolean;
        hasCliBinary: boolean;
        hasServerBinary: boolean;
        hasAcceleratedSupport: boolean;
        isPlatformSupported: boolean;
        isDownloading: boolean;
        selectedModel: string;
        progress: number;
        installedModels: Record<string, boolean>;
        downloadingModel: string | null;
        binaryExecutionMode: 'server' | 'cli';
        binaryValidationError?: string;
        detectedBinaryVersion?: string | null;
        binaryMode: ParakeetBinaryMode;
        binaryPath: string;
        serverBinaryPath: string;
        binaryRetryCooldownMs: number;
        platform: NodeJS.Platform;
        isMacOS: boolean;
        customBinaryPath?: string;
        customModelPath?: string;
    } {
        const validation = this.validateBinaryBundle(false);
        const metadata = this.readBinaryMetadata();
        let customBinaryPath: string | undefined;
        let customModelPath: string | undefined;

        try {
            const { CredentialsManager } = require('../services/CredentialsManager');
            const creds = CredentialsManager.getInstance();
            customBinaryPath = creds.getLocalParakeetBinaryPath();
            customModelPath = creds.getLocalParakeetModelPath();
        } catch { }

        return {
            hasBinary: this.hasBinary(),
            hasModel: this.hasModel(),
            hasOperationalBinary: validation.ok,
            hasCliBinary: validation.hasCliBinary,
            hasServerBinary: validation.hasServerBinary,
            hasAcceleratedSupport: this.hasAcceleratedSupport(),
            isPlatformSupported: this.isPlatformSupported(),
            isDownloading: this.isDownloading,
            selectedModel: this.selectedModel,
            progress: this.downloadProgress,
            installedModels: this.getInstalledModels(),
            downloadingModel: this.downloadingModelName,
            binaryExecutionMode: validation.executionMode,
            binaryValidationError: validation.error,
            detectedBinaryVersion: validation.detectedVersion,
            binaryMode: metadata?.mode || 'unknown',
            binaryPath: this.getBinaryPath(),
            serverBinaryPath: this.getServerBinaryPath(),
            binaryRetryCooldownMs: this.getBinaryRetryCooldownRemainingMs(),
            platform: process.platform,
            isMacOS: process.platform === 'darwin',
            customBinaryPath,
            customModelPath,
        };
    }

    public getInstalledModels(): Record<string, boolean> {
        const result: Record<string, boolean> = {};
        for (const [modelKey, config] of Object.entries(PARAKEET_MODELS)) {
            const modelName = config.url.split('/').pop() || 'parakeet-rnnt-0.6b-q8_0.gguf';
            result[modelKey] = fs.existsSync(path.join(this.modelsDir, modelName));
        }
        return result;
    }

    private downloadFile(url: string, destPath: string): Promise<void> {
        return new Promise((resolve, reject) => {
            const { net } = require('electron');

            console.log(`[ParakeetModelManager] Starting download from: ${url}`);
            // net.request follows redirects by default and uses system proxy
            const request = net.request(url);

            const timeout = setTimeout(() => {
                request.abort();
                console.error(`[ParakeetModelManager] Download TIMEOUT after 600s for: ${url}`);
                reject(new Error(`Download timed out after 600s: ${url}`));
            }, 600000);

            request.on('response', (response: any) => {
                clearTimeout(timeout);
                console.log(`[ParakeetModelManager] Response received: ${response.statusCode} for ${url}`);
                if (response.statusCode !== 200) {
                    reject(new Error(`HTTP ${response.statusCode} downloading ${url}`));
                    return;
                }

                const totalBytes = parseInt(response.headers['content-length'] as string || '0', 10);
                let downloadedBytes = 0;
                let lastLogPercent = 0;

                const fileStream = fs.createWriteStream(destPath);

                response.on('data', (chunk: Buffer) => {
                    downloadedBytes += chunk.length;
                    if (totalBytes > 0) {
                        const percent = Math.floor((downloadedBytes / totalBytes) * 100);
                        this.downloadProgress = percent;

                        if (this.downloadingModelName) {
                            this.broadcastDownloadProgress(this.downloadingModelName, percent);
                        } else {
                            this.broadcastDownloadProgress('unknown', percent);
                        }

                        if (percent >= lastLogPercent + 10 || percent === 100) {
                            console.log(`[ParakeetModelManager] Download progress: ${percent}% (${(downloadedBytes / 1048576).toFixed(1)}MB / ${(totalBytes / 1048576).toFixed(1)}MB)`);
                            lastLogPercent = percent;
                        }
                    }
                });

                response.pipe(fileStream);

                fileStream.on('finish', () => {
                    fileStream.close();
                    console.log(`[ParakeetModelManager] Download complete: ${path.basename(destPath)}`);
                    resolve();
                });

                fileStream.on('error', (err: any) => {
                    fs.unlinkSync(destPath);
                    reject(err);
                });
            });

            request.on('error', (err: any) => {
                clearTimeout(timeout);
                console.error(`[ParakeetModelManager] Network error:`, err);
                reject(err);
            });

            request.end();
        });
    }

    private broadcastDownloadProgress(model: string, progress: number): void {
        try {
            const { BrowserWindow } = require('electron');
            const windows = BrowserWindow.getAllWindows();
            for (const win of windows) {
                if (!win.isDestroyed()) {
                    win.webContents.send('parakeet-download-progress', { model, progress, type: 'parakeet' });
                }
            }
        } catch (e) {
            // Ignore broadcast errors
        }
    }

    private extractZip(zipPath: string, destDir: string): Promise<void> {
        return new Promise((resolve, reject) => {
            const extract = require('extract-zip');
            extract(zipPath, { dir: destDir })
                .then(() => resolve())
                .catch((err: Error) => reject(err));
        });
    }
}
