import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
    Check,
    Sparkles,
    Activity,
    ShieldCheck,
    Brain,
    User,
    ChevronRight,
    Cpu,
    Fingerprint,
    Network,
    LogOut,
    KeyRound,
    Mic,
    MicOff,
    ExternalLink,
    Volume2,
    AlertCircle
} from 'lucide-react';
import type { AuthState } from '../../shared/ipcTypes';
import AuthForm from './AuthForm';
import {
    type AiBrainCredentialsSnapshot,
    SetupWizardFullPrivacyStatus,
    SetupWizardGpuStatus,
    SetupWizardLocalSttStatus,
    SetupWizardOllamaStatus,
    SetupWizardSystemInfo,
    canProceedFromDiagnosis,
    getConfiguredAiBrainSummary,
    getLocalSttEngineLabel,
    getRecommendedLocalSttEngine,
    hasConfiguredAiBrain,
    hasLocalOllamaModel,
    isLocalSttDownloading,
    isLocalSttOperational,
} from './setupWizardState';
import { markOnboardingComplete } from '../lib/onboardingSetup';
import { createRendererLogger } from '../lib/logger';
const log = createRendererLogger('SetupWizard');

interface SetupWizardProps {
    onComplete: () => void;
    initialAuthState?: AuthState | null;
    onAuthChanged?: (authState: AuthState) => void;
}

interface UserProfileFormState {
    fullName: string;
    preferredName: string;
    email: string;
    currentRole: string;
    company: string;
    targetRole: string;
}

const SetupWizard: React.FC<SetupWizardProps> = ({
    onComplete,
    initialAuthState = null,
    onAuthChanged,
}) => {
    const [currentStep, setCurrentStep] = useState(0);
    const [telemetryEnabled, setTelemetryEnabled] = useState(false);
    const [authState, setAuthState] = useState<AuthState | null>(initialAuthState);
    const [profile, setProfile] = useState<UserProfileFormState>({
        fullName: initialAuthState?.fullName || '',
        preferredName: '',
        email: initialAuthState?.email || '',
        currentRole: '',
        company: '',
        targetRole: ''
    });
    const [profileError, setProfileError] = useState('');
    const [cloudSyncWarning, setCloudSyncWarning] = useState('');
    const [savingProfile, setSavingProfile] = useState(false);
    const [installingLocalStt, setInstallingLocalStt] = useState(false);
    const [installError, setInstallError] = useState('');
    const [storedCreds, setStoredCreds] = useState<AiBrainCredentialsSnapshot | null>(null);
    const [activeLlmConfig, setActiveLlmConfig] = useState<{ provider: string; model: string; isOllama: boolean } | null>(null);
    const [aiProviderTab, setAiProviderTab] = useState<'gemini' | 'groq' | 'openai' | 'claude' | 'ollama'>('gemini');
    const [apiKeyInput, setApiKeyInput] = useState('');
    const [testingAiKey, setTestingAiKey] = useState(false);
    const [aiTestStatus, setAiTestStatus] = useState<{ type: 'success' | 'error' | null; message: string }>({
        type: null,
        message: '',
    });
    const [isMicTesting, setIsMicTesting] = useState(false);
    const [micLevel, setMicLevel] = useState(0);
    const [micPeakDetected, setMicPeakDetected] = useState(false);
    const [micDeviceLabel, setMicDeviceLabel] = useState('');
    const [micError, setMicError] = useState('');
    const micCleanupRef = React.useRef<(() => void) | null>(null);
    const [systemInfo, setSystemInfo] = useState<SetupWizardSystemInfo>({
        gpu: null,
        ollama: null,
        localStt: null,
        fullPrivacy: null
    });

    const steps = [
        { id: 'welcome', title: 'Welcome', description: 'Private, local-first assistant.' },
        { id: 'account', title: 'Account', description: 'Sign in or create an account.' },
        { id: 'ai_brain', title: 'AI Brain', description: 'Connect Gemini, Groq, or Ollama.' },
        { id: 'calibration', title: 'Speech & Audio', description: 'Offline STT and mic check.' },
        { id: 'activation', title: 'Ready', description: 'Ready to start.' }
    ];

    const fallbackGpuStatus: SetupWizardGpuStatus = { success: false, error: 'Hardware analysis unavailable' };
    const fallbackOllamaStatus: SetupWizardOllamaStatus = { success: false, running: false, models: [], error: 'Ollama check unavailable' };
    const fallbackLocalSttStatus: SetupWizardLocalSttStatus = {
        selectedModelId: 'parakeet-tdt-0.6b-v3',
        selectedModel: undefined,
        models: [],
        isDownloading: false,
        downloadingModel: null,
    };
    const fallbackFullPrivacyStatus: SetupWizardFullPrivacyStatus = {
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
        activeOllamaModel: '', errors: []
    };

    const recommendedLocalStt = getRecommendedLocalSttEngine(
        systemInfo.gpu?.info?.vramGB
    );
    const recommendedLocalSttReady = isLocalSttOperational(
        recommendedLocalStt,
        systemInfo.localStt
    );
    const localSttDownloading = isLocalSttDownloading(systemInfo);

    const withTimeout = <T,>(promise: Promise<T>, fallback: T, timeoutMs = 7000): Promise<T> => {
        return Promise.race([
            promise,
            new Promise<T>(resolve => setTimeout(() => resolve(fallback), timeoutMs))
        ]);
    };

    const aiBrainConfigured = hasConfiguredAiBrain({
        credentials: storedCreds,
        ollama: systemInfo.ollama,
        activeProvider: activeLlmConfig?.provider,
    });
    const aiBrainSummary = getConfiguredAiBrainSummary({
        credentials: storedCreds,
        ollama: systemInfo.ollama,
        activeProvider: activeLlmConfig?.provider,
        activeModel: activeLlmConfig?.model,
    });

    const refreshAiConfiguration = async () => {
        try {
            const [credsResult, llmResult, ollamaResult] = await Promise.allSettled([
                window.electronAPI.getStoredCredentials(),
                window.electronAPI.getCurrentLlmConfig(),
                withTimeout(window.electronAPI.checkOllamaStatus(), fallbackOllamaStatus, 4000),
            ]);

            if (credsResult.status === 'fulfilled') {
                setStoredCreds(credsResult.value);
            }
            if (llmResult.status === 'fulfilled') {
                setActiveLlmConfig(llmResult.value);
            }
            if (ollamaResult.status === 'fulfilled') {
                setSystemInfo((prev) => ({ ...prev, ollama: ollamaResult.value }));
            }
        } catch (err) {
            log.warn('Failed to refresh AI configuration in onboarding:', err);
        }
    };

    const stopMicrophoneTest = React.useCallback(() => {
        if (micCleanupRef.current) {
            micCleanupRef.current();
            micCleanupRef.current = null;
        }
        setIsMicTesting(false);
        setMicLevel(0);
    }, []);

    const startMicrophoneTest = async () => {
        stopMicrophoneTest();
        setMicError('');
        setMicPeakDetected(false);

        if (!navigator.mediaDevices?.getUserMedia) {
            setMicError('Microphone capture API is unavailable in this window.');
            return;
        }

        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
            const audioContext = new AudioCtx();
            const analyser = audioContext.createAnalyser();
            analyser.fftSize = 256;
            const source = audioContext.createMediaStreamSource(stream);
            source.connect(analyser);

            const track = stream.getAudioTracks()[0];
            if (track?.label) {
                setMicDeviceLabel(track.label);
            }

            const dataArray = new Uint8Array(analyser.frequencyBinCount);
            let rafId = 0;
            let closed = false;

            const cleanup = () => {
                if (closed) return;
                closed = true;
                cancelAnimationFrame(rafId);
                clearTimeout(autoStopTimer);
                source.disconnect();
                stream.getTracks().forEach((t) => t.stop());
                audioContext.close().catch(() => undefined);
            };

            const autoStopTimer = setTimeout(() => {
                stopMicrophoneTest();
            }, 8000);

            micCleanupRef.current = cleanup;
            setIsMicTesting(true);

            const sample = () => {
                if (closed) return;
                analyser.getByteTimeDomainData(dataArray);
                let maxAmplitude = 0;
                for (let i = 0; i < dataArray.length; i++) {
                    const normalized = Math.abs(dataArray[i] - 128) / 128;
                    if (normalized > maxAmplitude) maxAmplitude = normalized;
                }
                const pct = Math.min(100, Math.round(maxAmplitude * 260));
                setMicLevel(pct);
                if (pct >= 12) {
                    setMicPeakDetected(true);
                }
                rafId = requestAnimationFrame(sample);
            };
            rafId = requestAnimationFrame(sample);
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Microphone permission denied or unavailable.';
            setMicError(message);
            stopMicrophoneTest();
        }
    };

    const handleTestAndSaveApiKey = async () => {
        const trimmed = apiKeyInput.trim();
        if (!trimmed || aiProviderTab === 'ollama') {
            setAiTestStatus({ type: 'error', message: 'Paste an API key first.' });
            return;
        }

        setTestingAiKey(true);
        setAiTestStatus({ type: null, message: '' });

        try {
            const testResult = await window.electronAPI.testLlmConnection(aiProviderTab, trimmed);
            if (!testResult?.success) {
                setAiTestStatus({
                    type: 'error',
                    message: testResult?.error || 'Key verification failed. Check the key and try again.',
                });
                return;
            }

            if (aiProviderTab === 'gemini') {
                await window.electronAPI.setGeminiApiKey(trimmed);
                await window.electronAPI.switchToGemini(trimmed);
            } else if (aiProviderTab === 'groq') {
                await window.electronAPI.setGroqApiKey(trimmed);
            } else if (aiProviderTab === 'openai') {
                await window.electronAPI.setOpenaiApiKey(trimmed);
            } else if (aiProviderTab === 'claude') {
                await window.electronAPI.setClaudeApiKey(trimmed);
            }

            setApiKeyInput('');
            await refreshAiConfiguration();
            setAiTestStatus({
                type: 'success',
                message: `${aiProviderTab.toUpperCase()} verified and activated.`,
            });
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Failed to test or save API key.';
            setAiTestStatus({ type: 'error', message });
        } finally {
            setTestingAiKey(false);
        }
    };

    const handleUseLocalOllama = async (modelName?: string) => {
        setTestingAiKey(true);
        setAiTestStatus({ type: null, message: '' });
        try {
            const result = await window.electronAPI.switchToOllama(modelName);
            if (!result?.success) {
                setAiTestStatus({ type: 'error', message: result?.error || 'Failed to activate Ollama.' });
                return;
            }
            await refreshAiConfiguration();
            setAiTestStatus({ type: 'success', message: 'Local Ollama activated for offline answers.' });
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Failed to connect to Ollama.';
            setAiTestStatus({ type: 'error', message });
        } finally {
            setTestingAiKey(false);
        }
    };

    const performDiagnosis = async () => {
        const [gpuResult, ollamaResult, localSttResult, fullPrivacyResult] = await Promise.allSettled([
            withTimeout(window.electronAPI.getGpuInfo(), fallbackGpuStatus),
            withTimeout(window.electronAPI.checkOllamaStatus(), fallbackOllamaStatus),
            withTimeout(window.electronAPI.getLocalSttModelStatus(), fallbackLocalSttStatus),
            withTimeout(window.electronAPI.getFullPrivacyStatus(), fallbackFullPrivacyStatus)
        ]);

        const gpu = gpuResult.status === 'fulfilled' ? gpuResult.value : fallbackGpuStatus;
        const ollama = ollamaResult.status === 'fulfilled' ? ollamaResult.value : fallbackOllamaStatus;
        const localStt = localSttResult.status === 'fulfilled' ? localSttResult.value : fallbackLocalSttStatus;
        const fullPrivacy = fullPrivacyResult.status === 'fulfilled' ? fullPrivacyResult.value : fallbackFullPrivacyStatus;

        setSystemInfo({ gpu, ollama, localStt, fullPrivacy });
    };

    useEffect(() => {
        Promise.all([
            window.electronAPI.getTelemetrySettings(),
            window.electronAPI.getUserProfile(),
            window.electronAPI.getAuthState?.() ?? Promise.resolve(null),
            window.electronAPI.getStoredCredentials?.() ?? Promise.resolve(null),
            window.electronAPI.getCurrentLlmConfig?.() ?? Promise.resolve(null),
        ]).then(([settings, savedProfile, loadedAuth, loadedCreds, loadedLlm]) => {
            setTelemetryEnabled(!!settings.enabled);
            if (loadedAuth) {
                setAuthState(loadedAuth);
            }
            if (loadedCreds) {
                setStoredCreds(loadedCreds);
            }
            if (loadedLlm) {
                setActiveLlmConfig(loadedLlm);
            }
            if (savedProfile || loadedAuth) {
                setProfile({
                    fullName: savedProfile?.fullName || loadedAuth?.fullName || '',
                    preferredName: savedProfile?.preferredName || '',
                    email: savedProfile?.email || loadedAuth?.email || '',
                    currentRole: savedProfile?.currentRole || '',
                    company: savedProfile?.company || '',
                    targetRole: savedProfile?.targetRole || ''
                });
            }
        }).catch(err => log.error('Failed to initialize setup wizard state:', err));

        return () => {
            stopMicrophoneTest();
        };
    }, [stopMicrophoneTest]);

    useEffect(() => {
        if (currentStep === 2) {
            refreshAiConfiguration();
        }
        if (currentStep !== 3) {
            stopMicrophoneTest();
        }

        let pollInterval: NodeJS.Timeout | undefined;
        let cancelled = false;
        if (currentStep === 3) {
            performDiagnosis().then(() => {
                if (cancelled) return;
                pollInterval = setInterval(async () => {
                    const [ollamaResult, localSttResult, fullPrivacyResult] = await Promise.allSettled([
                        withTimeout(window.electronAPI.checkOllamaStatus(), fallbackOllamaStatus),
                        withTimeout(window.electronAPI.getLocalSttModelStatus(), fallbackLocalSttStatus),
                        withTimeout(window.electronAPI.getFullPrivacyStatus(), fallbackFullPrivacyStatus)
                    ]);

                    if (cancelled) return;
                    setSystemInfo((prev) => {
                        const nextState: SetupWizardSystemInfo = {
                            ...prev,
                            ollama: ollamaResult.status === 'fulfilled' ? ollamaResult.value : prev.ollama,
                            localStt: localSttResult.status === 'fulfilled' ? localSttResult.value : prev.localStt,
                            fullPrivacy: fullPrivacyResult.status === 'fulfilled' ? fullPrivacyResult.value : prev.fullPrivacy
                        };

                        if (canProceedFromDiagnosis(nextState)) {
                            clearInterval(pollInterval);
                        }
                        return nextState;
                    });
                }, 2000);
            });
        }
        return () => {
            cancelled = true;
            if (pollInterval) clearInterval(pollInterval);
        };
    }, [currentStep, stopMicrophoneTest]);

    const isAccountReady = Boolean(!authState?.required || authState?.authenticated);

    const handleAuthComplete = (nextAuth?: AuthState) => {
        const resolved = nextAuth ?? {
            required: true,
            authenticated: true,
            userId: null,
            email: profile.email || null,
            fullName: profile.fullName || null,
            sessionVerifiedAt: new Date().toISOString(),
            offlineGrace: false,
        };
        setAuthState(resolved);
        setProfileError('');
        setProfile((prev) => ({
            ...prev,
            email: resolved.email || prev.email,
            fullName: resolved.fullName || prev.fullName,
        }));
        onAuthChanged?.(resolved);
    };

    const handleSwitchAccount = async () => {
        try {
            const res = await window.electronAPI.authSignOut();
            if (res.authState) {
                setAuthState(res.authState);
                onAuthChanged?.(res.authState);
            } else {
                const unauth: AuthState = {
                    required: true,
                    authenticated: false,
                    userId: null,
                    email: null,
                    fullName: null,
                    sessionVerifiedAt: null,
                    offlineGrace: false,
                };
                setAuthState(unauth);
                onAuthChanged?.(unauth);
            }
        } catch (err) {
            log.error('Failed to sign out during onboarding:', err);
        }
    };

    const handleNext = async () => {
        if (currentStep === 1) {
            if (!isAccountReady) {
                setProfileError('Sign in or create an account before continuing.');
                return;
            }

            const emailToSave = (authState?.email || profile.email).trim();
            const fullNameToSave = (profile.fullName || authState?.fullName || emailToSave.split('@')[0] || 'Ghost Writer User').trim();

            if (emailToSave) {
                try {
                    setSavingProfile(true);
                    setCloudSyncWarning('');
                    const saved = await window.electronAPI.saveUserProfile({
                        ...profile,
                        email: emailToSave,
                        fullName: fullNameToSave,
                    });
                    if (!saved?.success) {
                        setProfileError(saved?.error || 'Failed to save profile. Please try again.');
                        return;
                    }
                    if (saved.cloudSync && !saved.cloudSync.success && saved.cloudSync.error) {
                        setCloudSyncWarning(saved.cloudSync.error);
                    }
                } catch {
                    setProfileError('Failed to save your profile locally. Please try again.');
                    return;
                } finally {
                    setSavingProfile(false);
                }
            }
        }

        if (currentStep < steps.length - 1) {
            setCurrentStep(currentStep + 1);
        } else {
            markOnboardingComplete();
            onComplete();
        }
    };

    const updateProfileField = (field: keyof UserProfileFormState, value: string) => {
        setProfile(p => ({ ...p, [field]: value }));
        if (profileError) setProfileError('');
    };

    const handleTelemetryToggle = async () => {
        const next = !telemetryEnabled;
        const res = await window.electronAPI.setTelemetrySettings(next);
        if (res.success) setTelemetryEnabled(next);
    };

    const handleInstallRecommendedStt = async () => {
        setInstallingLocalStt(true);
        setInstallError('');

        try {
            const model =
                systemInfo.localStt?.selectedModelId ||
                systemInfo.localStt?.models?.find((candidate) => candidate.isRecommended)?.id ||
                'parakeet-tdt-0.6b-v3';
            await window.electronAPI.setLocalSttModel(model);
            const result = await window.electronAPI.downloadLocalSttModel(model);
            if (!result?.success) {
                throw new Error(result?.error || 'Local Native STT setup failed.');
            }
            await window.electronAPI.setSttProvider('local-native');

            await performDiagnosis();
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Local speech setup failed.';
            setInstallError(message);
        } finally {
            setInstallingLocalStt(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[200] bg-[#020205] flex items-center justify-center p-6 sm:p-12 font-sans overflow-hidden">
            {/* Neural Background Atmosphere */}
            <div className="absolute inset-0 pointer-events-none">
                <motion.div 
                    animate={{ 
                        scale: [1, 1.2, 1],
                        opacity: [0.1, 0.2, 0.1],
                        x: [0, 50, 0],
                        y: [0, -50, 0]
                    }}
                    transition={{ duration: 20, repeat: Infinity, ease: "linear" }}
                    className="absolute top-[-10%] left-[-10%] w-[60%] h-[60%] bg-accent-primary/20 rounded-full blur-[150px]" 
                />
                <motion.div 
                    animate={{ 
                        scale: [1, 1.3, 1],
                        opacity: [0.05, 0.15, 0.05],
                        x: [0, -30, 0],
                        y: [0, 40, 0]
                    }}
                    transition={{ duration: 15, repeat: Infinity, ease: "linear", delay: 2 }}
                    className="absolute bottom-[-10%] right-[-10%] w-[60%] h-[60%] bg-purple-600/10 rounded-full blur-[150px]" 
                />
                <div className="absolute inset-0 bg-white/[0.01] opacity-[0.03] contrast-125" />
            </div>

            <motion.div
                initial={{ opacity: 0, scale: 0.98, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                className="relative w-full max-w-4xl h-[700px] flex flex-col md:flex-row bg-[#08080c]/60 border border-white/5 rounded-[2.5rem] shadow-[0_40px_100px_-20px_rgba(0,0,0,0.8)] backdrop-blur-2xl overflow-hidden"
            >
                {/* Side Navigation / Status */}
                <div className="w-full md:w-72 bg-black/20 border-r border-white/5 p-10 flex flex-col justify-between shrink-0">
                    <div className="space-y-12">
                        <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-lg bg-accent-primary/10 flex items-center justify-center">
                                <Sparkles className="w-4 h-4 text-accent-primary" />
                            </div>
                            <span className="font-heading font-medium tracking-tighter text-lg text-white">Ghost Writer</span>
                        </div>

                        <div className="space-y-6">
                            {steps.map((step, i) => (
                                <div key={step.id} className="relative group flex items-center gap-4">
                                    <div className={`relative z-10 w-2 h-2 rounded-full transition-all duration-500 ${i <= currentStep ? 'bg-accent-primary shadow-[0_0_12px_rgba(56,189,248,0.5)]' : 'bg-white/10'}`} />
                                    {i < steps.length - 1 && (
                                        <div className={`absolute left-[3.5px] top-2 w-[1px] h-6 transition-all duration-500 ${i < currentStep ? 'bg-accent-primary/30' : 'bg-white/5'}`} />
                                    )}
                                    <div className="flex flex-col">
                                        <span className={`text-[10px] font-mono tracking-widest uppercase transition-colors ${i === currentStep ? 'text-accent-primary' : 'text-white/20'}`}>
                                            Step_0{i + 1}
                                        </span>
                                        <span className={`text-xs font-medium transition-colors ${i === currentStep ? 'text-white' : 'text-white/40'}`}>
                                            {step.title}
                                        </span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>

                    <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/5">
                        <div className="flex items-center gap-2 mb-2">
                            <Activity className="w-3 h-3 text-accent-primary/60" />
                            <span className="text-[9px] font-mono uppercase tracking-widest text-white/30">System_Status</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <div className="w-1 h-1 rounded-full bg-accent-primary animate-pulse" />
                            <span className="text-[10px] text-white/50 font-medium tracking-tight truncate">Neural engines nominal...</span>
                        </div>
                    </div>
                </div>

                {/* Main Content Area */}
                <div className="flex-1 flex flex-col min-w-0">
                    <div className="flex-1 p-8 overflow-y-auto custom-scrollbar">
                        <AnimatePresence mode="wait">
                            <motion.div
                                key={currentStep}
                                initial={{ opacity: 0, x: 10 }}
                                animate={{ opacity: 1, x: 0 }}
                                exit={{ opacity: 0, x: -10 }}
                                transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                                className="h-full flex flex-col"
                            >
                                {currentStep === 0 && (
                                    <div className="flex flex-col h-full max-w-lg mx-auto text-center space-y-8 justify-center">
                                        <div className="relative inline-block mx-auto mb-4">
                                            <div className="absolute inset-0 bg-accent-primary blur-[60px] opacity-20 animate-pulse" />
                                            <motion.div 
                                                animate={{ rotate: 360 }}
                                                transition={{ duration: 30, repeat: Infinity, ease: "linear" }}
                                                className="relative w-28 h-28 rounded-full border border-dashed border-accent-primary/20 flex items-center justify-center"
                                            >
                                                <div className="w-24 h-24 rounded-full bg-gradient-to-br from-accent-primary/20 to-transparent flex items-center justify-center p-0.5">
                                                    <div className="w-full h-full rounded-full bg-[#08080c] flex items-center justify-center">
                                                        <Cpu className="w-10 h-10 text-accent-primary" />
                                                    </div>
                                                </div>
                                            </motion.div>
                                        </div>

                                        <div className="space-y-4">
                                            <h1 className="text-4xl font-heading font-light tracking-tight text-white leading-tight">
                                                Your local-first <span className="italic text-accent-primary">meeting &amp; interview</span> copilot.
                                            </h1>
                                            <p className="text-white/50 leading-relaxed font-light">
                                                Sign in to activate your workspace. Audio and transcripts stay on your PC unless you configure a cloud provider. Telemetry is OFF by default.
                                            </p>
                                        </div>

                                        <div className="grid grid-cols-2 gap-4 pt-6">
                                            <div onClick={handleTelemetryToggle} className="group p-4 rounded-3xl bg-white/[0.02] border border-white/5 hover:bg-white/[0.04] transition-all cursor-pointer flex flex-col gap-3">
                                                <div className="flex items-center justify-between">
                                                    <Network className={`w-4 h-4 transition-colors ${telemetryEnabled ? 'text-accent-primary' : 'text-white/20'}`} />
                                                    <div className={`w-8 h-4 rounded-full p-1 flex items-center transition-all ${telemetryEnabled ? 'bg-accent-primary' : 'bg-white/10'}`}>
                                                        <motion.div 
                                                            animate={{ x: telemetryEnabled ? 16 : 0 }}
                                                            transition={{ type: "spring", stiffness: 300, damping: 20 }}
                                                            className="w-2 h-2 rounded-full bg-white shadow-sm" 
                                                        />
                                                    </div>
                                                </div>
                                                <div className="text-left">
                                                    <div className="text-[10px] font-mono uppercase tracking-widest text-white/30 group-hover:text-white/50 transition-colors">Telemetry (Optional)</div>
                                                    <div className="text-xs text-white/60 font-medium">{telemetryEnabled ? 'Enabled (diagnostics)' : 'Off by default'}</div>
                                                </div>
                                                <p className="text-[9px] leading-relaxed text-white/30 font-sans mt-0.5">
                                                    Optional anonymous diagnostics to improve stability. Never includes audio or transcripts.
                                                </p>
                                            </div>

                                            <div className="p-4 rounded-3xl bg-white/[0.02] border border-white/5 flex flex-col gap-3">
                                                <ShieldCheck className="w-4 h-4 text-green-500/60" />
                                                <div className="text-left">
                                                    <div className="text-[10px] font-mono uppercase tracking-widest text-white/30">Privacy</div>
                                                    <div className="text-xs text-white/60 font-medium">Local-first &amp; free</div>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {currentStep === 1 && (
                                    <div className="space-y-6">
                                        <div className="space-y-2 text-center">
                                            <h2 className="text-3xl font-heading font-light text-white tracking-tight">
                                                {authState?.authenticated ? 'Account Connected' : 'Sign In or Create Account'}
                                            </h2>
                                            <p className="text-xs text-white/45 leading-relaxed max-w-md mx-auto">
                                                {authState?.authenticated
                                                    ? 'Your Ghost Writer account is verified and synced. Customize your display name below or continue to hardware setup.'
                                                    : 'An active account is required to use Ghost Writer and keep access synced across updates.'}
                                            </p>
                                        </div>

                                        {authState?.authenticated ? (
                                            <div className="max-w-sm mx-auto space-y-5">
                                                <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-4 flex items-center justify-between gap-3">
                                                    <div className="min-w-0">
                                                        <div className="flex items-center gap-2 text-emerald-300 text-xs font-semibold">
                                                            <Check size={14} />
                                                            <span>Signed in</span>
                                                        </div>
                                                        <div className="text-xs text-white/75 truncate mt-1">
                                                            {authState.email || profile.email}
                                                        </div>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={handleSwitchAccount}
                                                        className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-[11px] text-white/70 hover:text-white transition-colors flex items-center gap-1.5 shrink-0"
                                                    >
                                                        <LogOut size={12} />
                                                        Switch
                                                    </button>
                                                </div>

                                                <div className="space-y-4">
                                                    <div className="space-y-2">
                                                        <span className="text-[10px] font-mono tracking-[0.2em] text-accent-primary/50 uppercase px-1 block">
                                                            Full Name
                                                        </span>
                                                        <div className="relative">
                                                            <User size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-white/25" />
                                                            <input
                                                                type="text"
                                                                value={profile.fullName}
                                                                onChange={(e) => updateProfileField('fullName', e.target.value)}
                                                                placeholder="Your full name"
                                                                className="w-full bg-white/[0.03] border border-white/10 rounded-2xl pl-11 pr-4 py-3.5 text-white text-sm outline-none focus:border-accent-primary/40"
                                                            />
                                                        </div>
                                                    </div>

                                                    <div className="space-y-2">
                                                        <span className="text-[10px] font-mono tracking-[0.2em] text-accent-primary/50 uppercase px-1 block">
                                                            Preferred Name (Optional)
                                                        </span>
                                                        <div className="relative">
                                                            <Fingerprint size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-white/25" />
                                                            <input
                                                                type="text"
                                                                value={profile.preferredName}
                                                                onChange={(e) => updateProfileField('preferredName', e.target.value)}
                                                                placeholder="How Ghost Writer should address you"
                                                                className="w-full bg-white/[0.03] border border-white/10 rounded-2xl pl-11 pr-4 py-3.5 text-white text-sm outline-none focus:border-accent-primary/40"
                                                            />
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        ) : (
                                            <AuthForm
                                                initialMode="signup"
                                                initialEmail={profile.email}
                                                initialFullName={profile.fullName}
                                                onAuthenticated={handleAuthComplete}
                                                compact
                                            />
                                        )}

                                        {profileError && (
                                            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-red-400 text-[10px] font-mono uppercase tracking-widest text-center py-2 px-4 rounded-xl bg-red-400/5 border border-red-400/10">
                                                Error: {profileError}
                                            </motion.div>
                                        )}
                                        {cloudSyncWarning && !profileError && (
                                            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-amber-300 text-[10px] font-mono uppercase tracking-widest text-center py-2 px-4 rounded-xl bg-amber-400/5 border border-amber-400/10">
                                                Saved locally. Cloud sync pending: {cloudSyncWarning}
                                            </motion.div>
                                        )}
                                    </div>
                                )}

                                {currentStep === 2 && (
                                    <div className="space-y-6 max-w-md mx-auto">
                                        <div className="text-center space-y-2">
                                            <h2 className="text-3xl font-heading font-light text-white tracking-tight">
                                                Connect AI Brain
                                            </h2>
                                            <p className="text-xs text-white/45 leading-relaxed">
                                                Choose a free cloud tier (Gemini or Groq) or run 100% locally with Ollama so <code className="text-white/70">Ctrl+J</code> works right away.
                                            </p>
                                        </div>

                                        {aiBrainConfigured && (
                                            <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 flex items-center justify-between gap-3">
                                                <div className="flex items-center gap-2 text-emerald-300 text-xs font-semibold">
                                                    <Check size={14} />
                                                    <span>AI Connected: {aiBrainSummary || 'Ready'}</span>
                                                </div>
                                                <span className="text-[10px] font-mono uppercase tracking-wider text-emerald-300/70">
                                                    Active
                                                </span>
                                            </div>
                                        )}

                                        <div className="grid grid-cols-5 gap-1.5 p-1 rounded-2xl bg-white/[0.03] border border-white/5">
                                            {([
                                                { id: 'gemini', label: 'Gemini' },
                                                { id: 'groq', label: 'Groq' },
                                                { id: 'openai', label: 'OpenAI' },
                                                { id: 'claude', label: 'Claude' },
                                                { id: 'ollama', label: 'Ollama' },
                                            ] as const).map((tab) => (
                                                <button
                                                    key={tab.id}
                                                    type="button"
                                                    onClick={() => {
                                                        setAiProviderTab(tab.id);
                                                        setAiTestStatus({ type: null, message: '' });
                                                        setApiKeyInput('');
                                                    }}
                                                    className={`py-2 rounded-xl text-[10px] font-mono uppercase tracking-wider transition-all ${
                                                        aiProviderTab === tab.id
                                                            ? 'bg-accent-primary text-[#020205] font-bold'
                                                            : 'text-white/50 hover:text-white hover:bg-white/5'
                                                    }`}
                                                >
                                                    {tab.label}
                                                </button>
                                            ))}
                                        </div>

                                        {aiProviderTab === 'ollama' ? (
                                            <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-5 space-y-4">
                                                <div className="flex items-center justify-between">
                                                    <div className="text-xs font-medium text-white">Local Ollama Runtime</div>
                                                    <span className={`text-[10px] font-mono ${systemInfo.ollama?.running ? 'text-emerald-400' : 'text-amber-300'}`}>
                                                        {systemInfo.ollama?.running ? 'Running' : 'Not detected'}
                                                    </span>
                                                </div>
                                                {hasLocalOllamaModel(systemInfo.ollama) ? (
                                                    <div className="space-y-3">
                                                        <p className="text-[11px] text-white/50">
                                                            Detected {systemInfo.ollama?.models?.length} local model(s). Activate for 100% offline answers:
                                                        </p>
                                                        <button
                                                            type="button"
                                                            disabled={testingAiKey}
                                                            onClick={() => handleUseLocalOllama(systemInfo.ollama?.models?.[0]?.name)}
                                                            className="w-full py-2.5 rounded-xl bg-accent-primary/20 hover:bg-accent-primary/30 border border-accent-primary/30 text-xs font-semibold text-accent-primary transition-colors disabled:opacity-40"
                                                        >
                                                            {testingAiKey ? 'Connecting...' : `Use Local Ollama (${systemInfo.ollama?.models?.[0]?.name || 'Default'})`}
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <div className="space-y-3">
                                                        <p className="text-[11px] text-white/45 leading-relaxed">
                                                            Install Ollama to run local models offline, or switch to the Gemini / Groq tab for a free 30-second cloud setup.
                                                        </p>
                                                        <button
                                                            type="button"
                                                            onClick={() => window.electronAPI.openExternal('https://ollama.com/download')}
                                                            className="inline-flex items-center gap-1.5 text-xs text-accent-primary hover:underline"
                                                        >
                                                            <span>Download Ollama</span>
                                                            <ExternalLink size={12} />
                                                        </button>
                                                    </div>
                                                )}
                                            </div>
                                        ) : (
                                            <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-5 space-y-4">
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="text-xs font-medium text-white">
                                                        {aiProviderTab === 'gemini'
                                                            ? 'Google Gemini (Free Tier Recommended)'
                                                            : aiProviderTab === 'groq'
                                                                ? 'Groq (Fast Free Tier)'
                                                                : aiProviderTab === 'openai'
                                                                    ? 'OpenAI API Key'
                                                                    : 'Anthropic Claude API Key'}
                                                    </span>
                                                    {(aiProviderTab === 'gemini' || aiProviderTab === 'groq') && (
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                window.electronAPI.openExternal(
                                                                    aiProviderTab === 'gemini'
                                                                        ? 'https://aistudio.google.com/app/apikey'
                                                                        : 'https://console.groq.com/keys'
                                                                )
                                                            }
                                                            className="inline-flex items-center gap-1 text-[11px] text-accent-primary hover:underline shrink-0"
                                                        >
                                                            <span>Get free key</span>
                                                            <ExternalLink size={11} />
                                                        </button>
                                                    )}
                                                </div>

                                                <div className="relative">
                                                    <KeyRound size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-white/30" />
                                                    <input
                                                        type="password"
                                                        value={apiKeyInput}
                                                        onChange={(e) => {
                                                            setApiKeyInput(e.target.value);
                                                            if (aiTestStatus.type) setAiTestStatus({ type: null, message: '' });
                                                        }}
                                                        placeholder={`Paste your ${aiProviderTab} API key...`}
                                                        className="w-full bg-black/40 border border-white/10 rounded-xl pl-10 pr-4 py-3 text-xs text-white placeholder:text-white/30 outline-none focus:border-accent-primary/40"
                                                    />
                                                </div>

                                                <button
                                                    type="button"
                                                    disabled={testingAiKey || !apiKeyInput.trim()}
                                                    onClick={handleTestAndSaveApiKey}
                                                    className="w-full py-2.5 rounded-xl bg-accent-primary/15 hover:bg-accent-primary/25 border border-accent-primary/25 text-[11px] font-mono uppercase tracking-widest text-accent-primary transition-colors disabled:opacity-35"
                                                >
                                                    {testingAiKey ? 'Testing Connection...' : 'Test & Save Key'}
                                                </button>
                                            </div>
                                        )}

                                        {aiTestStatus.message && (
                                            <div
                                                className={`rounded-xl px-4 py-2.5 text-xs border flex items-center gap-2 ${
                                                    aiTestStatus.type === 'success'
                                                        ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                                                        : 'bg-red-500/10 border-red-500/25 text-red-300'
                                                }`}
                                            >
                                                {aiTestStatus.type === 'success' ? <Check size={14} /> : <AlertCircle size={14} />}
                                                <span>{aiTestStatus.message}</span>
                                            </div>
                                        )}

                                        {!aiBrainConfigured && (
                                            <p className="text-[11px] text-white/35 text-center">
                                                No key handy right now? You can click Continue and add a key later in Settings.
                                            </p>
                                        )}
                                    </div>
                                )}

                                {currentStep === 3 && (
                                    <div className="h-full flex flex-col justify-center space-y-6">
                                        <div className="text-center space-y-2">
                                            <h2 className="text-3xl font-heading font-light text-white tracking-tight">Speech &amp; Audio</h2>
                                            <p className="text-xs text-white/45 leading-relaxed max-w-md mx-auto">Install fast offline speech-to-text and run a quick 5-second microphone check before your first call.</p>
                                        </div>

                                        <div className="flex flex-col items-center gap-5 py-2">
                                            <div className="relative">
                                                {/* Central Animated Pulse */}
                                                <div className="absolute inset-0 bg-accent-primary/10 rounded-full blur-2xl animate-pulse" />
                                                <div className="relative w-32 h-32 rounded-full border border-white/5 flex items-center justify-center">
                                                    <motion.div 
                                                        animate={{ scale: [1, 1.1, 1], opacity: [0.3, 0.6, 0.3] }}
                                                        transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
                                                        className="absolute inset-0 rounded-full border border-accent-primary/30" 
                                                    />
                                                    <Brain className="w-12 h-12 text-accent-primary/80" />
                                                </div>

                                                {/* Orbital Status Items */}
                                                {[
                                                    { id: 'gpu', label: 'SILICON', icon: <Cpu />, ready: systemInfo.gpu?.success, delay: 0 },
                                                    { id: 'ollama', label: 'NEURAL', icon: <Network />, ready: systemInfo.ollama?.running, delay: 0.2 },
                                                    {
                                                        id: 'stt',
                                                        label: 'LOCAL STT',
                                                        icon: <Activity />,
                                                        ready: recommendedLocalSttReady,
                                                        delay: 0.4
                                                    }
                                                ].map((item, idx) => {
                                                    const angle = (idx * 120 - 90) * (Math.PI / 180);
                                                    const x = Math.cos(angle) * 80;
                                                    const y = Math.sin(angle) * 80;
                                                    return (
                                                        <motion.div
                                                            key={item.id}
                                                            initial={{ opacity: 0, scale: 0.5, x: 0, y: 0 }}
                                                            animate={{ x, y, opacity: 1, scale: 1 }}
                                                            transition={{ delay: item.delay }}
                                                            className="absolute left-[calc(50%-20px)] top-[calc(50%-20px)] flex flex-col items-center gap-2"
                                                        >
                                                            <div className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all duration-500 ${item.ready ? 'bg-accent-primary/20 text-accent-primary shadow-[0_0_15px_rgba(56,189,248,0.3)]' : 'bg-white/5 text-white/20 animate-pulse'}`}>
                                                                {React.cloneElement(item.icon as React.ReactElement, { size: 18 })}
                                                            </div>
                                                            <span className={`text-[8px] font-mono tracking-widest transition-colors ${item.ready ? 'text-accent-primary/60' : 'text-white/10'}`}>{item.label}</span>
                                                        </motion.div>
                                                    );
                                                })}
                                            </div>

                                            <div className="flex flex-col items-center gap-4 text-center">
                                                <div className="flex items-center gap-3">
                                                    <div className="flex space-x-1">
                                                        <div className="w-1 h-1 rounded-full bg-accent-primary animate-bounce [animation-delay:-0.3s]" />
                                                        <div className="w-1 h-1 rounded-full bg-accent-primary animate-bounce [animation-delay:-0.15s]" />
                                                        <div className="w-1 h-1 rounded-full bg-accent-primary animate-bounce" />
                                                    </div>
                                                    <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-white/40">Synchronizing_Hardware</span>
                                                </div>
                                                <p className="text-[10px] text-white/20 font-medium max-w-[240px]">This process optimizes LLM & STT models for your specific hardware architecture.</p>
                                                
                                                {/* Dynamic Recommendation */}
                                                {systemInfo.gpu && (
                                                    <motion.div 
                                                        initial={{ opacity: 0, y: 10 }}
                                                        animate={{ opacity: 1, y: 0 }}
                                                        className="mt-4 p-4 rounded-2xl bg-white/[0.02] border border-white/5 max-w-sm space-y-4"
                                                    >
                                                        <div>
                                                            <div className="flex items-center gap-2 mb-2">
                                                                <Sparkles className="w-3 h-3 text-accent-primary" />
                                                                <span className="text-[9px] font-mono text-accent-primary uppercase tracking-widest">Hardware Profile</span>
                                                            </div>
                                                            <div className="text-[11px] text-white font-medium mb-1">{systemInfo.gpu.info?.name || 'DirectX/Metal GPU'} detected</div>
                                                            <p className="text-[10px] text-white/50 leading-relaxed">
                                                                {hasLocalOllamaModel(systemInfo.ollama)
                                                                    ? "Local Ollama models are available for offline AI answers. You can also connect free-tier Gemini or Groq keys later in Settings."
                                                                    : "No local Ollama model detected. You can use free-tier cloud keys (Gemini / Groq) in Settings, or install Ollama anytime for 100% local AI."}
                                                            </p>
                                                        </div>

                                                        <div className="rounded-xl border border-white/5 bg-black/20 p-3 text-left space-y-2">
                                                            <div className="text-[9px] font-mono uppercase tracking-widest text-white/30">Recommended Local Speech</div>
                                                            <div className="text-[11px] text-white font-medium">{getLocalSttEngineLabel(recommendedLocalStt)}</div>
                                                            <p className="text-[10px] text-white/45 leading-relaxed">
                                                                Unified on-device transcription with warm native inference, resumable model downloads, and hardware-aware model choices.
                                                            </p>
                                                            <div className="flex items-center justify-between text-[10px]">
                                                                <span className="text-white/40">Status</span>
                                                                <span className={recommendedLocalSttReady ? 'text-emerald-400' : localSttDownloading ? 'text-accent-primary' : 'text-amber-300'}>
                                                                    {recommendedLocalSttReady
                                                                        ? 'Ready'
                                                                        : localSttDownloading
                                                                            ? 'Downloading...'
                                                                            : 'Not installed'}
                                                                </span>
                                                            </div>
                                                            {!recommendedLocalSttReady && (
                                                                <button
                                                                    type="button"
                                                                    onClick={handleInstallRecommendedStt}
                                                                    disabled={installingLocalStt || localSttDownloading}
                                                                    className="w-full mt-1 px-3 py-2 rounded-xl bg-accent-primary/15 border border-accent-primary/20 text-[10px] font-mono uppercase tracking-widest text-accent-primary hover:bg-accent-primary/20 transition-colors disabled:opacity-40"
                                                                >
                                                                    {installingLocalStt || localSttDownloading ? 'Installing Local Speech...' : `Install ${getLocalSttEngineLabel(recommendedLocalStt)}`}
                                                                </button>
                                                            )}
                                                            {installError && (
                                                                <p className="text-[10px] text-red-300 leading-relaxed">{installError}</p>
                                                            )}
                                                        </div>

                                                        <div className="rounded-xl border border-white/5 bg-black/20 p-3 text-left space-y-2">
                                                            <div className="flex items-center justify-between gap-2">
                                                                <span className="text-[9px] font-mono uppercase tracking-widest text-white/30 flex items-center gap-1.5">
                                                                    <Volume2 size={11} className="text-accent-primary" /> Quick Microphone Check
                                                                </span>
                                                                <button
                                                                    type="button"
                                                                    onClick={isMicTesting ? stopMicrophoneTest : startMicrophoneTest}
                                                                    className={`px-2.5 py-1 rounded-lg text-[10px] font-mono uppercase tracking-wider flex items-center gap-1 transition-colors ${
                                                                        isMicTesting
                                                                            ? 'bg-red-500/15 text-red-300 border border-red-500/25'
                                                                            : 'bg-white/10 text-white hover:bg-white/15'
                                                                    }`}
                                                                >
                                                                    {isMicTesting ? <MicOff size={10} /> : <Mic size={10} />}
                                                                    <span>{isMicTesting ? 'Stop' : 'Test Mic'}</span>
                                                                </button>
                                                            </div>
                                                            <div className="h-2 w-full rounded-full bg-white/10 overflow-hidden">
                                                                <div
                                                                    className={`h-full transition-all duration-75 ${micPeakDetected ? 'bg-emerald-400' : 'bg-accent-primary'}`}
                                                                    style={{ width: `${micLevel}%` }}
                                                                />
                                                            </div>
                                                            <p className="text-[10px] text-white/45 leading-relaxed">
                                                                {micError
                                                                    ? micError
                                                                    : micPeakDetected
                                                                        ? `Signal detected${micDeviceLabel ? ` on ${micDeviceLabel}` : ''}.`
                                                                        : isMicTesting
                                                                            ? 'Speak normally for a few seconds to test input levels...'
                                                                            : micDeviceLabel
                                                                                ? `Tested device: ${micDeviceLabel}`
                                                                                : 'Verify your headset or laptop microphone before a live session.'}
                                                            </p>
                                                        </div>
                                                    </motion.div>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {currentStep === 4 && (
                                    <div className="flex flex-col items-center text-center space-y-8 h-full justify-center py-6">
                                        <div className="relative">
                                            <div className="absolute inset-0 bg-accent-primary blur-[80px] opacity-20" />
                                            <motion.div 
                                                initial={{ scale: 0.8, opacity: 0 }}
                                                animate={{ scale: 1, opacity: 1 }}
                                                transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
                                                className="relative w-32 h-32 rounded-full border border-white/10 flex items-center justify-center"
                                            >
                                                <motion.div 
                                                    animate={{ rotate: 360 }}
                                                    transition={{ duration: 4, repeat: Infinity, ease: "linear" }}
                                                    className="absolute inset-0 rounded-full border border-t-accent-primary/40 border-r-transparent border-b-transparent border-l-transparent" 
                                                />
                                                <Check className="w-16 h-16 text-accent-primary" />
                                            </motion.div>
                                        </div>

                                        <div className="space-y-4">
                                            <h2 className="text-4xl font-heading font-light text-white tracking-tight">All Set</h2>
                                            <p className="text-white/40 leading-relaxed font-light max-w-sm mx-auto leading-relaxed">
                                                Ghost Writer is ready. Start a meeting anytime or add your Resume, JD, or custom prompts in Settings.
                                            </p>
                                            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                                                <span className={`px-3 py-1 rounded-full text-[10px] font-mono border ${isAccountReady ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-white/10 bg-white/5 text-white/40'}`}>
                                                    Account: {isAccountReady ? 'Signed In' : 'Pending'}
                                                </span>
                                                <span className={`px-3 py-1 rounded-full text-[10px] font-mono border ${aiBrainConfigured ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-amber-500/30 bg-amber-500/10 text-amber-300'}`}>
                                                    AI: {aiBrainConfigured ? 'Connected' : 'Configure in Settings'}
                                                </span>
                                                <span className={`px-3 py-1 rounded-full text-[10px] font-mono border ${recommendedLocalSttReady ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-white/10 bg-white/5 text-white/50'}`}>
                                                    Speech: {recommendedLocalSttReady ? 'Local STT Ready' : 'Cloud / Optional'}
                                                </span>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-2 gap-8 w-full max-w-md pt-6">
                                            <div className="flex flex-col items-center gap-3 p-4 rounded-[2rem] bg-white/[0.02] border border-white/5">
                                                <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/5 border border-white/10">
                                                    <span className="text-[9px] font-mono text-white/60">Ctrl</span>
                                                    <span className="text-[9px] font-mono text-white/20">+</span>
                                                    <span className="text-[9px] font-mono text-white/60">B</span>
                                                </div>
                                                <span className="text-[10px] font-mono uppercase tracking-widest text-white/30">Toggle Overlay</span>
                                            </div>

                                            <div className="flex flex-col items-center gap-3 p-4 rounded-[2rem] bg-white/[0.02] border border-white/5">
                                                <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/5 border border-white/10">
                                                    <span className="text-[9px] font-mono text-white/60">Ctrl</span>
                                                    <span className="text-[9px] font-mono text-white/20">+</span>
                                                    <span className="text-[9px] font-mono text-white/60">J</span>
                                                </div>
                                                <span className="text-[10px] font-mono uppercase tracking-widest text-white/30">Draft Answer</span>
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </motion.div>
                        </AnimatePresence>
                    </div>

                    {/* Footer Actions */}
                    <div className="p-12 pt-0 flex items-center justify-between gap-4">
                        <button
                            onClick={() => currentStep > 0 && setCurrentStep(currentStep - 1)}
                            className={`text-[10px] font-mono uppercase tracking-[0.3em] transition-all flex items-center gap-2 ${currentStep === 0 ? 'opacity-0 pointer-events-none' : 'text-white/40 hover:text-accent-primary'}`}
                        >
                            <span className="text-lg leading-none">←</span>
                            <span>Back</span>
                        </button>

                        <div className="flex items-center gap-4">
                            <button
                                onClick={handleNext}
                                disabled={
                                    savingProfile
                                    || installingLocalStt
                                    || testingAiKey
                                    || (currentStep === 1 && !isAccountReady)
                                    || (currentStep === 3 && !canProceedFromDiagnosis(systemInfo))
                                }
                                className="group relative flex items-center justify-center gap-4 bg-accent-primary text-[#020205] px-12 h-16 rounded-2xl font-mono font-bold text-[10px] uppercase tracking-[0.3em] overflow-hidden transition-all hover:scale-[1.02] active:scale-[0.98] disabled:opacity-20 disabled:grayscale disabled:scale-100"
                            >
                                <div className="absolute inset-0 bg-white/30 translate-x-[-100%] group-hover:translate-x-[100%] transition-transform duration-700" />
                                <span className="relative z-10">{savingProfile ? 'Saving...' : currentStep === steps.length - 1 ? 'Finish Setup' : 'Continue'}</span>
                                <ChevronRight className="w-4 h-4 relative z-10" />
                            </button>
                        </div>
                    </div>
                </div>
            </motion.div>
        </div>
    );
};

export default SetupWizard;
