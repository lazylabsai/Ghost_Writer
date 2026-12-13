export interface SetupWizardGpuStatus {
    success: boolean;
    info?: {
        name?: string;
        vramGB?: number;
    };
    error?: string;
}

export interface SetupWizardOllamaStatus {
    success: boolean;
    running: boolean;
    models?: Array<{ name?: string }>;
    error?: string;
}

export interface SetupWizardLocalSttStatus {
    selectedModelId: string;
    selectedModel?: {
        id: string;
        name: string;
        isDownloaded: boolean;
        isDownloading: boolean;
        progress?: number;
    };
    models?: Array<{
        id: string;
        name: string;
        isDownloaded: boolean;
        isDownloading: boolean;
        isRecommended?: boolean;
    }>;
    isDownloading: boolean;
    downloadingModel: string | null;
}

export interface SetupWizardFullPrivacyStatus {
    enabled: boolean;
    activeSttProvider: string;
    localNativeReady: boolean;
    localNativeModelReady: boolean;
    localSttReady: boolean;
    localSttModelReady: boolean;
    localSttDownloading: boolean;
    ollamaReachable: boolean;
    localTextModelReady: boolean;
    localVisionModelReady: boolean;
    activeOllamaModel: string;
    errors: string[];
}

export interface SetupWizardSystemInfo {
    gpu: SetupWizardGpuStatus | null;
    ollama: SetupWizardOllamaStatus | null;
    localStt: SetupWizardLocalSttStatus | null;
    fullPrivacy: SetupWizardFullPrivacyStatus | null;
}

export type RecommendedLocalSttEngine = 'local-native';

export function getRecommendedLocalSttEngine(_vramGB?: number): RecommendedLocalSttEngine {
    return 'local-native';
}

export function getLocalSttEngineLabel(_engine: RecommendedLocalSttEngine): string {
    return 'Local Native STT';
}

export function isLocalSttOperational(
    engine: RecommendedLocalSttEngine,
    localStt: SetupWizardLocalSttStatus | null
): boolean {
    return engine === 'local-native' && Boolean(localStt?.selectedModel?.isDownloaded);
}

export function isCloudOllamaModelName(modelName?: string): boolean {
    const normalized = (modelName || '').trim().toLowerCase();
    return normalized.includes(':cloud') || /-cloud(?::[^:]*)?$/.test(normalized);
}

export function hasLocalOllamaModel(status: SetupWizardOllamaStatus | null): boolean {
    return Boolean(status?.models?.some(model => model.name && !isCloudOllamaModelName(model.name)));
}

export function hasCompletedDiagnosis(systemInfo: SetupWizardSystemInfo): boolean {
    return Boolean(
        systemInfo.gpu &&
        systemInfo.ollama &&
        systemInfo.localStt &&
        systemInfo.fullPrivacy
    );
}

function getEffectiveLocalSttReadiness(status: SetupWizardFullPrivacyStatus): {
    localSttReady: boolean;
    localSttModelReady: boolean;
} {
    if (typeof status.localSttReady === 'boolean' && typeof status.localSttModelReady === 'boolean') {
        return {
            localSttReady: status.localSttReady,
            localSttModelReady: status.localSttModelReady,
        };
    }

    return {
        localSttReady: Boolean(status.localNativeReady),
        localSttModelReady: Boolean(status.localNativeModelReady),
    };
}

export function isBlockedByFullPrivacy(systemInfo: SetupWizardSystemInfo): boolean {
    const status = systemInfo.fullPrivacy;
    if (!status?.enabled) {
        return false;
    }

    const { localSttReady, localSttModelReady } = getEffectiveLocalSttReadiness(status);

    return (
        !localSttReady ||
        !localSttModelReady ||
        !status.ollamaReachable ||
        !status.localTextModelReady
    );
}

export function isLocalSttDownloading(systemInfo: SetupWizardSystemInfo): boolean {
    return Boolean(
        systemInfo.fullPrivacy?.localSttDownloading ||
        systemInfo.localStt?.isDownloading
    );
}

export interface AiBrainCredentialsSnapshot {
    hasGeminiKey?: boolean;
    hasGroqKey?: boolean;
    hasOpenaiKey?: boolean;
    hasClaudeKey?: boolean;
    hasNvidiaKey?: boolean;
    hasDeepseekKey?: boolean;
    hasOpenrouterKey?: boolean;
}

export function hasConfiguredAiBrain(params: {
    credentials?: AiBrainCredentialsSnapshot | null;
    ollama?: SetupWizardOllamaStatus | null;
    activeProvider?: string | null;
}): boolean {
    const creds = params.credentials;
    if (
        creds?.hasGeminiKey ||
        creds?.hasGroqKey ||
        creds?.hasOpenaiKey ||
        creds?.hasClaudeKey ||
        creds?.hasNvidiaKey ||
        creds?.hasDeepseekKey ||
        creds?.hasOpenrouterKey
    ) {
        return true;
    }

    if (params.ollama?.running && hasLocalOllamaModel(params.ollama)) {
        return true;
    }

    return Boolean(params.activeProvider && params.activeProvider !== 'none');
}

export function getConfiguredAiBrainSummary(params: {
    credentials?: AiBrainCredentialsSnapshot | null;
    ollama?: SetupWizardOllamaStatus | null;
    activeProvider?: string | null;
    activeModel?: string | null;
}): string | null {
    if (params.activeProvider && params.activeProvider !== 'none' && params.activeModel) {
        return `${params.activeProvider} (${params.activeModel})`;
    }
    const creds = params.credentials;
    if (creds?.hasGeminiKey) return 'Gemini API connected';
    if (creds?.hasGroqKey) return 'Groq API connected';
    if (creds?.hasOpenaiKey) return 'OpenAI API connected';
    if (creds?.hasClaudeKey) return 'Claude API connected';
    if (creds?.hasOpenrouterKey) return 'OpenRouter connected';
    if (params.ollama?.running && hasLocalOllamaModel(params.ollama)) return 'Local Ollama ready';
    return null;
}

export function canProceedFromDiagnosis(systemInfo: SetupWizardSystemInfo): boolean {
    if (!hasCompletedDiagnosis(systemInfo)) {
        return false;
    }

    if (!systemInfo.fullPrivacy?.enabled) {
        return true;
    }

    if (isLocalSttDownloading(systemInfo)) {
        return false;
    }

    return !isBlockedByFullPrivacy(systemInfo);
}
