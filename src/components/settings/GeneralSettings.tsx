import React, { useState, useEffect } from 'react';
import { Globe, RotateCcw, Sparkles } from 'lucide-react';
import { clearOnboardingComplete } from '../../lib/onboardingSetup';

interface GeneralSettingsProps {
    embedded?: boolean;
    hideGoogleServiceAccount?: boolean;
}
interface FullPrivacyStatus {
    enabled: boolean;
    activeSttProvider?: string;
    localNativeReady?: boolean;
    localNativeModelReady?: boolean;
    localSttReady?: boolean;
    localSttModelReady?: boolean;
    localSttDownloading?: boolean;
    ollamaReachable: boolean;
    localTextModelReady: boolean;
    localVisionModelReady: boolean;
    activeOllamaModel: string;
    errors: string[];
}

interface NativeLocalSttStatusLike {
    selectedModel?: { isDownloaded?: boolean };
    isDownloading?: boolean;
}

const DEFAULT_FULL_PRIVACY_STATUS: FullPrivacyStatus = {
    enabled: false,
    activeSttProvider: 'local-native',
    localNativeReady: false,
    localNativeModelReady: false,
    localSttReady: false,
    localSttModelReady: false,
    localSttDownloading: false,
    ollamaReachable: false,
    localTextModelReady: false,
    localVisionModelReady: false,
    activeOllamaModel: '',
    errors: [],
};

const OLLAMA_VISION_MODEL_HINTS = [
    'llava',
    'minicpm-v',
    'moondream',
    'qwen2-vl',
    'qwen3-vl',
    'qwen3.5',
    'minimax',
    'kimi',
    'glm',
    'medllama',
    'gemini',
    'vl',
    'vision'
];

const isLikelyVisionModelName = (modelName: string): boolean => {
    const lower = modelName.toLowerCase();
    return OLLAMA_VISION_MODEL_HINTS.some((hint) => lower.includes(hint));
};

const buildFullPrivacyErrors = (
    status: Omit<FullPrivacyStatus, 'errors'>,
    _activeSttProvider: string
): string[] => {
    const errors: string[] = [];
    const localSttReady = status.localSttReady ?? Boolean(status.localNativeReady);
    const localSttModelReady = status.localSttModelReady ?? Boolean(status.localNativeModelReady);

    if (!localSttReady) errors.push('missing_local_stt_runtime');
    if (!localSttModelReady) errors.push('missing_local_stt_model');
    if (!status.ollamaReachable) errors.push('ollama_unreachable');
    if (status.ollamaReachable && !status.localTextModelReady) errors.push('missing_local_text_model');
    if (status.ollamaReachable && !status.localVisionModelReady) errors.push('missing_local_vision_model');

    return errors;
};

import type { RecognitionLanguageOption } from '../../../shared/ipcTypes';
import { createRendererLogger } from '../../lib/logger';
const log = createRendererLogger('GeneralSettings');

const getLocalSttLabel = (_activeSttProvider?: string): string =>
    'Local Native STT';

export const GeneralSettings: React.FC<GeneralSettingsProps> = ({
    embedded = false,
    hideGoogleServiceAccount = false,
}) => {
    // Recognition Language
    const [recognitionLanguage, setRecognitionLanguage] = useState('');
    const [availableLanguages, setAvailableLanguages] = useState<Record<string, RecognitionLanguageOption>>({});
    const [languageOptions, setLanguageOptions] = useState<Array<{ value: string; label: string }>>([]);

    // Google Service Account
    const [serviceAccountPath, setServiceAccountPath] = useState('');

    // Security
    const [airGapMode, setAirGapMode] = useState(false);
    const [telemetryEnabled, setTelemetryEnabled] = useState(false);
    const [fullPrivacyStatus, setFullPrivacyStatus] = useState<FullPrivacyStatus>(DEFAULT_FULL_PRIVACY_STATUS);
    const [isApplyingFullPrivacy, setIsApplyingFullPrivacy] = useState(false);

    const deriveFullPrivacyStatusFromLiveApis = async (enabled: boolean): Promise<FullPrivacyStatus> => {
        let nativeStatus: NativeLocalSttStatusLike | null = null;
        const activeSttProvider = 'local-native';
        let ollamaReachable = false;
        let availableOllamaModels: string[] = [];
        let activeOllamaModel = '';

        try {
            nativeStatus = await window.electronAPI?.getLocalSttModelStatus?.() as NativeLocalSttStatusLike | null;
        } catch (error) {
            log.error("Failed to load native local STT status for Full Privacy Mode:", error);
        }

        try {
            const ollamaStatus = await window.electronAPI?.checkOllamaStatus?.();
            ollamaReachable = !!ollamaStatus?.running;
        } catch (error) {
            log.error("Failed to load Ollama service status for Full Privacy Mode:", error);
        }

        try {
            availableOllamaModels = await window.electronAPI?.getAvailableOllamaModels?.() || [];
        } catch (error) {
            log.error("Failed to load Ollama model list for Full Privacy Mode:", error);
        }

        try {
            const currentConfig = await window.electronAPI?.getCurrentLlmConfig?.();
            if (currentConfig?.isOllama && currentConfig.model) {
                activeOllamaModel = currentConfig.model;
            }
        } catch (error) {
            log.error("Failed to load active Ollama model for Full Privacy Mode:", error);
        }

        const nativeModelReady = !!nativeStatus?.selectedModel?.isDownloaded;
        const nativeRuntimeReady = nativeModelReady;
        const localSttReady = nativeRuntimeReady;
        const localSttModelReady = nativeModelReady;
        const localSttDownloading = !!nativeStatus?.isDownloading;
        const localTextModelReady = availableOllamaModels.some((model) => !isLikelyVisionModelName(model));
        const localVisionModelReady = availableOllamaModels.some((model) => isLikelyVisionModelName(model));

        if (!activeOllamaModel) {
            activeOllamaModel =
                availableOllamaModels.find((model) => !isLikelyVisionModelName(model)) ||
                availableOllamaModels[0] ||
                '';
        }

        const partialStatus = {
            enabled,
            activeSttProvider,
            localNativeReady: nativeRuntimeReady,
            localNativeModelReady: nativeModelReady,
            localSttReady,
            localSttModelReady,
            localSttDownloading,
            ollamaReachable,
            localTextModelReady,
            localVisionModelReady,
            activeOllamaModel,
        };

        return {
            ...partialStatus,
            errors: buildFullPrivacyErrors(partialStatus, activeSttProvider),
        };
    };

    const loadFullPrivacyStatus = async (enabledOverride?: boolean) => {
        const enabled = enabledOverride ?? airGapMode;

        try {
            const backendStatus = await window.electronAPI?.getFullPrivacyStatus?.();
            const fallbackStatus = await deriveFullPrivacyStatusFromLiveApis(backendStatus?.enabled ?? enabled);

            if (backendStatus) {
                const mergedBase = {
                    enabled: backendStatus.enabled,
                    activeSttProvider: backendStatus.activeSttProvider || fallbackStatus.activeSttProvider,
                    localNativeReady: backendStatus.localNativeReady || fallbackStatus.localNativeReady,
                    localNativeModelReady: backendStatus.localNativeModelReady || fallbackStatus.localNativeModelReady,
                    localSttReady: backendStatus.localSttReady || fallbackStatus.localSttReady,
                    localSttModelReady: backendStatus.localSttModelReady || fallbackStatus.localSttModelReady,
                    localSttDownloading: backendStatus.localSttDownloading || fallbackStatus.localSttDownloading,
                    ollamaReachable: backendStatus.ollamaReachable || fallbackStatus.ollamaReachable,
                    localTextModelReady: backendStatus.localTextModelReady || fallbackStatus.localTextModelReady,
                    localVisionModelReady: backendStatus.localVisionModelReady || fallbackStatus.localVisionModelReady,
                    activeOllamaModel: backendStatus.activeOllamaModel || fallbackStatus.activeOllamaModel,
                };

                setFullPrivacyStatus({
                    ...mergedBase,
                    errors: buildFullPrivacyErrors(mergedBase, mergedBase.activeSttProvider || 'local-native'),
                });
                return;
            }

            setFullPrivacyStatus(fallbackStatus);
        } catch (error) {
            log.error("Failed to load Full Privacy Mode status:", error);
            setFullPrivacyStatus(await deriveFullPrivacyStatusFromLiveApis(enabled));
        }
    };

    useEffect(() => {
        const loadInitialData = async () => {
            // Load Credentials
            try {
                const creds = await window.electronAPI?.getStoredCredentials?.();
                if (creds && creds.googleServiceAccountPath) {
                    setServiceAccountPath(creds.googleServiceAccountPath);
                }
                if (creds && creds.telemetryEnabled !== undefined) {
                    setTelemetryEnabled(!!creds.telemetryEnabled);
                }
                if (creds && creds.airGapMode !== undefined) {
                    setAirGapMode(creds.airGapMode);
                    await loadFullPrivacyStatus(creds.airGapMode);
                } else {
                    await loadFullPrivacyStatus(false);
                }
            } catch (e) {
                log.error("Failed to load stored credentials:", e);
                await loadFullPrivacyStatus(false);
            }

            // Load Languages
            if (window.electronAPI?.getRecognitionLanguages) {
                const [langs, settings] = await Promise.all([
                    window.electronAPI.getRecognitionLanguages(),
                    window.electronAPI.getAppSettings(),
                ]);
                setAvailableLanguages(langs);

                const desiredOrder = [
                    { key: 'english-india', label: 'English (India)' },
                    { key: 'english-us', label: 'English (United States)' },
                    { key: 'english-uk', label: 'English (United Kingdom)' },
                    { key: 'english-au', label: 'English (Australia)' },
                    { key: 'english-ca', label: 'English (Canada)' },
                ];

                const options = [
                    { value: 'auto', label: 'Auto (Recommended)' }
                ];

                desiredOrder.forEach(({ key, label }) => {
                    if (langs[key]) {
                        options.push({ value: key, label: label });
                    }
                });

                setLanguageOptions(options);

                const stored = settings.recognitionLanguage;
                if (!stored || stored === 'auto') {
                    setRecognitionLanguage('auto');
                    applyAutoLanguage(langs);
                } else if (langs[stored]) {
                    setRecognitionLanguage(stored);
                } else {
                    setRecognitionLanguage('auto');
                    applyAutoLanguage(langs);
                }
            }
        };
        loadInitialData();

        let removeAirGapListener: (() => void) | undefined;
        if (window.electronAPI?.onAirGapChanged) {
            removeAirGapListener = window.electronAPI.onAirGapChanged((enabled) => {
                setAirGapMode(enabled);
                loadFullPrivacyStatus(enabled);
            });
        }

        return () => {
            if (removeAirGapListener) {
                removeAirGapListener();
            }
        };
    }, []);

    const applyAutoLanguage = (langs: Record<string, RecognitionLanguageOption>) => {
        const systemLocale = navigator.language;
        let match = 'english-us';
        for (const [key, config] of Object.entries(langs)) {
            if (config.primary === systemLocale || config.alternates.includes(systemLocale)) {
                match = key;
                break;
            }
        }
        if (systemLocale === 'en-IN') match = 'english-india';

        if (window.electronAPI?.setRecognitionLanguage) {
            window.electronAPI.setRecognitionLanguage(match);
        }
    };

    const handleLanguageChange = async (key: string) => {
        setRecognitionLanguage(key);
        await window.electronAPI.updateAppSettings({ recognitionLanguage: key });

        if (key === 'auto') {
            applyAutoLanguage(availableLanguages);
        } else {
            if (window.electronAPI?.setRecognitionLanguage) {
                window.electronAPI.setRecognitionLanguage(key);
            }
        }
    };

    const handleSelectServiceAccount = async () => {
        try {
            const result = await window.electronAPI.selectServiceAccount();
            if (result.success && result.path) {
                setServiceAccountPath(result.path);
            }
        } catch (error) {
            log.error("Failed to select service account:", error);
        }
    };

    const handleAirGapToggle = async () => {
        const newMode = !airGapMode;
        setIsApplyingFullPrivacy(true);
        setAirGapMode(newMode);
        try {
            if (window.electronAPI?.setAirGapMode) {
                const result = await window.electronAPI.setAirGapMode(newMode);
                if (!result?.success) {
                    setAirGapMode(!newMode);
                }
                await loadFullPrivacyStatus(newMode);
            }
        } catch (error) {
            log.error("Failed to toggle Full Privacy Mode:", error);
            setAirGapMode(!newMode);
        } finally {
            setIsApplyingFullPrivacy(false);
        }
    };

    const handleTelemetryToggle = async () => {
        const nextValue = !telemetryEnabled;
        try {
            const result = await window.electronAPI.setTelemetryEnabled(nextValue);
            if (!result.success) {
                throw new Error(result.error || 'Unable to update telemetry settings.');
            }
            setTelemetryEnabled(nextValue);
        } catch (error) {
            log.error('Failed to update telemetry settings:', error);
        }
    };

    const handleReplayOnboarding = () => {
        clearOnboardingComplete();
        window.dispatchEvent(new CustomEvent('ghost-writer:restart-onboarding'));
    };

    const handleReseedDemo = async () => {
        try {
            await window.electronAPI?.invoke?.('seed-demo', { force: true });
        } catch (error) {
            log.error('Failed to reseed demo meeting:', error);
        }
    };

    return (
        <div className={`space-y-8 ${embedded ? '' : 'animated fadeIn'}`}>
            <div>
                {!embedded && (
                    <>
                        <h3 className="text-lg font-bold text-text-primary mb-2">General Configuration</h3>
                        <p className="text-xs text-text-secondary mb-4">Core settings for Ghost Writer.</p>
                    </>
                )}

                <div className="space-y-4">
                    {!hideGoogleServiceAccount && (
                        <div className="bg-[var(--bg-card-alpha)] backdrop-blur-xl rounded-xl p-5 border border-border-subtle">
                            <label className="block text-xs font-medium text-text-secondary uppercase tracking-wide mb-2">Google Speech-to-Text Key (JSON)</label>
                            <div className="flex gap-3">
                                <div className="flex-1 bg-bg-input border border-border-subtle rounded-lg px-4 py-2.5 text-xs text-text-secondary truncate flex items-center">
                                    {serviceAccountPath || "No file selected"}
                                </div>
                                <button
                                    onClick={handleSelectServiceAccount}
                                    className="bg-bg-input hover:bg-bg-secondary border border-border-subtle text-text-primary px-5 py-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap"
                                >
                                    Select File
                                </button>
                            </div>
                            <p className="text-xs text-text-tertiary mt-2">Required for accurate speech recognition.</p>
                        </div>
                    )}

                    {/* Recognition Language */}
                    <div className="bg-[var(--bg-card-alpha)] backdrop-blur-xl rounded-xl p-5 border border-border-subtle">
                        <label className="block text-xs font-medium text-text-secondary uppercase tracking-wide mb-2">Recognition Language</label>
                        <div className="relative">
                            <select
                                value={recognitionLanguage}
                                onChange={(e) => handleLanguageChange(e.target.value)}
                                className="w-full appearance-none bg-bg-input border border-border-subtle rounded-lg px-4 py-2.5 text-xs text-text-primary focus:outline-none focus:border-accent-primary transition-colors cursor-pointer"
                            >
                                {languageOptions.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                        {opt.label}
                                    </option>
                                ))}
                            </select>
                            <Globe size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-text-secondary pointer-events-none" />
                        </div>
                        <p className="text-xs text-text-tertiary mt-2">Select your preferred accent for better recognition accuracy.</p>
                    </div>

                    {/* Air-Gap Mode */}
                    <div className="bg-[var(--bg-card-alpha)] backdrop-blur-xl rounded-xl p-5 border border-border-subtle relative overflow-hidden transition-all">
                        <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-emerald-500 to-teal-500 opacity-60"></div>
                        <div className="flex items-center justify-between mb-3">
                            <div>
                                <label className="block text-xs font-bold text-emerald-400 uppercase tracking-wide">Full Privacy Mode</label>
                                <p className="mt-1 text-[11px] text-text-tertiary">
                                    Forces Local Native STT plus Ollama. Cloud STT and cloud LLM providers remain blocked until the local dependencies are ready.
                                </p>
                            </div>
                            <button
                                onClick={handleAirGapToggle}
                                disabled={isApplyingFullPrivacy}
                                className={`relative inline-flex h-5 w-9 shrink-0 items-center justify-center rounded-full focus:outline-none transition-colors duration-200 ease-in-out ${airGapMode ? 'bg-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.2)]' : 'bg-bg-input'} ${isApplyingFullPrivacy ? 'cursor-wait opacity-60' : 'cursor-pointer'}`}
                                role="switch"
                                aria-checked={airGapMode}
                            >
                                <span className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${airGapMode ? 'translate-x-2' : '-translate-x-2'}`} />
                            </button>
                        </div>
                        <div className="rounded-lg border border-border-subtle bg-bg-input/60 p-3">
                            <div className="grid gap-2 text-xs text-text-secondary">
                                <div className="flex items-center justify-between">
                                    <span>{getLocalSttLabel(fullPrivacyStatus.activeSttProvider)} runtime</span>
                                    <span className={(fullPrivacyStatus.localSttReady ?? fullPrivacyStatus.localNativeReady) ? 'text-emerald-400' : 'text-red-400'}>
                                        {(fullPrivacyStatus.localSttReady ?? fullPrivacyStatus.localNativeReady) ? 'Ready' : 'Missing'}
                                    </span>
                                </div>
                                <div className="flex items-center justify-between">
                                    <span>{getLocalSttLabel(fullPrivacyStatus.activeSttProvider)} model</span>
                                    <span className={(fullPrivacyStatus.localSttModelReady ?? fullPrivacyStatus.localNativeModelReady) ? 'text-emerald-400' : 'text-red-400'}>
                                        {(fullPrivacyStatus.localSttModelReady ?? fullPrivacyStatus.localNativeModelReady) ? 'Ready' : 'Missing'}
                                    </span>
                                </div>
                                <div className="flex items-center justify-between">
                                    <span>Ollama service</span>
                                    <span className={fullPrivacyStatus.ollamaReachable ? 'text-emerald-400' : 'text-red-400'}>
                                        {fullPrivacyStatus.ollamaReachable ? 'Ready' : 'Offline'}
                                    </span>
                                </div>
                                <div className="flex items-center justify-between">
                                    <span>Local text model</span>
                                    <span className={fullPrivacyStatus.localTextModelReady ? 'text-emerald-400' : 'text-red-400'}>
                                        {fullPrivacyStatus.localTextModelReady ? 'Ready' : 'Missing'}
                                    </span>
                                </div>
                                <div className="flex items-center justify-between">
                                    <span>Local vision model</span>
                                    <span className={fullPrivacyStatus.localVisionModelReady ? 'text-emerald-400' : 'text-red-400'}>
                                        {fullPrivacyStatus.localVisionModelReady ? 'Ready' : 'Missing'}
                                    </span>
                                </div>
                            </div>
                            <p className="mt-3 text-[11px] text-text-tertiary">
                                Active local model: <span className="text-text-primary">{fullPrivacyStatus.activeOllamaModel || 'None detected'}</span>
                            </p>
                            {airGapMode && fullPrivacyStatus.errors.length > 0 && (
                                <div className="mt-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-[11px] text-emerald-200">
                                    <div className="font-semibold text-emerald-300">Full Privacy Mode is enabled but pending dependencies.</div>
                                    <ul className="mt-2 list-disc pl-4 space-y-1">
                                        {fullPrivacyStatus.errors.includes('missing_local_stt_runtime') && <li>Install or repair the Local Native STT runtime.</li>}
                                        {fullPrivacyStatus.errors.includes('missing_local_stt_model') && <li>Download a Local Native STT model.</li>}
                                        {fullPrivacyStatus.errors.includes('ollama_unreachable') && <li>Start Ollama locally before asking Ghost Writer to answer.</li>}
                                        {fullPrivacyStatus.errors.includes('missing_local_text_model') && <li>Install a local text model such as `ollama pull llama3.2`.</li>}
                                        {fullPrivacyStatus.errors.includes('missing_local_vision_model') && <li>Install a local vision model such as `ollama pull llava:7b` or `ollama pull qwen2.5-vl:7b` for screenshot analysis.</li>}
                                    </ul>
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="bg-[var(--bg-card-alpha)] backdrop-blur-xl rounded-xl p-5 border border-border-subtle">
                        <div className="flex items-center justify-between mb-3">
                            <div>
                                <label className="block text-xs font-bold text-text-primary uppercase tracking-wide">Telemetry</label>
                                <p className="mt-1 text-[11px] text-text-tertiary">
                                    Optional usage analytics for app health, install quality, and model latency. Disabled by default for v1.0.0.
                                </p>
                            </div>
                            <button
                                onClick={handleTelemetryToggle}
                                className={`relative inline-flex h-5 w-9 shrink-0 items-center justify-center rounded-full transition-colors duration-200 ease-in-out ${telemetryEnabled ? 'bg-accent-primary' : 'bg-bg-input'} cursor-pointer`}
                                role="switch"
                                aria-checked={telemetryEnabled}
                            >
                                <span className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${telemetryEnabled ? 'translate-x-2' : '-translate-x-2'}`} />
                            </button>
                        </div>
                        <div className="rounded-lg border border-border-subtle bg-bg-input/60 p-3 text-[11px] text-text-secondary">
                            When enabled, Ghost Writer records anonymous install activity, heartbeat usage, AI interaction metadata, and checkout events. It does not turn on cloud providers or upload your transcripts by itself.
                        </div>
                    </div>

                    <div className="bg-[var(--bg-card-alpha)] backdrop-blur-xl rounded-xl p-5 border border-border-subtle">
                        <label className="block text-xs font-medium text-text-secondary uppercase tracking-wide mb-3">Guided Setup & Demo</label>
                        <div className="flex flex-wrap gap-3">
                            <button
                                onClick={handleReplayOnboarding}
                                className="inline-flex items-center gap-2 rounded-lg border border-border-subtle bg-bg-input px-4 py-2.5 text-xs font-medium text-text-primary transition-colors hover:bg-bg-secondary"
                            >
                                <Sparkles size={14} />
                                Replay Onboarding
                            </button>
                            <button
                                onClick={handleReseedDemo}
                                className="inline-flex items-center gap-2 rounded-lg border border-border-subtle bg-bg-input px-4 py-2.5 text-xs font-medium text-text-primary transition-colors hover:bg-bg-secondary"
                            >
                                <RotateCcw size={14} />
                                Restore Demo Meeting
                            </button>
                        </div>
                        <p className="mt-2 text-xs text-text-tertiary">Use these if the setup guide or sample Ghost Writer meeting is missing in a packaged build.</p>
                    </div>
                </div>
            </div>
        </div>
    );
};
