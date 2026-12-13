/**
 * CredentialsManager - Secure storage for API keys and service account paths
 * Uses Electron's safeStorage API for encryption at rest
 */

import { app, safeStorage } from 'electron';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { launchConfig } from '../config/launchConfig';
import { normalizePromptSettings } from '../llm/promptRegistry';
import type { LicenseVerificationRecord, PromptMode, PromptSettings, PromptSettingsMap } from '../llm/promptTypes';
import type { AppAccessState } from '../../shared/ipcTypes';
import { logger } from '../utils/logger';
import type {
    DiarizationMode,
    MeetingAudioMode,
    VoiceEnrollmentProfile,
} from '../../shared/meetingTypes';
import {
    normalizeAppSettings,
    type AppSettings,
} from '../../shared/appSettings';

const log = logger.createChild('CredentialsManager');

function getCredentialsPath(): string {
    return path.join(app.getPath('userData'), 'credentials.enc');
}

export interface CustomProvider {
    id: string;
    name: string;
    curlCommand: string;
}

export type SttProvider =
    | 'groq'
    | 'openai'
    | 'deepgram'
    | 'elevenlabs'
    | 'azure'
    | 'ibmwatson'
    | 'local-native';

export interface StoredCredentials {
    geminiApiKey?: string;
    groqApiKey?: string;
    openaiApiKey?: string;
    claudeApiKey?: string;
    nvidiaApiKey?: string;
    deepseekApiKey?: string;
    googleServiceAccountPath?: string;
    customProviders?: CustomProvider[];
    // STT Provider settings
    sttProvider?: SttProvider;
    groqSttApiKey?: string;
    groqSttModel?: string;
    openAiSttApiKey?: string;
    deepgramApiKey?: string;
    elevenLabsApiKey?: string;
    azureApiKey?: string;
    azureRegion?: string;
    ibmWatsonApiKey?: string;
    ibmWatsonRegion?: string;
    // Context documents
    resumePath?: string;
    jobDescriptionText?: string;
    // Customizable Prompts
    interviewPrompt?: string;
    meetingPrompt?: string;
    promptSettings?: Partial<PromptSettingsMap>;
    isMeetingMode?: boolean;
    telemetryEnabled?: boolean;
    // Ollama settings
    ollamaModel?: string;
    // Security
    airGapMode?: boolean;
    fullPrivacyPreviousSttProvider?: SttProvider;
    fullPrivacyPreviousModel?: string;
    // Licensing / install identity
    machineId?: string;
    licenseStatus?: 'beta' | 'trial' | 'paid' | 'expired';
    betaRegisteredAt?: string;
    licenseVerificationRecord?: LicenseVerificationRecord;
    // Local STT tuning
    localSttChunkIntervalMs?: number;
    // Supabase Auth & remote access state
    authUserId?: string;
    authFullName?: string;
    authVerifiedEmail?: string;
    authAccessToken?: string;
    authRefreshToken?: string;
    authExpiresAt?: number | null;
    authVerifiedAt?: string;
    cachedAccessState?: AppAccessState;
    modelPreference?: string;
    openrouterApiKey?: string;
    verifiedAnswerModels?: Record<string, { verifiedAt: number; version: number }>;
    remoteDisplayPin?: string;
    remoteDisplayPort?: number;
    remoteDisplayEnabled?: boolean;
    meetingAudioMode?: MeetingAudioMode;
    diarizationMode?: DiarizationMode;
    appSettings?: AppSettings;
    rendererSettingsMigrated?: boolean;
    voiceEnrollmentProfile?: VoiceEnrollmentProfile;
    // Stealth Mode
    isUndetectable?: boolean;
    disguiseMode?: string;
    // Prompt versioning
    promptVersion?: number;
    // Global Instructions
    globalInterviewInstructions?: string;
    globalMeetingInstructions?: string;
    // Meeting Memory
    liveCrossMeetingMemoryEnabled?: boolean;
}

export class CredentialsManager {
    private static instance: CredentialsManager;
    private credentials: StoredCredentials = {};

    private constructor() {
        // Load on construction after app ready
    }

    public static getInstance(): CredentialsManager {
        if (!CredentialsManager.instance) {
            CredentialsManager.instance = new CredentialsManager();
        }
        return CredentialsManager.instance;
    }

    /**
     * Initialize - load credentials from disk
     * Must be called after app.whenReady()
     */
    public init(): void {
        log.info(`Data path: ${app.getPath('userData')}`);
        log.info(`Loading from: ${getCredentialsPath()}`);
        this.loadCredentials();
        if ((this.credentials.sttProvider as string | undefined) === 'google') {
            this.credentials.sttProvider = 'deepgram';
            this.credentials.fullPrivacyPreviousSttProvider = undefined;
            this.saveCredentials();
        }
        if (!this.credentials.remoteDisplayPin || this.credentials.remoteDisplayPin === '0000') {
            this.credentials.remoteDisplayPin = crypto.randomInt(100000, 1000000).toString();
            this.saveCredentials();
        }
        log.info('Initialized');
    }

    // =========================================================================
    // Getters
    // =========================================================================

    public getGeminiApiKey(): string | undefined {
        return this.credentials.geminiApiKey;
    }

    public getGroqApiKey(): string | undefined {
        return this.credentials.groqApiKey;
    }

    public getOpenaiApiKey(): string | undefined {
        return this.credentials.openaiApiKey;
    }

    public getClaudeApiKey(): string | undefined {
        return this.credentials.claudeApiKey;
    }

    public getNvidiaApiKey(): string | undefined {
        return this.credentials.nvidiaApiKey;
    }

    public getDeepseekApiKey(): string | undefined {
        return this.credentials.deepseekApiKey;
    }

    public getOllamaModel(): string | undefined {
        return this.credentials.ollamaModel;
    }

    public getModelPreference(): string | undefined {
        return this.credentials.modelPreference;
    }

    public getOpenrouterApiKey(): string | undefined {
        return this.credentials.openrouterApiKey;
    }

    public getRemoteDisplayPin(): string {
        return this.credentials.remoteDisplayPin || 'not-configured';
    }

    public getRemoteDisplayPort(): number {
        return this.credentials.remoteDisplayPort || 4004;
    }

    public getRemoteDisplayEnabled(): boolean {
        return this.credentials.remoteDisplayEnabled ?? false;
    }

    public getMeetingAudioMode(): MeetingAudioMode {
        return this.readAppSettingsSnapshot().meetingAudioMode;
    }

    public getDiarizationMode(): DiarizationMode {
        return this.readAppSettingsSnapshot().diarizationMode;
    }

    public getVoiceEnrollmentProfile(): VoiceEnrollmentProfile | null {
        const profile = this.credentials.voiceEnrollmentProfile;
        if (!profile) return null;
        return {
            ...profile,
            embedding: [...profile.embedding],
        };
    }

    public getResumePath(): string | undefined {
        return this.credentials.resumePath;
    }

    public getJobDescriptionText(): string | undefined {
        return this.credentials.jobDescriptionText;
    }

    public getInterviewPrompt(): string | undefined {
        return this.getPromptSettings().whatToAnswer.fullOverride || this.credentials.interviewPrompt;
    }

    public getMeetingPrompt(): string | undefined {
        return this.getPromptSettings().answer.fullOverride || this.credentials.meetingPrompt;
    }

    public getGoogleServiceAccountPath(): string | undefined {
        return this.credentials.googleServiceAccountPath;
    }

    public getCustomProviders(): CustomProvider[] {
        return this.credentials.customProviders || [];
    }

    public getVerifiedAnswerModels(): Record<string, { verifiedAt: number; version: number }> {
        return { ...(this.credentials.verifiedAnswerModels || {}) };
    }

    public setVerifiedAnswerModel(cacheKey: string, record: { verifiedAt: number; version: number }): void {
        if (!cacheKey) return;
        this.credentials.verifiedAnswerModels = {
            ...(this.credentials.verifiedAnswerModels || {}),
            [cacheKey]: { verifiedAt: record.verifiedAt, version: record.version },
        };
        this.saveCredentials();
    }

    public clearVerifiedAnswerModel(cacheKey?: string): void {
        if (cacheKey) {
            if (!this.credentials.verifiedAnswerModels || !(cacheKey in this.credentials.verifiedAnswerModels)) {
                return;
            }
            const next = { ...this.credentials.verifiedAnswerModels };
            delete next[cacheKey];
            this.credentials.verifiedAnswerModels = next;
        } else {
            delete this.credentials.verifiedAnswerModels;
        }
        this.saveCredentials();
    }

    public getSttProvider(): SttProvider {
        if (this.credentials.sttProvider) {
            return this.credentials.sttProvider;
        }
        const envProvider = process.env.STT_PROVIDER;
        if (envProvider && ['groq', 'openai', 'deepgram', 'elevenlabs', 'azure', 'ibmwatson', 'local-native'].includes(envProvider)) {
            return envProvider as SttProvider;
        }
        return 'deepgram';
    }

    public getDeepgramApiKey(): string | undefined {
        return this.credentials.deepgramApiKey || process.env.DEEPGRAM_API_KEY;
    }

    public getGroqSttApiKey(): string | undefined {
        return this.credentials.groqSttApiKey;
    }

    public getGroqSttModel(): string {
        return this.credentials.groqSttModel || 'whisper-large-v3-turbo';
    }

    public getOpenAiSttApiKey(): string | undefined {
        return this.credentials.openAiSttApiKey;
    }

    public getElevenLabsApiKey(): string | undefined {
        return this.credentials.elevenLabsApiKey;
    }

    public getAzureApiKey(): string | undefined {
        return this.credentials.azureApiKey;
    }

    public getAzureRegion(): string {
        return this.credentials.azureRegion || 'eastus';
    }

    public getIbmWatsonApiKey(): string | undefined {
        return this.credentials.ibmWatsonApiKey;
    }

    public getIbmWatsonRegion(): string {
        return this.credentials.ibmWatsonRegion || 'us-south';
    }

    public getIsMeetingMode(): boolean {
        return !!this.credentials.isMeetingMode;
    }

    public getAirGapMode(): boolean {
        return !!this.credentials.airGapMode;
    }

    public getLiveCrossMeetingMemoryEnabled(): boolean {
        return this.credentials.liveCrossMeetingMemoryEnabled !== false;
    }

    public getFullPrivacyPreviousSttProvider(): SttProvider | undefined {
        return this.credentials.fullPrivacyPreviousSttProvider;
    }

    public getFullPrivacyPreviousModel(): string | undefined {
        return this.credentials.fullPrivacyPreviousModel;
    }

    public getAllCredentials(): StoredCredentials {
        return { ...this.credentials };
    }

    public getPromptSettings(): PromptSettingsMap {
        return normalizePromptSettings(this.credentials.promptSettings);
    }

    public getTelemetryEnabled(): boolean {
        return this.credentials.telemetryEnabled ?? launchConfig.telemetryDefaultEnabled;
    }

    public getIsUndetectable(): boolean {
        return this.readAppSettingsSnapshot().undetectableMode;
    }

    public getDisguiseMode(): string | undefined {
        return this.credentials.disguiseMode;
    }

    // License getters
    public getMachineId(): string | undefined {
        return this.credentials.machineId;
    }

    public getLicenseStatus(): 'beta' | 'trial' | 'paid' | 'expired' {
        return this.credentials.licenseStatus || (launchConfig.monetizationEnabled ? 'trial' : 'beta');
    }

    public getBetaRegisteredAt(): string | undefined {
        return this.credentials.betaRegisteredAt;
    }

    public getLicenseVerificationRecord(): LicenseVerificationRecord | undefined {
        return this.credentials.licenseVerificationRecord;
    }

    // =========================================================================
    // Setters (auto-save)
    // =========================================================================

    public setGeminiApiKey(key: string): void {
        this.credentials.geminiApiKey = key;
        this.saveCredentials();
        log.info('Gemini API Key updated');
    }

    public setGroqApiKey(key: string): void {
        this.credentials.groqApiKey = key;
        this.saveCredentials();
        log.info('Groq API Key updated');
    }

    public setOpenaiApiKey(key: string): void {
        this.credentials.openaiApiKey = key;
        this.saveCredentials();
        log.info('OpenAI API Key updated');
    }

    public setClaudeApiKey(key: string): void {
        this.credentials.claudeApiKey = key;
        this.saveCredentials();
        log.info('Claude API Key updated');
    }

    public setNvidiaApiKey(key: string): void {
        this.credentials.nvidiaApiKey = key;
        this.saveCredentials();
        log.info('NVIDIA API Key updated');
    }

    public setDeepseekApiKey(key: string): void {
        this.credentials.deepseekApiKey = key;
        this.saveCredentials();
        log.info('DeepSeek API Key updated');
    }

    public setOllamaModel(model: string): void {
        this.credentials.ollamaModel = model;
        this.saveCredentials();
        log.info(`Ollama model set to: ${model}`);
    }

    public setModelPreference(modelId: string): void {
        this.credentials.modelPreference = modelId;
        this.saveCredentials();
        log.info(`Model preference set to: ${modelId}`);
    }

    public setOpenrouterApiKey(key: string): void {
        this.credentials.openrouterApiKey = key;
        this.saveCredentials();
        log.info('OpenRouter API Key updated');
    }

    public setRemoteDisplayPin(pin: string): void {
        this.credentials.remoteDisplayPin = pin;
        this.saveCredentials();
        log.info('Remote Display PIN updated');
    }

    public setRemoteDisplayPort(port: number): void {
        this.credentials.remoteDisplayPort = port;
        this.saveCredentials();
        log.info(`Remote Display Port updated to: ${port}`);
    }

    public setRemoteDisplayEnabled(enabled: boolean): void {
        this.credentials.remoteDisplayEnabled = enabled;
        this.saveCredentials();
        log.info(`Remote Display enabled set to: ${enabled}`);
    }

    public setMeetingAudioMode(mode: MeetingAudioMode): void {
        this.writeAppSettingsSnapshot({
            ...this.readAppSettingsSnapshot(),
            meetingAudioMode: mode,
        });
    }

    public setDiarizationMode(mode: DiarizationMode): void {
        this.writeAppSettingsSnapshot({
            ...this.readAppSettingsSnapshot(),
            diarizationMode: mode,
        });
    }

    public setVoiceEnrollmentProfile(profile: VoiceEnrollmentProfile | null): void {
        if (profile) {
            this.credentials.voiceEnrollmentProfile = {
                ...profile,
                embedding: [...profile.embedding],
            };
        } else {
            delete this.credentials.voiceEnrollmentProfile;
        }
        this.saveCredentials();
    }

    public setResumePath(filePath: string): void {
        this.credentials.resumePath = filePath;
        this.saveCredentials();
        log.info('Resume path updated');
    }

    public setJobDescriptionText(text: string): void {
        this.credentials.jobDescriptionText = text;
        this.saveCredentials();
        log.info('Job Description updated');
    }

    public setInterviewPrompt(prompt: string): void {
        this.updatePromptSetting('whatToAnswer', { fullOverride: prompt.trim() });
        log.info('Interview Prompt updated');
    }

    public setMeetingPrompt(prompt: string): void {
        this.updatePromptSetting('answer', { fullOverride: prompt.trim() });
        log.info('Meeting Prompt updated');
    }

    public setIsMeetingMode(isMeeting: boolean): void {
        this.credentials.isMeetingMode = isMeeting;
        this.saveCredentials();
        log.info(`Meeting Mode set to: ${isMeeting}`);
    }

    public setTelemetryEnabled(enabled: boolean): void {
        this.credentials.telemetryEnabled = enabled;
        this.saveCredentials();
        log.info(`Telemetry enabled set to: ${enabled}`);
    }

    public clearResume(): void {
        this.credentials.resumePath = undefined;
        this.saveCredentials();
        log.info('Resume cleared');
    }

    public clearJobDescription(): void {
        this.credentials.jobDescriptionText = undefined;
        this.saveCredentials();
        log.info('Job Description cleared');
    }

    public setGoogleServiceAccountPath(filePath: string): void {
        this.credentials.googleServiceAccountPath = filePath;
        this.saveCredentials();
        log.info('Google Service Account path updated');
    }

    public setSttProvider(provider: SttProvider): void {
        this.credentials.sttProvider = provider;
        this.saveCredentials();
        log.info(`STT Provider set to: ${provider}`);
    }

    public setDeepgramApiKey(key: string): void {
        this.credentials.deepgramApiKey = key;
        this.saveCredentials();
        log.info('Deepgram API Key updated');
    }

    public setGroqSttApiKey(key: string): void {
        this.credentials.groqSttApiKey = key;
        this.saveCredentials();
        log.info('Groq STT API Key updated');
    }

    public setOpenAiSttApiKey(key: string): void {
        this.credentials.openAiSttApiKey = key;
        this.saveCredentials();
        log.info('OpenAI STT API Key updated');
    }

    public setGroqSttModel(model: string): void {
        this.credentials.groqSttModel = model;
        this.saveCredentials();
        log.info(`Groq STT Model set to: ${model}`);
    }

    public setElevenLabsApiKey(key: string): void {
        this.credentials.elevenLabsApiKey = key;
        this.saveCredentials();
        log.info('ElevenLabs API Key updated');
    }

    public setAzureApiKey(key: string): void {
        this.credentials.azureApiKey = key;
        this.saveCredentials();
        log.info('Azure API Key updated');
    }

    public setAzureRegion(region: string): void {
        this.credentials.azureRegion = region;
        this.saveCredentials();
        log.info(`Azure Region set to: ${region}`);
    }

    public setIbmWatsonApiKey(key: string): void {
        this.credentials.ibmWatsonApiKey = key;
        this.saveCredentials();
        log.info('IBM Watson API Key updated');
    }

    public setIbmWatsonRegion(region: string): void {
        this.credentials.ibmWatsonRegion = region;
        this.saveCredentials();
        log.info(`IBM Watson Region set to: ${region}`);
    }

    public setAirGapMode(enabled: boolean): void {
        this.credentials.airGapMode = enabled;
        this.saveCredentials();
        log.info(`Full Privacy Mode set to: ${enabled} (STT: ${this.credentials.sttProvider})`);

        const { BrowserWindow } = require('electron') as { BrowserWindow: typeof import('electron').BrowserWindow };
        BrowserWindow.getAllWindows().forEach((win) => {
            win.webContents.send('air-gap-changed', enabled);
        });
    }

    public setFullPrivacyPreviousSttProvider(provider: SttProvider): void {
        this.credentials.fullPrivacyPreviousSttProvider = provider;
        this.saveCredentials();
    }

    public setFullPrivacyPreviousModel(modelId: string): void {
        this.credentials.fullPrivacyPreviousModel = modelId;
        this.saveCredentials();
    }

    public clearFullPrivacyBackups(): void {
        this.credentials.fullPrivacyPreviousSttProvider = undefined;
        this.credentials.fullPrivacyPreviousModel = undefined;
        this.saveCredentials();
    }

    public setIsUndetectable(enabled: boolean): void {
        const current = this.readAppSettingsSnapshot();
        if (current.undetectableMode === enabled) {
            return;
        }
        this.writeAppSettingsSnapshot({
            ...current,
            undetectableMode: enabled,
        });
        log.info(`Undetectable mode set to: ${enabled}`);
    }

    public readAppSettingsSnapshot(): AppSettings {
        const settings = normalizeAppSettings(this.credentials.appSettings || {
            meetingAudioMode: this.credentials.meetingAudioMode,
            diarizationMode: this.credentials.diarizationMode,
            undetectableMode: this.credentials.isUndetectable,
        });

        const needsMigration = !this.credentials.appSettings
            || this.credentials.meetingAudioMode !== undefined
            || this.credentials.diarizationMode !== undefined
            || this.credentials.isUndetectable !== undefined;
        if (needsMigration) {
            this.credentials.appSettings = settings;
            delete this.credentials.meetingAudioMode;
            delete this.credentials.diarizationMode;
            delete this.credentials.isUndetectable;
            this.saveCredentials();
        }

        return { ...settings };
    }

    public writeAppSettingsSnapshot(settings: AppSettings, rendererSettingsMigrated?: boolean): void {
        this.credentials.appSettings = normalizeAppSettings(settings);
        if (rendererSettingsMigrated) {
            this.credentials.rendererSettingsMigrated = true;
        }
        delete this.credentials.meetingAudioMode;
        delete this.credentials.diarizationMode;
        delete this.credentials.isUndetectable;
        this.saveCredentials();
    }

    public hasMigratedRendererSettings(): boolean {
        return this.credentials.rendererSettingsMigrated === true;
    }

    public setDisguiseMode(mode: string): void {
        this.credentials.disguiseMode = mode;
        this.saveCredentials();
        log.info(`Disguise mode set to: ${mode}`);
    }

    // License setters
    public setMachineId(id: string): void {
        this.credentials.machineId = id;
        this.saveCredentials();
    }

    public setLicenseStatus(status: 'beta' | 'trial' | 'paid' | 'expired'): void {
        this.credentials.licenseStatus = status;
        this.saveCredentials();
        log.info(`License status set to: ${status}`);
    }

    public setBetaRegisteredAt(date: string): void {
        this.credentials.betaRegisteredAt = date;
        this.saveCredentials();
    }

    public getLocalSttChunkIntervalMs(): number | undefined {
        return this.credentials.localSttChunkIntervalMs;
    }

    public setLocalSttChunkIntervalMs(intervalMs: number): void {
        this.credentials.localSttChunkIntervalMs = intervalMs;
        this.saveCredentials();
    }

    public getAuthVerifiedEmail(): string | undefined {
        return this.credentials.authVerifiedEmail;
    }

    public setAuthVerifiedEmail(email: string): void {
        this.credentials.authVerifiedEmail = email || undefined;
        this.saveCredentials();
    }

    public getAuthUserId(): string | undefined {
        return this.credentials.authUserId;
    }

    public setAuthUserId(userId: string): void {
        this.credentials.authUserId = userId || undefined;
        this.saveCredentials();
    }

    public getAuthFullName(): string | undefined {
        return this.credentials.authFullName;
    }

    public setAuthFullName(fullName: string): void {
        this.credentials.authFullName = fullName || undefined;
        this.saveCredentials();
    }

    public getAuthVerifiedAt(): string | undefined {
        return this.credentials.authVerifiedAt;
    }

    public setAuthVerifiedAt(isoDate: string): void {
        this.credentials.authVerifiedAt = isoDate || undefined;
        this.saveCredentials();
    }

    public getAuthSession(): { accessToken: string; refreshToken: string; expiresAt: number | null } | null {
        if (!this.credentials.authAccessToken || !this.credentials.authRefreshToken) {
            return null;
        }
        return {
            accessToken: this.credentials.authAccessToken,
            refreshToken: this.credentials.authRefreshToken,
            expiresAt: this.credentials.authExpiresAt ?? null,
        };
    }

    public setAuthSession(session: { accessToken: string; refreshToken: string; expiresAt: number | null }): void {
        this.credentials.authAccessToken = session.accessToken;
        this.credentials.authRefreshToken = session.refreshToken;
        this.credentials.authExpiresAt = session.expiresAt;
        this.saveCredentials();
    }

    public clearAuthSession(): void {
        delete this.credentials.authUserId;
        delete this.credentials.authVerifiedEmail;
        delete this.credentials.authFullName;
        delete this.credentials.authAccessToken;
        delete this.credentials.authRefreshToken;
        delete this.credentials.authExpiresAt;
        delete this.credentials.authVerifiedAt;
        delete this.credentials.cachedAccessState;
        this.saveCredentials();
    }

    public getCachedAccessState(): AppAccessState | undefined {
        return this.credentials.cachedAccessState;
    }

    public setCachedAccessState(state: AppAccessState | undefined): void {
        this.credentials.cachedAccessState = state;
        this.saveCredentials();
    }

    public setLicenseVerificationRecord(record: LicenseVerificationRecord): void {
        this.credentials.licenseVerificationRecord = record;
        this.saveCredentials();
    }

    public setPromptSettings(promptSettings: Partial<PromptSettingsMap>): void {
        this.credentials.promptSettings = normalizePromptSettings(promptSettings);
        this.saveCredentials();
    }

    public updatePromptSetting(mode: PromptMode, patch: Partial<PromptSettings>): void {
        const current = this.credentials.promptSettings?.[mode] || { enabled: true, defaultPromptId: '' };
        const updated = { ...current, ...patch };
        
        if (!this.credentials.promptSettings) {
            this.credentials.promptSettings = {};
        }
        
        this.credentials.promptSettings[mode] = updated;
        this.saveCredentials();
    }

    public updateGlobalInstructions(sessionMode: 'interview' | 'meeting', instructions: string): void {
        if (sessionMode === 'interview') {
            this.credentials.globalInterviewInstructions = instructions;
        } else {
            this.credentials.globalMeetingInstructions = instructions;
        }
        this.saveCredentials();
    }

    public setLiveCrossMeetingMemoryEnabled(enabled: boolean): void {
        this.credentials.liveCrossMeetingMemoryEnabled = Boolean(enabled);
        this.saveCredentials();
        log.info(`Live cross-meeting memory set to: ${Boolean(enabled)}`);
    }

    public saveCustomProvider(provider: CustomProvider): void {
        if (!this.credentials.customProviders) {
            this.credentials.customProviders = [];
        }
        // Check if exists, update if so
        const index = this.credentials.customProviders.findIndex(p => p.id === provider.id);
        if (index !== -1) {
            this.credentials.customProviders[index] = provider;
        } else {
            this.credentials.customProviders.push(provider);
        }
        this.saveCredentials();
        log.info(`Custom Provider '${provider.name}' saved`);
    }

    public deleteCustomProvider(id: string): void {
        if (!this.credentials.customProviders) return;
        this.credentials.customProviders = this.credentials.customProviders.filter(p => p.id !== id);
        this.saveCredentials();
        log.info(`Custom Provider '${id}' deleted`);
    }

    public clearAll(): void {
        this.credentials = {};
        const credentialsPath = getCredentialsPath();
        if (fs.existsSync(credentialsPath)) {
            fs.unlinkSync(credentialsPath);
        }
        if (fs.existsSync(credentialsPath + '.json')) {
            fs.unlinkSync(credentialsPath + '.json');
        }
        log.info('All credentials cleared');
    }

    private saveCredentials(): void {
        const credentialsPath = getCredentialsPath();
        if (!safeStorage.isEncryptionAvailable()) {
            throw new Error('Secure credential storage is unavailable on this machine.');
        }

        const data = JSON.stringify(this.credentials);
        const encrypted = safeStorage.encryptString(data);
        fs.mkdirSync(path.dirname(credentialsPath), { recursive: true });
        fs.writeFileSync(credentialsPath, encrypted);

        const legacyPlaintextPath = credentialsPath + '.json';
        if (fs.existsSync(legacyPlaintextPath)) {
            fs.rmSync(legacyPlaintextPath, { force: true });
        }
    }

    private loadCredentials(): void {
        try {
            const credentialsPath = getCredentialsPath();
            // Try encrypted file first
            if (fs.existsSync(credentialsPath)) {
                if (!safeStorage.isEncryptionAvailable()) {
                    log.warn('Encryption not available for load');
                    return;
                }

                const encrypted = fs.readFileSync(credentialsPath);
                const decrypted = safeStorage.decryptString(encrypted);
                this.credentials = JSON.parse(decrypted);
                this.migrateCredentials();
                log.info(`Model preference loaded: ${this.credentials.modelPreference || 'none'}`);
                log.info(`Ollama model loaded: ${this.credentials.ollamaModel || 'none'}`);
                log.info('Loaded encrypted credentials');
                return;
            }

            // Fallback: try plaintext file
            const plaintextPath = credentialsPath + '.json';
            if (fs.existsSync(plaintextPath)) {
                if (!safeStorage.isEncryptionAvailable()) {
                    log.warn('Legacy plaintext credentials detected, but secure storage is unavailable. Ignoring insecure credential file.');
                    this.credentials = {};
                    return;
                }

                const data = fs.readFileSync(plaintextPath, 'utf-8');
                this.credentials = JSON.parse(data);
                this.migrateCredentials();
                this.saveCredentials();
                fs.rmSync(plaintextPath, { force: true });
                log.info('Migrated plaintext credentials into encrypted storage');
                return;
            }

            this.migrateCredentials();
            log.info('No stored credentials found');
        } catch (error) {
            log.error('Failed to load credentials', error);
            this.credentials = {};
        }
    }

    private migrateCredentials(): void {
        const promptSettings = normalizePromptSettings(this.credentials.promptSettings);
        const legacyInterviewPrompt = this.credentials.interviewPrompt?.trim();
        const legacyMeetingPrompt = this.credentials.meetingPrompt?.trim();

        if (legacyInterviewPrompt && !promptSettings.whatToAnswer.fullOverride) {
            promptSettings.whatToAnswer.fullOverride = legacyInterviewPrompt;
        }

        if (legacyMeetingPrompt && !promptSettings.answer.fullOverride) {
            promptSettings.answer.fullOverride = legacyMeetingPrompt;
        }

        // Clean up legacy Chintu branding in saved overrides
        let migratedAny = false;
        for (const mode of Object.keys(promptSettings) as PromptMode[]) {
            const settings = promptSettings[mode];
            if (settings && settings.fullOverride) {
                let updatedOverride = settings.fullOverride;
                if (updatedOverride.includes('Chintu AI Team')) {
                    updatedOverride = updatedOverride.replaceAll('Chintu AI Team', 'LaZy Labs');
                    migratedAny = true;
                }
                if (updatedOverride.includes('Chintu AI')) {
                    updatedOverride = updatedOverride.replaceAll('Chintu AI', 'LaZy Labs');
                    migratedAny = true;
                }
                if (updatedOverride.includes('Chintu')) {
                    updatedOverride = updatedOverride.replaceAll('Chintu', 'LaZy');
                    migratedAny = true;
                }
                settings.fullOverride = updatedOverride;
            }
        }

        this.credentials.promptSettings = promptSettings;
        this.credentials.telemetryEnabled = this.credentials.telemetryEnabled ?? launchConfig.telemetryDefaultEnabled;
        this.credentials.licenseStatus = this.credentials.licenseStatus || (launchConfig.monetizationEnabled ? 'trial' : 'beta');

        delete this.credentials.interviewPrompt;
        delete this.credentials.meetingPrompt;

        if (migratedAny) {
            try {
                this.saveCredentials();
                log.info('Successfully migrated legacy Chintu branding in prompt overrides to LaZy Labs and saved');
            } catch (err) {
                log.error('Failed to auto-save migrated credentials:', err);
            }
        }

        // V2 Migration: Clear stale fullOverride prompts so updated defaults take effect
        const currentPromptVersion = 2;
        if (!this.credentials.promptVersion || this.credentials.promptVersion < currentPromptVersion) {
            const interviewModes: PromptMode[] = ['whatToAnswer', 'answer', 'followUpRefinement', 'followUpQuestions'];
            let clearedAny = false;
            for (const mode of interviewModes) {
                if (promptSettings[mode]?.fullOverride?.trim()) {
                    log.info(`Clearing stale fullOverride for "${mode}" to use updated default prompt`);
                    promptSettings[mode].fullOverride = '';
                    clearedAny = true;
                }
            }
            this.credentials.promptVersion = currentPromptVersion;
            this.credentials.promptSettings = promptSettings;
            if (clearedAny) {
                try {
                    this.saveCredentials();
                    log.info('V2 migration: cleared stale prompt overrides and saved');
                } catch (err) {
                    log.error('Failed to save V2 migration:', err);
                }
            }
        }
    }
}
