import React, { useState, useEffect } from 'react';
import {
    X, Mic, Speaker, Monitor, Keyboard, LogOut,
    ArrowDown,
    Layout, MessageSquare,
    ChevronDown, Check, BadgeCheck, Power, Palette, Ghost, Sun, Moon, RefreshCw, Info, FlaskConical, Terminal, Settings, Activity, ExternalLink, Cpu, Loader2, Download, Briefcase, ClipboardList, Minus,
    Cloud, Shield
} from 'lucide-react';
import { analytics } from '../lib/analytics/analytics.service';
import icon from "./icon.ico";
import { AboutSection } from './AboutSection';
import { AIProvidersSettings } from './settings/AIProvidersSettings';
import { AIModelsSettings } from './settings/AIModelsSettings';
import { GeneralSettings } from './settings/GeneralSettings';
import { SessionSettings } from './settings/SessionSettings';
import { RemoteSyncSection } from './settings/RemoteSyncSection';
import { LocalNativeSttPanel } from './settings/LocalNativeSttPanel';
import { VoiceEnrollmentGuide } from './settings/VoiceEnrollmentGuide';
import { motion, AnimatePresence } from 'framer-motion';
import { APP_VERSION } from '../lib/appVersion';
import type { DiarizationMode, VoiceEnrollmentProfile } from '../../shared/meetingTypes';
import type { DiarizationModelStatus, RecognitionLanguageOption } from '../../shared/ipcTypes';
import { VOICE_ENROLLMENT_SAMPLE_DURATION_SECONDS } from '../lib/voiceEnrollmentGuidance';
import { createRendererLogger } from '../lib/logger';
const log = createRendererLogger('SettingsOverlay');

interface AudioContextWithSink extends AudioContext {
    setSinkId?: (sinkId: string) => Promise<void>;
}

interface AudioContextWindow extends Window {
    webkitAudioContext?: typeof AudioContext;
}

interface CustomSelectProps {
    label: string;
    icon: React.ReactNode;
    value: string;
    options: MediaDeviceInfo[];
    onChange: (value: string) => void;
    placeholder?: string;
}

const CustomSelect: React.FC<CustomSelectProps> = ({ label, icon, value, options, onChange, placeholder = "Select device" }) => {
    const [isOpen, setIsOpen] = useState(false);
    const containerRef = React.useRef<HTMLDivElement>(null);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
                setIsOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const selectedLabel = options.find(o => o.deviceId === value)?.label || placeholder;

    return (
        <div className={`bg-bg-card flex flex-col rounded-xl p-4 border border-border-subtle relative ${isOpen ? 'z-[100]' : 'z-10'}`} ref={containerRef}>
            {label && (
                <div className="flex items-center gap-2 mb-3">
                    <span className="text-text-secondary">{icon}</span>
                    <label className="text-xs font-medium text-text-primary uppercase tracking-wide">{label}</label>
                </div>
            )}

            <div className="relative">
                <button
                    onClick={() => setIsOpen(!isOpen)}
                    className="w-full bg-bg-input border border-border-subtle rounded-lg px-3 py-2.5 text-sm text-text-primary flex items-center justify-between hover:bg-bg-elevated transition-colors"
                >
                    <span className="truncate pr-4">{selectedLabel}</span>
                    <ChevronDown size={14} className={`text-text-secondary transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                </button>

                {isOpen && (
                    <div className="absolute top-full left-0 w-full mt-1 bg-bg-elevated border border-border-subtle rounded-lg shadow-xl z-50 max-h-48 overflow-y-auto animated fadeIn">
                        <div className="p-1 space-y-0.5">
                            {options.map((device) => (
                                <button
                                    key={device.deviceId}
                                    onClick={() => {
                                        onChange(device.deviceId);
                                        setIsOpen(false);
                                    }}
                                    className={`w-full text-left px-3 py-2 text-sm rounded-md flex items-center justify-between group transition-colors ${value === device.deviceId ? 'bg-bg-input hover:bg-bg-elevated text-text-primary' : 'text-text-secondary hover:bg-bg-input hover:text-text-primary'}`}
                                >
                                    <span className="truncate">{device.label || `Device ${device.deviceId.slice(0, 5)}...`}</span>
                                    {value === device.deviceId && <Check size={14} className="text-accent-primary" />}
                                </button>
                            ))}
                            {options.length === 0 && (
                                <div className="px-3 py-2 text-sm text-gray-500 italic">No devices found</div>
                            )}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

interface ProviderOption {
    id: string;
    label: string;
    badge?: string | null;
    desc: string;
    color: string;
    icon: React.ReactNode;
}

interface ProviderSelectProps {
    value: string;
    options: ProviderOption[];
    onChange: (value: string) => void;
}

const ProviderSelect: React.FC<ProviderSelectProps> = ({ value, options, onChange }) => {
    const [isOpen, setIsOpen] = useState(false);
    const containerRef = React.useRef<HTMLDivElement>(null);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
                setIsOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const selected = options.find(o => o.id === value);

    const getBadgeStyle = () => {
        return 'bg-white/10 text-text-primary border-white/20';
    };

    const getIconStyle = (isSelectedItem: boolean = false) => {
        if (isSelectedItem) return 'bg-white text-black shadow-[0_0_15px_rgba(255,255,255,0.3)]';
        return 'bg-white/5 text-text-tertiary group-hover:text-text-primary group-hover:bg-white/10 transition-all';
    };

    return (
        <div ref={containerRef} className="relative font-sans" style={{ zIndex: isOpen ? 100 : 20 }}>
            <button
                onClick={() => setIsOpen(!isOpen)}
                className={`w-full group bg-bg-input border border-border-subtle hover:border-border-muted shadow-sm rounded-xl p-2.5 pr-3.5 flex items-center justify-between transition-all duration-200 outline-none focus:ring-2 focus:ring-accent-primary/20 ${isOpen ? 'ring-2 ring-accent-primary/20 border-accent-primary/50' : 'hover:shadow-md'}`}
            >
                {selected ? (
                    <div className="flex items-center gap-3 overflow-hidden">
                        <div className={`w-9 h-9 rounded-[10px] flex items-center justify-center shrink-0 transition-all duration-300 ${getIconStyle()}`}>
                            {selected.icon}
                        </div>
                        <div className="min-w-0 flex-1 text-left">
                            <div className="flex items-center gap-2">
                                <span className="text-[13px] font-semibold text-text-primary truncate leading-tight">{selected.label}</span>
                                {selected.badge && (
                                    <span className={`px-1.5 py-[1px] rounded-[6px] text-[9px] font-bold uppercase tracking-wider border ${getBadgeStyle()}`}>
                                        {selected.badge}
                                    </span>
                                )}
                            </div>
                            {/* Short description for trigger */}
                            <span className="text-[11px] text-text-tertiary truncate block leading-tight mt-0.5">{selected.desc}</span>
                        </div>
                    </div>
                ) : <span className="text-text-secondary px-2 text-sm">Select Provider</span>}
                <div className={`w-8 h-8 rounded-full flex items-center justify-center text-text-tertiary transition-transform duration-300 group-hover:bg-bg-surface ${isOpen ? 'rotate-180 bg-bg-surface text-text-primary' : ''}`}>
                    <ChevronDown size={14} strokeWidth={2.5} />
                </div>
            </button>

            <AnimatePresence>
                {isOpen && (
                    <motion.div
                        initial={{ opacity: 0, y: 4, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 4, scale: 0.98 }}
                        transition={{ duration: 0.15, ease: "easeOut" }}
                        className="absolute top-full left-0 w-full mt-2 bg-bg-elevated border border-border-subtle rounded-xl shadow-2xl overflow-hidden ring-1 ring-black/5"
                    >
                        <div className="max-h-[320px] overflow-y-auto p-1.5 space-y-0.5 custom-scrollbar">
                            {options.map(option => {
                                const isSelected = value === option.id;
                                return (
                                    <button
                                        key={option.id}
                                        onClick={() => { onChange(option.id); setIsOpen(false); }}
                                        className={`w-full rounded-[10px] p-2 flex items-center gap-3 transition-all duration-200 group relative ${isSelected ? 'bg-bg-item-active shadow-inner' : 'hover:bg-bg-item-surface'}`}
                                    >
                                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-transform duration-200 ${isSelected ? 'scale-100' : 'scale-95 group-hover:scale-100'} ${getIconStyle(false)}`}>
                                            {option.icon}
                                        </div>
                                        <div className="flex-1 min-w-0 text-left">
                                            <div className="flex items-center justify-between mb-0.5">
                                                <span className={`text-[13px] font-medium transition-colors ${isSelected ? 'text-text-primary' : 'text-text-secondary'}`}>{option.label}</span>
                                                {isSelected && <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }}><Check size={14} className="text-accent-primary" strokeWidth={3} /></motion.div>}
                                            </div>
                                            <span className={`text-[11px] block truncate transition-colors ${isSelected ? 'text-text-primary/70' : 'text-text-tertiary'}`}>{option.desc}</span>
                                        </div>
                                        {/* Hover Indicator */}
                                        {!isSelected && <div className="absolute inset-0 rounded-[10px] ring-1 ring-inset ring-white/0 group-hover:ring-white/5 pointer-events-none" />}
                                    </button>
                                );
                            })}
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
};

interface SettingsOverlayProps {
    isOpen: boolean;
    onClose: () => void;
    initialTab?: SettingsTab;
}

export type SettingsTab = 'general' | 'ai-providers' | 'providers' | 'interview' | 'meeting' | 'audio' | 'remote-sync' | 'keybinds' | 'about';

const SettingsOverlay: React.FC<SettingsOverlayProps> = ({ isOpen, onClose, initialTab = 'general' }) => {
    const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
    const [isUndetectable, setIsUndetectable] = useState(false);
    const [disguiseMode, setDisguiseMode] = useState<'terminal' | 'settings' | 'activity' | 'none'>('none');
    const [openOnLogin, setOpenOnLogin] = useState(false);
    const [themeMode, setThemeMode] = useState<'system' | 'light' | 'dark'>('system');
    const [isThemeDropdownOpen, setIsThemeDropdownOpen] = useState(false);
    const [updateStatus, setUpdateStatus] = useState<'idle' | 'checking' | 'available' | 'uptodate' | 'error'>('idle');
    const [gpuInfo, setGpuInfo] = useState<{ name: string; vramGB: number; isNvidia: boolean; tier: string } | null>(null);
    const [audioFallbackActive, setAudioFallbackActive] = useState(false);
    const [showStealthMatrix, setShowStealthMatrix] = useState(false);
    const themeDropdownRef = React.useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (isOpen) setActiveTab(initialTab);
    }, [initialTab, isOpen]);

    // Close dropdown when clicking outside
    // Sync with global state changes
    useEffect(() => {
        if (window.electronAPI?.onUndetectableChanged) {
            const unsubscribe = window.electronAPI.onUndetectableChanged((newState: boolean) => {
                setIsUndetectable(newState);
            });
            return () => unsubscribe();
        }
    }, []);

    useEffect(() => {
        if (window.electronAPI?.onDisguiseChanged) {
            const unsubscribe = window.electronAPI.onDisguiseChanged((newMode) => {
                setDisguiseMode(newMode);
            });
            return () => unsubscribe();
        }
    }, []);

    useEffect(() => {
        if (window.electronAPI?.onAudioCaptureFallback) {
            const unsubscribe = window.electronAPI.onAudioCaptureFallback((data: { reason: string }) => {
                log.warn('Native audio fallback triggered:', data.reason);
                setAudioFallbackActive(true);
            });
            return () => unsubscribe();
        }
    }, []);

    useEffect(() => {
        const loadGpuInfo = async () => {
            if (window.electronAPI?.getGpuInfo) {
                const res = await window.electronAPI.getGpuInfo();
                if (res.success && res.info) setGpuInfo(res.info);
            }
        };
        loadGpuInfo();
    }, []);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (themeDropdownRef.current && !themeDropdownRef.current.contains(event.target as Node)) {
                setIsThemeDropdownOpen(false);
            }
        };

        if (isThemeDropdownOpen) {
            document.addEventListener('mousedown', handleClickOutside);
        }

        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
        };
    }, [isThemeDropdownOpen]);

    const [showTranscript, setShowTranscript] = useState(true);

    // Recognition Language
    const [recognitionLanguage, setRecognitionLanguage] = useState('');
    const [availableLanguages, setAvailableLanguages] = useState<Record<string, RecognitionLanguageOption>>({});
    const [languageOptions, setLanguageOptions] = useState<MediaDeviceInfo[]>([]);

    useEffect(() => {
        const loadLanguages = async () => {
            if (window.electronAPI?.getRecognitionLanguages) {
                const langs = await window.electronAPI.getRecognitionLanguages();
                setAvailableLanguages(langs);

                // Define the specific order and labels requested by user
                const desiredOrder = [
                    { key: 'english-india', label: 'English (India)' },
                    { key: 'english-us', label: 'English (United States)' },
                    { key: 'english-uk', label: 'English (United Kingdom)' },
                    { key: 'english-au', label: 'English (Australia)' },
                    { key: 'english-ca', label: 'English (Canada)' },
                ];

                // Create options list starting with Auto
                const options = [
                    {
                        deviceId: 'auto',
                        label: 'Auto (Recommended)',
                        kind: 'audioinput' as MediaDeviceKind,
                        groupId: '',
                        toJSON: () => ({})
                    }
                ];

                // Add the rest if they exist in backend response
                desiredOrder.forEach(({ key, label }) => {
                    if (langs[key]) {
                        options.push({
                            deviceId: key,
                            label: label, // Use requested label
                            kind: 'audioinput' as MediaDeviceKind,
                            groupId: '',
                            toJSON: () => ({})
                        });
                    }
                });

                setLanguageOptions(options);

                const settings = await window.electronAPI.getAppSettings();
                const stored = settings.recognitionLanguage;

                // If stored is 'auto' or not set, default to 'auto'
                if (!stored || stored === 'auto') {
                    setRecognitionLanguage('auto');
                    // We still need to set the actual backend language based on system locale
                    // But for UI, we show 'auto'
                    applyAutoLanguage(langs);
                } else if (langs[stored]) {
                    setRecognitionLanguage(stored);
                } else {
                    // Fallback if stored key no longer exists
                    setRecognitionLanguage('auto');
                    applyAutoLanguage(langs);
                }
            }
        };
        loadLanguages();
    }, []);

    const applyAutoLanguage = (langs: Record<string, RecognitionLanguageOption>) => {
        const systemLocale = navigator.language;
        let match = 'english-us';

        // Logic to find best match from available langs
        for (const [key, config] of Object.entries(langs)) {
            if (config.primary === systemLocale || config.alternates.includes(systemLocale)) {
                match = key;
                break;
            }
        }
        if (systemLocale === 'en-IN') match = 'english-india';

        // Send actual code to backend, but keep UI as 'auto' (handled by separating state if needed, 
        // but here 'recognitionLanguage' state tracks the dropdown value)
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


    // Sync settings shared by the launcher, settings, and overlay windows.
    useEffect(() => {
        window.electronAPI.getAppSettings().then((settings) => {
            setShowTranscript(settings.participantTranscriptVisible);
        }).catch((err: unknown) => log.error('Failed to load app settings:', err));
        return window.electronAPI.onAppSettingsChanged((settings) => {
            setShowTranscript(settings.participantTranscriptVisible);
            setRecognitionLanguage(settings.recognitionLanguage);
            setDiarizationMode(settings.diarizationMode);
        });
    }, []);

    // Theme Handlers
    const handleSetTheme = async (mode: 'system' | 'light' | 'dark') => {
        setThemeMode(mode);
        if (window.electronAPI?.setThemeMode) {
            await window.electronAPI.setThemeMode(mode);
        }
    };

    // Audio Settings
    const [inputDevices, setInputDevices] = useState<MediaDeviceInfo[]>([]);
    const [outputDevices, setOutputDevices] = useState<MediaDeviceInfo[]>([]);
    const [selectedInput, setSelectedInput] = useState('');
    const [selectedOutput, setSelectedOutput] = useState('');
    const [micLevel, setMicLevel] = useState(0);
    const [diarizationModelStatus, setDiarizationModelStatus] = useState<DiarizationModelStatus | null>(null);
    const [voiceProfile, setVoiceProfile] = useState<VoiceEnrollmentProfile | null>(null);
    const [voiceSampleCount, setVoiceSampleCount] = useState(0);
    const [voiceSetupBusy, setVoiceSetupBusy] = useState(false);
    const [voiceSetupError, setVoiceSetupError] = useState('');
    const [diarizationMode, setDiarizationMode] = useState<DiarizationMode>('cloud');

    // STT Provider settings
    const [sttProvider, setSttProvider] = useState<'groq' | 'openai' | 'deepgram' | 'elevenlabs' | 'azure' | 'ibmwatson' | 'local-native'>('deepgram');
    const [groqSttModel, setGroqSttModel] = useState('whisper-large-v3-turbo');

    const [sttGroqKey, setSttGroqKey] = useState('');
    const [sttOpenaiKey, setSttOpenaiKey] = useState('');
    const [sttDeepgramKey, setSttDeepgramKey] = useState('');
    const [sttElevenLabsKey, setSttElevenLabsKey] = useState('');
    const [sttAzureKey, setSttAzureKey] = useState('');
    const [sttAzureRegion, setSttAzureRegion] = useState('eastus');
    const [sttIbmKey, setSttIbmKey] = useState('');
    const [sttTestStatus, setSttTestStatus] = useState<'idle' | 'testing' | 'success' | 'error'>('idle');
    const [sttTestError, setSttTestError] = useState('');
    const [sttSaving, setSttSaving] = useState(false);
    const [sttSaved, setSttSaved] = useState(false);
    const [hasStoredSttGroqKey, setHasStoredSttGroqKey] = useState(false);
    const [hasStoredSttOpenaiKey, setHasStoredSttOpenaiKey] = useState(false);
    const [hasStoredDeepgramKey, setHasStoredDeepgramKey] = useState(false);
    const [hasStoredElevenLabsKey, setHasStoredElevenLabsKey] = useState(false);
    const [hasStoredAzureKey, setHasStoredAzureKey] = useState(false);
    const [hasStoredIbmWatsonKey, setHasStoredIbmWatsonKey] = useState(false);
    const [isSttDropdownOpen, setIsSttDropdownOpen] = useState(false);
    const sttDropdownRef = React.useRef<HTMLDivElement>(null);

    // Close STT dropdown when clicking outside
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (sttDropdownRef.current && !sttDropdownRef.current.contains(event.target as Node)) {
                setIsSttDropdownOpen(false);
            }
        };
        if (isSttDropdownOpen) {
            document.addEventListener('mousedown', handleClickOutside);
        }
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [isSttDropdownOpen]);

    // Load STT settings on mount
    useEffect(() => {
        const loadSttSettings = async () => {
            try {
                const creds = await window.electronAPI?.getStoredCredentials?.();
                if (creds) {
                    setSttProvider((creds.sttProvider || 'deepgram') as typeof sttProvider);
                    if (creds.groqSttModel) setGroqSttModel(creds.groqSttModel);
                    setHasStoredSttGroqKey(creds.hasSttGroqKey);
                    setHasStoredSttOpenaiKey(creds.hasSttOpenaiKey);
                    setHasStoredDeepgramKey(creds.hasDeepgramKey);
                    setHasStoredElevenLabsKey(creds.hasElevenLabsKey);
                    setHasStoredAzureKey(creds.hasAzureKey);
                    if (creds.azureRegion) setSttAzureRegion(creds.azureRegion);
                    setHasStoredIbmWatsonKey(creds.hasIbmWatsonKey);
                }
            } catch (e) {
                log.error('Failed to load STT settings:', e);
            }
        };
        if (isOpen) loadSttSettings();
    }, [isOpen]);

    useEffect(() => {
        if (!isOpen || activeTab !== 'audio') return;
        Promise.all([
            window.electronAPI.getAppSettings(),
            window.electronAPI.getDiarizationModelStatus(),
            window.electronAPI.getVoiceEnrollmentProfile(),
        ]).then(([settings, modelStatus, profile]) => {
            setDiarizationMode(settings.diarizationMode);
            setDiarizationModelStatus(modelStatus);
            setVoiceProfile(profile);
        }).catch((error) => {
            setVoiceSetupError(error instanceof Error ? error.message : String(error));
        });
    }, [isOpen, activeTab]);

    const downloadSpeakerModels = async () => {
        setVoiceSetupBusy(true);
        setVoiceSetupError('');
        try {
            const result = await window.electronAPI.downloadDiarizationModel();
            if (!result.success) throw new Error(result.error || 'Model download failed.');
            setDiarizationModelStatus(result.status ?? null);
        } catch (error) {
            setVoiceSetupError(error instanceof Error ? error.message : String(error));
        } finally {
            setVoiceSetupBusy(false);
        }
    };

    const recordVoiceSample = async () => {
        setVoiceSetupBusy(true);
        setVoiceSetupError('');
        try {
            const result = await window.electronAPI.captureVoiceEnrollmentSample(
                selectedInput || undefined,
                VOICE_ENROLLMENT_SAMPLE_DURATION_SECONDS * 1000,
            );
            if (!result.success) throw new Error(result.error || 'Voice sample failed.');
            setVoiceSampleCount(result.sampleCount || 0);
        } catch (error) {
            setVoiceSetupError(error instanceof Error ? error.message : String(error));
        } finally {
            setVoiceSetupBusy(false);
        }
    };

    const completeVoiceEnrollment = async () => {
        setVoiceSetupBusy(true);
        setVoiceSetupError('');
        try {
            const result = await window.electronAPI.completeVoiceEnrollment('My voice');
            if (!result.success || !result.profile) throw new Error(result.error || 'Voice enrollment failed.');
            setVoiceProfile(result.profile);
            setVoiceSampleCount(0);
        } catch (error) {
            setVoiceSetupError(error instanceof Error ? error.message : String(error));
        } finally {
            setVoiceSetupBusy(false);
        }
    };

    const resetVoiceEnrollment = async () => {
        setVoiceSetupBusy(true);
        setVoiceSetupError('');
        try {
            const result = await window.electronAPI.resetVoiceEnrollment();
            if (!result.success) throw new Error(result.error || 'Could not reset voice enrollment.');
            setVoiceProfile(null);
            setVoiceSampleCount(0);
        } catch (error) {
            setVoiceSetupError(error instanceof Error ? error.message : String(error));
        } finally {
            setVoiceSetupBusy(false);
        }
    };

    const selectDiarizationMode = async (mode: DiarizationMode) => {
        setDiarizationMode(mode);
        await window.electronAPI.updateAppSettings({ diarizationMode: mode });
    };

    const handleSttProviderChange = async (provider: 'groq' | 'openai' | 'deepgram' | 'elevenlabs' | 'azure' | 'ibmwatson' | 'local-native') => {
        setSttProvider(provider);
        setIsSttDropdownOpen(false);
        setSttTestStatus('idle');
        setSttTestError('');
        try {
            await window.electronAPI?.setSttProvider?.(provider);
        } catch (e) {
            log.error('Failed to set STT provider:', e);
        }
    };

    const handleSttKeySubmit = async (provider: 'groq' | 'openai' | 'deepgram' | 'elevenlabs' | 'azure' | 'ibmwatson', key: string) => {
        if (!key.trim()) return;
        setSttSaving(true);
        try {
            if (provider === 'groq') {
                await window.electronAPI?.setGroqSttApiKey?.(key.trim());
            } else if (provider === 'openai') {
                await window.electronAPI?.setOpenAiSttApiKey?.(key.trim());
            } else if (provider === 'elevenlabs') {
                await window.electronAPI?.setElevenLabsApiKey?.(key.trim());
            } else if (provider === 'azure') {
                await window.electronAPI?.setAzureApiKey?.(key.trim());
            } else if (provider === 'ibmwatson') {
                await window.electronAPI?.setIbmWatsonApiKey?.(key.trim());
            } else {
                await window.electronAPI?.setDeepgramApiKey?.(key.trim());
            }
            if (provider === 'groq') setHasStoredSttGroqKey(true);
            else if (provider === 'openai') setHasStoredSttOpenaiKey(true);
            else if (provider === 'elevenlabs') setHasStoredElevenLabsKey(true);
            else if (provider === 'azure') setHasStoredAzureKey(true);
            else if (provider === 'ibmwatson') setHasStoredIbmWatsonKey(true);
            else setHasStoredDeepgramKey(true);

            setSttSaved(true);
            setTimeout(() => setSttSaved(false), 2000);
        } catch (e) {
            log.error(`Failed to save ${provider} STT key:`, e);
        } finally {
            setSttSaving(false);
        }
    };

    const handleTestSttConnection = async () => {
        if (sttProvider === 'local-native') return;
        const keyMap: Record<string, string> = {
            groq: sttGroqKey, openai: sttOpenaiKey, deepgram: sttDeepgramKey,
            elevenlabs: sttElevenLabsKey, azure: sttAzureKey, ibmwatson: sttIbmKey,
        };
        const keyToTest = keyMap[sttProvider] || '';
        if (!keyToTest.trim()) {
            setSttTestStatus('error');
            setSttTestError('Please enter an API key first');
            return;
        }

        setSttTestStatus('testing');
        setSttTestError('');
        try {
            const result = await window.electronAPI?.testSttConnection?.(
                sttProvider,
                keyToTest.trim(),
                sttProvider === 'azure' ? sttAzureRegion : undefined
            );
            if (result?.success) {
                setSttTestStatus('success');
                setTimeout(() => setSttTestStatus('idle'), 3000);
            } else {
                setSttTestStatus('error');
                setSttTestError(result?.error || 'Connection failed');
            }
        } catch (e: unknown) {
            setSttTestStatus('error');
            setSttTestError(e instanceof Error ? e.message : 'Test failed');
        }
    };


    // Load stored credentials on mount

    const handleCheckForUpdates = async () => {
        if (updateStatus === 'checking') return;
        setUpdateStatus('checking');
        try {
            await window.electronAPI.checkForUpdates();
        } catch (error) {
            log.error("Failed to check for updates:", error);
            setUpdateStatus('error');
            setTimeout(() => setUpdateStatus('idle'), 3000);
        }
    };

    useEffect(() => {
        if (!isOpen) return;

        const unsubs = [
            window.electronAPI.onUpdateChecking(() => {
                setUpdateStatus('checking');
            }),
            window.electronAPI.onUpdateAvailable(() => {
                setUpdateStatus('available');
                // Don't close settings - let user see the button change to "Update Available"
            }),
            window.electronAPI.onUpdateNotAvailable(() => {
                setUpdateStatus('uptodate');
                setTimeout(() => setUpdateStatus('idle'), 3000);
            }),
            window.electronAPI.onUpdateError((err) => {
                log.error('Update error:', err);
                setUpdateStatus('error');
                setTimeout(() => setUpdateStatus('idle'), 3000);
            })
        ];

        return () => unsubs.forEach(unsub => unsub());
    }, [isOpen, onClose]);

    useEffect(() => {
        if (isOpen) {
            // Load detectable status
            if (window.electronAPI?.getUndetectable) {
                window.electronAPI.getUndetectable().then(setIsUndetectable);
            }
            if (window.electronAPI?.getOpenAtLogin) {
                window.electronAPI.getOpenAtLogin().then(setOpenOnLogin);
            }
            if (window.electronAPI?.getThemeMode) {
                window.electronAPI.getThemeMode().then(({ mode }) => setThemeMode(mode));
            }

            // Load settings
            const loadDevices = async () => {
                try {
                    const [inputs, outputs, settings] = await Promise.all([
                        window.electronAPI?.getInputDevices() || Promise.resolve([]),
                        window.electronAPI?.getOutputDevices() || Promise.resolve([]),
                        window.electronAPI.getAppSettings(),
                    ]);

                    // Map to shape compatible with CustomSelect (which expects MediaDeviceInfo-like objects)
                    const formatDevices = (devs: Array<{ id: string; name: string }>) => devs.map(d => ({
                        deviceId: d.id,
                        label: d.name,
                        kind: 'audioinput' as MediaDeviceKind,
                        groupId: '',
                        toJSON: () => d
                    }));

                    setInputDevices(formatDevices(inputs));
                    setOutputDevices(formatDevices(outputs));

                    // Load saved preferences
                    const savedInput = settings.preferredInputDeviceId;
                    const savedOutput = settings.preferredOutputDeviceId;

                    if (savedInput && inputs.find((d) => d.id === savedInput)) {
                        setSelectedInput(savedInput);
                    } else if (inputs.length > 0 && !selectedInput) {
                        setSelectedInput(inputs[0].id);
                    }

                    if (savedOutput && outputs.find((d) => d.id === savedOutput)) {
                        setSelectedOutput(savedOutput);
                    } else if (outputs.length > 0 && !selectedOutput) {
                        setSelectedOutput(outputs[0].id);
                    }
                } catch (e) {
                    log.error("Error loading native devices:", e);
                }
            };
            loadDevices();

        }
    }, [isOpen, selectedInput, selectedOutput]); // Re-run if isOpen changes, or if selected devices are cleared

    // Effect for real-time audio level monitoring via native IPC
    useEffect(() => {
        let mounted = true;
        let removeAudioLevelListener: (() => void) | null = null;

        if (isOpen && activeTab === 'audio') {
            const startNativeAudioTest = async () => {
                try {
                    await window.electronAPI?.startAudioTest?.(selectedInput || undefined);
                    log.info("Started native audio test");
                } catch (e) {
                    log.error("Failed to start native audio test:", e);
                }
            };

            const handleAudioLevel = (level: number) => {
                if (mounted) {
                    // level is 0-1 from main process, scale to 0-100
                    setMicLevel(level * 100);
                }
            };

            startNativeAudioTest();
            removeAudioLevelListener = window.electronAPI?.onAudioLevel?.(handleAudioLevel) ?? null;

            return () => {
                mounted = false;
                removeAudioLevelListener?.();
                window.electronAPI?.stopAudioTest?.();
                setMicLevel(0);
            };
        }
    }, [isOpen, activeTab, selectedInput]);

    return (
        <AnimatePresence>
            {isOpen && (
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.2 }}
                    className="fixed inset-0 z-50 bg-[var(--bg-overlay)] backdrop-blur-md flex items-center justify-center p-8"
                >
                    <motion.div
                        initial={{ scale: 0.95, opacity: 0, y: 10 }}
                        animate={{ scale: 1, opacity: 1, y: 0 }}
                        exit={{ scale: 0.95, opacity: 0, y: 10 }}
                        transition={{ type: "spring", stiffness: 350, damping: 25 }}
                        className="bg-[var(--bg-glass)] w-full max-w-5xl h-[85vh] rounded-3xl border border-border-subtle shadow-[var(--shadow-premium)] flex overflow-hidden backdrop-blur-3xl"
                    >
                        {/* Dedicated Sidebar */}
                        <div className="w-64 bg-[var(--bg-sidebar-alpha)] border-r border-border-subtle flex flex-col backdrop-blur-2xl">
                            <div className="p-8 border-b border-border-subtle flex items-center justify-between gap-4">
                                <h2 className="text-xl font-bold text-text-primary tracking-tight flex items-center gap-2">
                                    <Settings size={20} className="text-text-secondary" />
                                    Settings
                                </h2>
                                <div className="flex items-center gap-1.5">
                                    <button
                                        onClick={() => window.electronAPI?.minimizeCurrentWindow?.()}
                                        className="p-2 rounded-lg text-text-tertiary hover:text-text-primary hover:bg-white/5 transition-colors"
                                        title="Minimize"
                                    >
                                        <Minus size={14} />
                                    </button>
                                    <button
                                        onClick={onClose}
                                        className="p-2 rounded-lg text-text-tertiary hover:text-red-400 hover:bg-red-500/10 transition-colors"
                                        title="Close Settings"
                                    >
                                        <X size={14} />
                                    </button>
                                </div>
                            </div>
                            <div className="flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar">
                                <div className="space-y-1">
                                    <label className="text-[9px] font-black text-text-tertiary uppercase tracking-[0.2em] px-3 mb-2 block opacity-40">System Core</label>
                                    <button
                                        onClick={() => setActiveTab('general')}
                                        className={`w-full text-left px-3 py-2.5 rounded-xl text-[11px] font-bold uppercase tracking-widest transition-all flex items-center gap-3 ${activeTab === 'general' ? 'bg-white text-black shadow-2xl scale-105 z-10' : 'text-text-tertiary hover:text-text-primary hover:bg-white/5'}`}
                                    >
                                        <Monitor size={14} /> Appearance
                                    </button>
                                    <button
                                        onClick={() => setActiveTab('ai-providers')}
                                        className={`w-full text-left px-3 py-2.5 rounded-xl text-[11px] font-bold uppercase tracking-widest transition-all flex items-center gap-3 ${activeTab === 'ai-providers' ? 'bg-white text-black shadow-2xl scale-105 z-10' : 'text-text-tertiary hover:text-text-primary hover:bg-white/5'}`}
                                    >
                                        <FlaskConical size={14} /> Intelligence
                                    </button>
                                    <button
                                        onClick={() => setActiveTab('providers')}
                                        className={`w-full text-left px-3 py-2.5 rounded-xl text-[11px] font-bold uppercase tracking-widest transition-all flex items-center gap-3 ${activeTab === 'providers' ? 'bg-white text-black shadow-2xl scale-105 z-10' : 'text-text-tertiary hover:text-text-primary hover:bg-white/5'}`}
                                    >
                                        <Ghost size={14} /> Model Routing
                                    </button>
                                </div>

                                <div className="space-y-1">
                                    <label className="text-[9px] font-black text-text-tertiary uppercase tracking-[0.2em] px-3 mb-2 block opacity-40">Active Context</label>
                                    <button
                                        onClick={() => setActiveTab('interview')}
                                        className={`w-full text-left px-3 py-2.5 rounded-xl text-[11px] font-bold uppercase tracking-widest transition-all flex items-center gap-3 ${activeTab === 'interview' ? 'bg-white text-black shadow-2xl scale-105 z-10' : 'text-text-tertiary hover:text-text-primary hover:bg-white/5'}`}
                                    >
                                        <Briefcase size={14} /> Interviews
                                    </button>
                                    <button
                                        onClick={() => setActiveTab('meeting')}
                                        className={`w-full text-left px-3 py-2.5 rounded-xl text-[11px] font-bold uppercase tracking-widest transition-all flex items-center gap-3 ${activeTab === 'meeting' ? 'bg-white text-black shadow-2xl scale-105 z-10' : 'text-text-tertiary hover:text-text-primary hover:bg-white/5'}`}
                                    >
                                        <ClipboardList size={14} /> Meetings
                                    </button>
                                </div>

                                <div className="space-y-1">
                                    <label className="text-[9px] font-black text-text-tertiary uppercase tracking-[0.2em] px-3 mb-2 block opacity-40">Hardware</label>
                                    <button
                                        onClick={() => setActiveTab('audio')}
                                        className={`w-full text-left px-3 py-2.5 rounded-xl text-[11px] font-bold uppercase tracking-widest transition-all flex items-center gap-3 ${activeTab === 'audio' ? 'bg-white text-black shadow-2xl scale-105 z-10' : 'text-text-tertiary hover:text-text-primary hover:bg-white/5'}`}
                                    >
                                        <Mic size={14} /> Audio I/O
                                    </button>
                                    <button
                                        onClick={() => setActiveTab('keybinds')}
                                        className={`w-full text-left px-3 py-2.5 rounded-xl text-[11px] font-bold uppercase tracking-widest transition-all flex items-center gap-3 ${activeTab === 'keybinds' ? 'bg-white text-black shadow-2xl scale-105 z-10' : 'text-text-tertiary hover:text-text-primary hover:bg-white/5'}`}
                                    >
                                        <Keyboard size={14} /> Controls
                                    </button>
                                    <button
                                        onClick={() => setActiveTab('about')}
                                        className={`w-full text-left px-3 py-2.5 rounded-xl text-[11px] font-bold uppercase tracking-widest transition-all flex items-center gap-3 ${activeTab === 'about' ? 'bg-white text-black shadow-2xl scale-105 z-10' : 'text-text-tertiary hover:text-text-primary hover:bg-white/5'}`}
                                    >
                                        <Info size={14} /> System Info
                                    </button>
                                    <div className="pt-4 mt-4 border-t border-border-subtle mx-2 px-2">
                                        <div className="text-[10px] font-bold text-text-tertiary uppercase tracking-widest mb-2 opacity-50">Stealth Sync</div>
                                        <button
                                            onClick={() => setActiveTab('remote-sync')}
                                            className={`w-full text-left px-3 py-2.5 rounded-xl text-[11px] font-bold uppercase tracking-widest transition-all flex items-center gap-3 ${activeTab === 'remote-sync' ? 'bg-white text-black shadow-2xl scale-105 z-10' : 'text-text-tertiary hover:text-text-primary hover:bg-white/5'}`}
                                        >
                                            <Monitor size={14} /> Remote Display
                                        </button>
                                    </div>
                                </div>
                            </div>

                            <div className="p-6 border-t border-border-subtle bg-bg-sidebar-alpha">
                                <div className="flex items-center gap-3 px-2">
                                    <div className="w-9 h-9 rounded-xl bg-bg-item-surface border border-border-subtle flex items-center justify-center p-1.5 shadow-sm">
                                        <img src={icon} alt="Logo" className="w-full h-full object-contain" />
                                    </div>
                                    <div className="flex-1 overflow-hidden">
                                        <p className="text-xs font-bold text-text-primary truncate">Ghost Writer</p>
                                        <p className="text-[10px] text-text-tertiary truncate">{`v${APP_VERSION} Official`}</p>
                                    </div>
                                    <button onClick={onClose} className="text-text-tertiary hover:text-text-primary transition-colors">
                                        <LogOut size={16} className="rotate-180" />
                                    </button>
                                </div>
                            </div>
                        </div>

                        {/* Main Content Area */}
                        <div className="flex-1 overflow-y-auto bg-transparent relative custom-scrollbar p-10">
                            <div className="max-w-4xl mx-auto min-h-full">
                                {activeTab === 'general' && (
                                    <div className="space-y-6 animated fadeIn">
                                        <div className="space-y-3.5">
                                            {/* UndetectableToggle */}
                                            <div className="flex flex-col gap-3.5 bg-[var(--bg-card-alpha)] backdrop-blur-xl rounded-xl p-5 border border-border-subtle transition-all overflow-hidden">
                                                <div className={`flex items-center justify-between transition-all ${isUndetectable ? 'shadow-lg shadow-blue-500/10' : ''}`}>
                                                    <div className="flex flex-col gap-1">
                                                        <div className="flex items-center gap-2">
                                                            {isUndetectable ? (
                                                                <svg
                                                                    width="18"
                                                                    height="18"
                                                                    viewBox="0 0 24 24"
                                                                    fill="none"
                                                                    stroke="currentColor"
                                                                    strokeWidth="2"
                                                                    strokeLinecap="round"
                                                                    strokeLinejoin="round"
                                                                    className="text-text-primary"
                                                                >
                                                                    <path d="M12 2a8 8 0 0 0-8 8v12l3-3 2.5 2.5L12 19l2.5 2.5L17 19l3 3V10a8 8 0 0 0-8-8z" fill="currentColor" stroke="currentColor" />
                                                                    <path d="M9 10h.01" stroke="var(--bg-item-surface)" strokeWidth="2.5" />
                                                                    <path d="M15 10h.01" stroke="var(--bg-item-surface)" strokeWidth="2.5" />
                                                                </svg>
                                                            ) : (
                                                                <Ghost size={18} className="text-text-primary" />
                                                            )}
                                                            <h3 className="text-lg font-bold text-text-primary">{isUndetectable ? 'Ghost Mode' : 'Visible Mode'}</h3>
                                                        </div>
                                                        <p className="text-xs text-text-secondary">
                                                            {isUndetectable
                                                                ? 'Content protection and process disguise are active.'
                                                                : 'Ghost Writer is visible to screen-sharing and recordings.'}
                                                            <button
                                                                onClick={() => setShowStealthMatrix(!showStealthMatrix)}
                                                                className="ml-2 text-blue-400 hover:underline inline-flex items-center gap-1"
                                                            >
                                                                {showStealthMatrix ? 'Hide Details' : 'View Support Matrix'}
                                                            </button>
                                                        </p>
                                                    </div>
                                                    <div
                                                        onClick={() => {
                                                            const newState = !isUndetectable;
                                                            setIsUndetectable(newState);
                                                            window.electronAPI?.setUndetectable(newState);
                                                            // Analytics: Undetectable Mode Toggle
                                                            analytics.trackModeSelected(newState ? 'undetectable' : 'overlay');
                                                        }}
                                                        className={`w-11 h-6 rounded-full relative cursor-pointer transition-colors ${isUndetectable ? 'bg-accent-primary' : 'bg-bg-toggle-switch border border-border-muted'}`}
                                                    >
                                                        <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${isUndetectable ? 'translate-x-5' : 'translate-x-0'}`} />
                                                    </div>
                                                </div>

                                                <AnimatePresence>
                                                    {showStealthMatrix && (
                                                        <motion.div
                                                            initial={{ height: 0, opacity: 0 }}
                                                            animate={{ height: 'auto', opacity: 1 }}
                                                            exit={{ height: 0, opacity: 0 }}
                                                            className="border-t border-border-subtle pt-4 mt-2 overflow-hidden"
                                                        >
                                                            <div className="space-y-4">
                                                                <div className="p-3 bg-amber-500/5 border border-amber-500/20 rounded-lg flex gap-3 items-start">
                                                                    <Info size={16} className="text-amber-500 mt-0.5 shrink-0" />
                                                                    <p className="text-[11px] text-amber-200/80 leading-relaxed">
                                                                        <strong>Experimental:</strong> Ghost Writer can enable content protection and disguise settings, but real capture behavior still depends on the operating system, the conferencing app, and whether you share a window or the full screen. Validate your own setup before relying on it.
                                                                    </p>
                                                                </div>

                                                                <div className="grid grid-cols-2 gap-4">
                                                                    <div className="space-y-2">
                                                                        <h4 className="text-[10px] font-black uppercase tracking-widest text-text-tertiary">Validation Status</h4>
                                                                        <div className="space-y-1.5">
                                                                            {[
                                                                                { name: 'Window capture protection', status: 'App-dependent' },
                                                                                { name: 'Full-screen sharing', status: 'Needs manual verification' },
                                                                                { name: 'Screenshots / recording', status: 'OS-dependent' },
                                                                                { name: 'Process disguise', status: 'Cosmetic only' }
                                                                            ].map((item) => (
                                                                                <div key={item.name} className="flex items-center justify-between text-[11px] gap-3">
                                                                                    <span className="text-text-secondary">{item.name}</span>
                                                                                    <span className="text-amber-300 font-bold text-right">{item.status}</span>
                                                                                </div>
                                                                            ))}
                                                                        </div>
                                                                    </div>
                                                                    <div className="space-y-2">
                                                                        <h4 className="text-[10px] font-black uppercase tracking-widest text-text-tertiary">What We Actually Do</h4>
                                                                        <div className="space-y-1.5">
                                                                            <div className="flex items-center justify-between text-[11px]">
                                                                                <span className="text-text-secondary">Content protection flag</span>
                                                                                <span className="text-text-primary font-bold">{isUndetectable ? 'Enabled' : 'Disabled'}</span>
                                                                            </div>
                                                                            <div className="flex items-center justify-between text-[11px]">
                                                                                <span className="text-text-secondary">Tray / launcher visibility</span>
                                                                                <span className="text-text-primary font-bold">{isUndetectable ? 'Reduced' : 'Normal'}</span>
                                                                            </div>
                                                                            <div className="flex items-center justify-between text-[11px]">
                                                                                <span className="text-text-secondary">Capture outcome guarantee</span>
                                                                                <span className="text-amber-300 font-bold">Not guaranteed</span>
                                                                            </div>
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        </motion.div>
                                                    )}
                                                </AnimatePresence>
                                            </div>

                                            <div>
                                                <h3 className="text-lg font-bold text-text-primary mb-1">General settings</h3>
                                                <p className="text-xs text-text-secondary mb-2">Customize how Ghost Writer works for you</p>

                                                <div className="space-y-4">
                                                    {/* Open at Login */}
                                                    <div className="flex items-center justify-between">
                                                        <div className="flex items-center gap-4">
                                                            <div className="w-10 h-10 bg-[var(--bg-card-alpha)] backdrop-blur-lg rounded-lg border border-border-subtle flex items-center justify-center text-text-tertiary">
                                                                <Power size={20} />
                                                            </div>
                                                            <div>
                                                                <h3 className="text-sm font-bold text-text-primary">Open Ghost Writer when you log in</h3>
                                                                <p className="text-xs text-text-secondary mt-0.5">Ghost Writer will open automatically when you log in to your computer</p>
                                                            </div>
                                                        </div>
                                                        <div
                                                            onClick={() => {
                                                                const newState = !openOnLogin;
                                                                setOpenOnLogin(newState);
                                                                window.electronAPI?.setOpenAtLogin(newState);
                                                            }}
                                                            className={`w-11 h-6 rounded-full relative cursor-pointer transition-colors ${openOnLogin ? 'bg-accent-primary' : 'bg-bg-toggle-switch border border-border-muted'}`}
                                                        >
                                                            <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${openOnLogin ? 'translate-x-5' : 'translate-x-0'}`} />
                                                        </div>
                                                    </div>

                                                    {/* Other-participant transcript */}
                                                    <div className="flex items-center justify-between">
                                                        <div className="flex items-center gap-4">
                                                            <div className="w-10 h-10 bg-[var(--bg-card-alpha)] backdrop-blur-lg rounded-lg border border-border-subtle flex items-center justify-center text-text-tertiary">
                                                                <MessageSquare size={20} />
                                                            </div>
                                                            <div>
                                                                <h3 className="text-sm font-bold text-text-primary">Participant transcript</h3>
                                                                <p className="text-xs text-text-secondary mt-0.5">Show real-time transcription of other meeting participants</p>
                                                            </div>
                                                        </div>
                                                        <div
                                                            onClick={() => {
                                                                const newState = !showTranscript;
                                                                setShowTranscript(newState);
                                                                void window.electronAPI.updateAppSettings({
                                                                    participantTranscriptVisible: newState,
                                                                });
                                                            }}
                                                            className={`w-11 h-6 rounded-full relative cursor-pointer transition-colors ${showTranscript ? 'bg-accent-primary' : 'bg-bg-toggle-switch border border-border-muted'}`}
                                                        >
                                                            <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${showTranscript ? 'translate-x-5' : 'translate-x-0'}`} />
                                                        </div>
                                                    </div>


                                                    {/* Theme */}
                                                    <div className="flex items-center justify-between">
                                                        <div className="flex items-center gap-4">
                                                            <div className="w-10 h-10 bg-[var(--bg-card-alpha)] backdrop-blur-lg rounded-lg border border-border-subtle flex items-center justify-center text-text-tertiary">
                                                                <Palette size={20} />
                                                            </div>
                                                            <div>
                                                                <h3 className="text-sm font-bold text-text-primary">Theme</h3>
                                                                <p className="text-xs text-text-secondary mt-0.5">Customize how Ghost Writer looks on your device</p>
                                                            </div>
                                                        </div>

                                                        <div className="relative" ref={themeDropdownRef}>
                                                            <button
                                                                onClick={() => setIsThemeDropdownOpen(!isThemeDropdownOpen)}
                                                                className="bg-bg-component hover:bg-bg-elevated border border-border-subtle text-text-primary px-3 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-2 min-w-[100px] justify-between"
                                                            >
                                                                <div className="flex items-center gap-2 overflow-hidden">
                                                                    <span className="text-text-secondary shrink-0">
                                                                        {themeMode === 'system' && <Monitor size={14} />}
                                                                        {themeMode === 'light' && <Sun size={14} />}
                                                                        {themeMode === 'dark' && <Moon size={14} />}
                                                                    </span>
                                                                    <span className="capitalize text-ellipsis overflow-hidden whitespace-nowrap">{themeMode}</span>
                                                                </div>
                                                                <ChevronDown size={12} className={`shrink-0 transition-transform ${isThemeDropdownOpen ? 'rotate-180' : ''}`} />
                                                            </button>

                                                            {/* Dropdown Menu */}
                                                            {isThemeDropdownOpen && (
                                                                <div className="absolute right-0 top-full mt-1 w-full bg-bg-elevated border border-border-subtle rounded-lg shadow-xl overflow-hidden z-20 p-1 animated fadeIn select-none">
                                                                    {([
                                                                        { mode: 'system', label: 'System', icon: <Monitor size={14} /> },
                                                                        { mode: 'light', label: 'Light', icon: <Sun size={14} /> },
                                                                        { mode: 'dark', label: 'Dark', icon: <Moon size={14} /> }
                                                                    ] as const).map((option) => (
                                                                        <button
                                                                            key={option.mode}
                                                                            onClick={() => {
                                                                                handleSetTheme(option.mode);
                                                                                setIsThemeDropdownOpen(false);
                                                                            }}
                                                                            className={`w-full text-left px-2 py-1.5 rounded-md text-xs flex items-center gap-2 transition-colors ${themeMode === option.mode ? 'text-text-primary bg-bg-item-active/50' : 'text-text-secondary hover:bg-bg-input hover:text-text-primary'}`}
                                                                        >
                                                                            <span className={themeMode === option.mode ? 'text-text-primary' : 'text-text-secondary group-hover:text-text-primary'}>{option.icon}</span>
                                                                            <span className="font-medium">{option.label}</span>
                                                                        </button>
                                                                    ))}
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>

                                                    {/* Version */}
                                                    <div className="flex items-start justify-between gap-4">
                                                        <div className="flex items-start gap-4">
                                                            <div className="w-10 h-10 bg-[var(--bg-card-alpha)] backdrop-blur-lg rounded-lg border border-border-subtle flex items-center justify-center text-text-tertiary shrink-0">
                                                                <BadgeCheck size={20} />
                                                            </div>
                                                            <div>
                                                                <h3 className="text-sm font-bold text-text-primary">Version</h3>
                                                                <p className="text-xs text-text-secondary mt-0.5">
                                                                    {`You are currently using Ghost Writer version ${APP_VERSION}.`}
                                                                </p>
                                                            </div>
                                                        </div>
                                                        <button
                                                            onClick={async () => {
                                                                if (updateStatus === 'available') {
                                                                    try {
                                                                        await window.electronAPI.downloadUpdate();
                                                                        onClose(); // Close settings to show the banner
                                                                    } catch (err) {
                                                                        log.error("Failed to start download:", err);
                                                                    }
                                                                } else {
                                                                    handleCheckForUpdates();
                                                                }
                                                            }}
                                                            disabled={updateStatus === 'checking'}
                                                            className={`px-5 py-2 rounded-lg text-[13px] font-bold transition-all flex items-center gap-2 shrink-0 ${updateStatus === 'checking' ? 'bg-bg-input text-text-tertiary cursor-wait' :
                                                                updateStatus === 'available' ? 'bg-accent-primary text-bg-primary hover:bg-accent-secondary shadow-lg shadow-blue-500/20' :
                                                                    updateStatus === 'uptodate' ? 'bg-green-500/10 text-green-400 border border-green-500/20' :
                                                                        updateStatus === 'error' ? 'bg-red-500/10 text-red-400 border border-red-500/20' :
                                                                            'bg-bg-component hover:bg-bg-input text-text-primary'
                                                                }`}
                                                        >
                                                            {updateStatus === 'checking' ? (
                                                                <>
                                                                    <RefreshCw size={14} className="animate-spin" />
                                                                    Checking...
                                                                </>
                                                            ) : updateStatus === 'available' ? (
                                                                <>
                                                                    <ArrowDown size={14} />
                                                                    Update Available
                                                                </>
                                                            ) : updateStatus === 'uptodate' ? (
                                                                <>
                                                                    <Check size={14} />
                                                                    Up to date
                                                                </>
                                                            ) : updateStatus === 'error' ? (
                                                                <>
                                                                    <X size={14} />
                                                                    Error
                                                                </>
                                                            ) : (
                                                                <>
                                                                    <RefreshCw size={14} />
                                                                    Check for updates
                                                                </>
                                                            )}
                                                        </button>
                                                    </div>

                                                </div>
                                            </div>

                                        </div>

                                        <GeneralSettings embedded hideGoogleServiceAccount />

                                        {/* Process Disguise */}
                                        {/* Process Disguise */}
                                        <div className="bg-[var(--bg-card-alpha)] backdrop-blur-xl rounded-xl p-5 border border-border-subtle">
                                            <div className="flex flex-col gap-1 mb-3">
                                                <div className="flex items-center gap-2">
                                                    <h3 className="text-lg font-bold text-text-primary">Process Disguise</h3>
                                                </div>
                                                <p className="text-xs text-text-secondary">
                                                    Disguise Ghost Writer as another application to prevent detection during screen sharing.
                                                    <span className="block mt-1 text-text-tertiary">
                                                        Select a disguise to be automatically applied when Undetectable mode is on.
                                                    </span>
                                                </p>
                                            </div>

                                            <div className="grid grid-cols-2 gap-3">
                                                {([
                                                    { id: 'none', label: 'None (Default)', icon: <Layout size={14} /> },
                                                    { id: 'terminal', label: 'Terminal', icon: <Terminal size={14} /> },
                                                    { id: 'settings', label: 'System Settings', icon: <Settings size={14} /> },
                                                    { id: 'activity', label: 'Activity Monitor', icon: <Activity size={14} /> }
                                                ] as const).map((option) => (
                                                    <button
                                                        key={option.id}
                                                        onClick={() => {
                                                            setDisguiseMode(option.id);
                                                            window.electronAPI?.setDisguise(option.id);
                                                            // Analytics
                                                            analytics.trackModeSelected(`disguise_${option.id}`);
                                                        }}
                                                        className={`p-3 rounded-lg border text-left flex items-center gap-3 transition-all ${disguiseMode === option.id
                                                            ? 'bg-accent-primary/10 border-accent-primary/30 text-text-primary'
                                                            : 'bg-bg-input border-border-subtle text-text-secondary hover:text-text-primary hover:bg-[var(--bg-card-alpha)]'
                                                            }`}
                                                    >
                                                        <div className={`w-8 h-8 rounded-md flex items-center justify-center shrink-0 ${disguiseMode === option.id ? 'bg-accent-primary/10 text-accent-primary' : 'bg-bg-input backdrop-blur-sm text-text-secondary'
                                                            }`}>
                                                            {option.icon}
                                                        </div>
                                                        <span className="text-xs font-medium">{option.label}</span>
                                                    </button>
                                                ))}
                                            </div>
                                        </div>

                                    </div>
                                )}
                                {activeTab === 'ai-providers' && (
                                    <AIProvidersSettings />
                                )}

                                {activeTab === 'providers' && (
                                    <div className="space-y-6">
                                        <AIModelsSettings />
                                    </div>
                                )}



                                {activeTab === 'audio' && (
                                    <div className="space-y-6 animated fadeIn">
                                        {/* Native Module Status */}
                                        <div className="bg-bg-card rounded-xl border border-border-subtle p-4 space-y-3">
                                            <div className="flex items-center justify-between">
                                                <div className="flex items-center gap-3">
                                                    <div className={`p-2 rounded-lg ${audioFallbackActive ? 'bg-amber-500/10 text-amber-500' : 'bg-green-500/10 text-green-500'}`}>
                                                        {audioFallbackActive ? <Activity size={18} /> : <BadgeCheck size={18} />}
                                                    </div>
                                                    <div>
                                                        <h4 className="text-sm font-bold text-text-primary">Native Audio Module</h4>
                                                        <p className="text-[11px] text-text-secondary">
                                                            {audioFallbackActive ? 'Running in Web Audio Fallback mode' : 'High-performance native capture active'}
                                                        </p>
                                                    </div>
                                                </div>
                                                {audioFallbackActive && (
                                                    <span className="px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-500 text-[10px] font-bold uppercase tracking-wide">
                                                        Automatic
                                                    </span>
                                                )}
                                            </div>
                                        </div>

                                        {/* GPU Information */}
                                        <div className="bg-bg-card rounded-xl border border-border-subtle p-4 space-y-3">
                                            <div className="flex items-center gap-3">
                                                <div className={`p-2 rounded-lg ${gpuInfo?.isNvidia ? 'bg-emerald-500/10 text-emerald-500' : 'bg-amber-500/10 text-amber-500'}`}>
                                                    <Cpu size={18} />
                                                </div>
                                                <div className="flex-1">
                                                    <div className="flex items-center justify-between">
                                                        <h4 className="text-sm font-bold text-text-primary">GPU Detection</h4>
                                                        {gpuInfo?.tier && (
                                                            <span className={`text-[9px] font-bold uppercase tracking-widest px-1.5 py-0.5 rounded border ${gpuInfo.tier === 'high' ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20' : 'bg-amber-500/10 text-amber-500 border-amber-500/20'}`}>
                                                                {gpuInfo.tier} tier
                                                            </span>
                                                        )}
                                                    </div>
                                                    <p className="text-[11px] text-text-secondary">
                                                        {gpuInfo?.isNvidia ? `${gpuInfo.name} (${gpuInfo.vramGB}GB VRAM)` : 'No NVIDIA GPU detected. Using CPU mode.'}
                                                    </p>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Speech Provider Section */}
                                        <div>
                                            <h3 className="text-lg font-bold text-text-primary mb-1">Speech Provider</h3>
                                            <p className="text-xs text-text-secondary mb-5">Choose the engine that transcribes audio to text.</p>

                                            <div className="space-y-4">
                                                <div className="bg-[var(--bg-card-alpha)] backdrop-blur-xl rounded-xl border border-border-subtle p-4 space-y-3 relative" style={{ zIndex: 90 }}>
                                                    <label className="text-xs font-medium text-text-secondary block">Speech Provider</label>
                                                    <div className="relative">
                                                        <ProviderSelect
                                                            value={sttProvider}
                                                            onChange={(val) => handleSttProviderChange(val as typeof sttProvider)}
                                                            options={[
                                                                { id: 'local-native', label: 'Local Native', badge: 'Private', desc: 'Unified native local models (Free)', color: 'emerald', icon: <Cpu size={14} /> },
                                                                { id: 'groq', label: 'Groq Whisper', badge: 'Fast', desc: 'Ultra-fast REST transcription', color: 'orange', icon: <Mic size={14} /> },
                                                                { id: 'openai', label: 'OpenAI Whisper', badge: null, desc: 'OpenAI-compatible Whisper API', color: 'green', icon: <Mic size={14} /> },
                                                                { id: 'deepgram', label: 'Deepgram Nova-3', badge: 'Accurate', desc: 'High-accuracy streaming transcription', color: 'purple', icon: <Mic size={14} /> },
                                                                { id: 'elevenlabs', label: 'ElevenLabs Scribe', badge: null, desc: 'High-quality Scribe v1 API', color: 'teal', icon: <Mic size={14} /> },
                                                                { id: 'azure', label: 'Azure Speech', badge: null, desc: 'Microsoft Cognitive Services STT', color: 'cyan', icon: <Mic size={14} /> },
                                                                { id: 'ibmwatson', label: 'IBM Watson', badge: null, desc: 'IBM Watson cloud STT service', color: 'indigo', icon: <Mic size={14} /> },
                                                            ]}
                                                        />
                                                    </div>
                                                </div>

                                                {sttProvider === 'local-native' && (
                                                    <LocalNativeSttPanel />
                                                )}

                                                {/* Groq Model Selector */}
                                                {sttProvider === 'groq' && (
                                                    <div className="bg-bg-card rounded-xl border border-border-subtle p-4 relative" style={{ zIndex: 80 }}>
                                                        <label className="text-xs font-medium text-text-secondary mb-2.5 block">Whisper Model</label>
                                                        <div className="grid grid-cols-2 gap-2">
                                                            {[
                                                                { id: 'whisper-large-v3-turbo', label: 'V3 Turbo', desc: 'Fastest' },
                                                                { id: 'whisper-large-v3', label: 'V3', desc: 'Most Accurate' },
                                                            ].map((m) => (
                                                                <button
                                                                    key={m.id}
                                                                    onClick={async () => {
                                                                        setGroqSttModel(m.id);
                                                                        try {
                                                                            await window.electronAPI?.setGroqSttModel?.(m.id);
                                                                        } catch (e) {
                                                                            log.error('Failed to set Groq model:', e);
                                                                        }
                                                                    }}
                                                                    className={`rounded-lg px-3 py-2.5 text-left transition-all duration-200 ease-in-out active:scale-[0.98] ${groqSttModel === m.id
                                                                        ? 'bg-blue-600 text-white shadow-md'
                                                                        : 'bg-bg-input hover:bg-bg-elevated text-text-primary'
                                                                        }`}
                                                                >
                                                                    <span className="text-sm font-medium block">{m.label}</span>
                                                                    <span className={`text-[11px] transition-colors ${groqSttModel === m.id ? 'text-white/70' : 'text-text-tertiary'
                                                                        }`}>{m.desc}</span>
                                                                </button>
                                                            ))}
                                                        </div>
                                                    </div>
                                                )}

                                                {/* API Key Input (cloud providers) */}
                                                {sttProvider !== 'local-native' && (
                                                    <div className="bg-bg-card rounded-xl border border-border-subtle p-4 space-y-3 relative" style={{ zIndex: 70 }}>
                                                        <label className="text-xs font-medium text-text-secondary block">
                                                            {sttProvider === 'groq' ? 'Groq' : sttProvider === 'openai' ? 'OpenAI' : sttProvider === 'elevenlabs' ? 'ElevenLabs' : sttProvider === 'azure' ? 'Azure' : sttProvider === 'ibmwatson' ? 'IBM Watson' : 'Deepgram'} API Key
                                                        </label>
                                                        <div className="flex gap-2">
                                                            <input
                                                                type="password"
                                                                value={
                                                                    sttProvider === 'groq' ? sttGroqKey
                                                                        : sttProvider === 'openai' ? sttOpenaiKey
                                                                            : sttProvider === 'elevenlabs' ? sttElevenLabsKey
                                                                                : sttProvider === 'azure' ? sttAzureKey
                                                                                    : sttProvider === 'ibmwatson' ? sttIbmKey
                                                                                        : sttDeepgramKey
                                                                }
                                                                onChange={(e) => {
                                                                    if (sttProvider === 'groq') setSttGroqKey(e.target.value);
                                                                    else if (sttProvider === 'openai') setSttOpenaiKey(e.target.value);
                                                                    else if (sttProvider === 'elevenlabs') setSttElevenLabsKey(e.target.value);
                                                                    else if (sttProvider === 'azure') setSttAzureKey(e.target.value);
                                                                    else if (sttProvider === 'ibmwatson') setSttIbmKey(e.target.value);
                                                                    else setSttDeepgramKey(e.target.value);
                                                                }}
                                                                placeholder={
                                                                    sttProvider === 'groq'
                                                                        ? (hasStoredSttGroqKey ? '••••••••••••' : 'Enter Groq API key')
                                                                        : sttProvider === 'openai'
                                                                            ? (hasStoredSttOpenaiKey ? '••••••••••••' : 'Enter OpenAI API key')
                                                                            : sttProvider === 'elevenlabs'
                                                                                ? (hasStoredElevenLabsKey ? '••••••••••••' : 'Enter ElevenLabs API key')
                                                                                : sttProvider === 'azure'
                                                                                    ? (hasStoredAzureKey ? '••••••••••••' : 'Enter Azure API key')
                                                                                    : sttProvider === 'ibmwatson'
                                                                                        ? (hasStoredIbmWatsonKey ? '••••••••••••' : 'Enter IBM Watson API key')
                                                                                        : (hasStoredDeepgramKey ? '••••••••••••' : 'Enter Deepgram API key')
                                                                }
                                                                className="flex-1 bg-bg-input border border-border-subtle rounded-lg px-3 py-2 text-sm text-text-primary placeholder-text-tertiary focus:outline-none focus:border-accent-primary transition-colors"
                                                            />
                                                            <button
                                                                onClick={() => {
                                                                    const keyMap: Record<string, string> = {
                                                                        groq: sttGroqKey, openai: sttOpenaiKey, deepgram: sttDeepgramKey,
                                                                        elevenlabs: sttElevenLabsKey, azure: sttAzureKey, ibmwatson: sttIbmKey,
                                                                    };
                                                                    handleSttKeySubmit(sttProvider as Exclude<typeof sttProvider, 'local-native'>, keyMap[sttProvider] || '');
                                                                }}
                                                                disabled={sttSaving || !(() => {
                                                                    const keyMap: Record<string, string> = {
                                                                        groq: sttGroqKey, openai: sttOpenaiKey, deepgram: sttDeepgramKey,
                                                                        elevenlabs: sttElevenLabsKey, azure: sttAzureKey, ibmwatson: sttIbmKey,
                                                                    };
                                                                    return (keyMap[sttProvider] || '').trim();
                                                                })()}
                                                                className={`px-5 py-2.5 rounded-lg text-xs font-medium transition-colors ${sttSaved
                                                                    ? 'bg-green-500/20 text-green-400'
                                                                    : 'bg-bg-input hover:bg-bg-input/80 border border-border-subtle text-text-primary disabled:opacity-50'
                                                                    }`}
                                                            >
                                                                {sttSaving ? 'Saving...' : sttSaved ? 'Saved!' : 'Save'}
                                                            </button>
                                                        </div>

                                                        {/* Azure Region Input */}
                                                        {sttProvider === 'azure' && (
                                                            <div className="space-y-1.5">
                                                                <label className="text-xs font-medium text-text-secondary block">Region</label>
                                                                <div className="flex gap-2">
                                                                    <input
                                                                        type="text"
                                                                        value={sttAzureRegion}
                                                                        onChange={(e) => setSttAzureRegion(e.target.value)}
                                                                        placeholder="e.g. eastus"
                                                                        className="flex-1 bg-bg-input border border-border-subtle rounded-lg px-3 py-2 text-sm text-text-primary placeholder-text-tertiary focus:outline-none focus:border-accent-primary transition-colors"
                                                                    />
                                                                    <button
                                                                        onClick={async () => {
                                                                            if (!sttAzureRegion.trim()) return;
                                                                            await window.electronAPI?.setAzureRegion?.(sttAzureRegion.trim());
                                                                            setSttSaved(true);
                                                                            setTimeout(() => setSttSaved(false), 2000);
                                                                        }}
                                                                        disabled={!sttAzureRegion.trim()}
                                                                        className="px-5 py-2.5 rounded-lg text-xs font-medium bg-bg-input hover:bg-bg-input/80 border border-border-subtle text-text-primary disabled:opacity-50 transition-colors"
                                                                    >
                                                                        Save
                                                                    </button>
                                                                </div>
                                                                <p className="text-[10px] text-text-tertiary">e.g. eastus, westeurope, westus2</p>
                                                            </div>
                                                        )}

                                                        <div className="flex items-center gap-3">
                                                            <button
                                                                onClick={handleTestSttConnection}
                                                                disabled={sttTestStatus === 'testing'}
                                                                className="text-xs bg-bg-input hover:bg-bg-elevated text-text-primary px-3 py-1.5 rounded-md transition-colors flex items-center gap-2 disabled:opacity-50"
                                                            >
                                                                {sttTestStatus === 'testing' ? (
                                                                    <><RefreshCw size={12} className="animate-spin" /> Testing...</>
                                                                ) : sttTestStatus === 'success' ? (
                                                                    <><Check size={12} className="text-green-500" /> Connected!</>
                                                                ) : (
                                                                    <>Test Connection</>
                                                                )}
                                                            </button>
                                                            <button
                                                                onClick={() => {
                                                                    const urls: Record<string, string> = {
                                                                        groq: 'https://console.groq.com/keys',
                                                                        openai: 'https://platform.openai.com/api-keys',
                                                                        deepgram: 'https://console.deepgram.com',
                                                                        elevenlabs: 'https://elevenlabs.io/app/settings/api-keys',
                                                                        azure: 'https://portal.azure.com/#create/Microsoft.CognitiveServicesSpeech',
                                                                        ibmwatson: 'https://cloud.ibm.com/catalog/services/speech-to-text'
                                                                    };
                                                                    if (urls[sttProvider]) {
                                                                        window.electronAPI?.openExternal(urls[sttProvider]);
                                                                    }
                                                                }}
                                                                className="text-xs text-text-tertiary hover:text-text-primary flex items-center gap-1 transition-colors ml-1"
                                                                title="Get API Key"
                                                            >
                                                                <ExternalLink size={12} />
                                                            </button>
                                                            {sttTestStatus === 'error' && (
                                                                <span className="text-xs text-red-400">{sttTestError}</span>
                                                            )}
                                                        </div>
                                                    </div>
                                                )}

                                                {/* Accent Preference */}
                                                <div className="relative" style={{ zIndex: 60 }}>
                                                    <CustomSelect
                                                        label="Preferred English Accent"
                                                        icon={null}
                                                        value={recognitionLanguage}
                                                        options={languageOptions}
                                                        onChange={handleLanguageChange}
                                                        placeholder="Select Accent"
                                                    />
                                                </div>
                                                <div className="flex gap-2 items-center -mt-2 px-1 relative" style={{ zIndex: 50 }}>
                                                    <Info size={14} className="text-text-secondary shrink-0" />
                                                    <p className="text-xs text-text-secondary whitespace-nowrap">
                                                        Improves accuracy by prioritizing your accent. Other English accents are still supported.
                                                    </p>
                                                </div>
                                            </div>
                                        </div>

                                        <div className="h-px bg-border-subtle" />

                                        {/* Audio Configuration Section */}
                                        <div>
                                            <h3 className="text-lg font-bold text-text-primary mb-1">Audio Configuration</h3>
                                            <p className="text-xs text-text-secondary mb-5">Manage input and output devices.</p>

                                            <div className="space-y-4">
                                                <CustomSelect
                                                    label="Input Device"
                                                    icon={<Mic size={16} />}
                                                    value={selectedInput}
                                                    options={inputDevices}
                                                    onChange={(id) => {
                                                        setSelectedInput(id);
                                                        void window.electronAPI.updateAppSettings({
                                                            preferredInputDeviceId: id,
                                                        });
                                                    }}
                                                    placeholder="Default Microphone"
                                                />

                                                <div>
                                                    <div className="flex justify-between text-xs text-text-secondary mb-2 px-1">
                                                        <span>Input Level</span>
                                                    </div>
                                                    <div className="h-1.5 bg-bg-input rounded-full overflow-hidden">
                                                        <div
                                                            className="h-full bg-green-500 transition-all duration-100 ease-out"
                                                            style={{ width: `${micLevel}%` }}
                                                        />
                                                    </div>
                                                </div>

                                                <div className="rounded-2xl border border-border-subtle bg-[var(--bg-card-alpha)] p-4 space-y-3">
                                                    <div className="flex items-start justify-between gap-3">
                                                        <div>
                                                            <h4 className="text-sm font-bold text-text-primary">Another-device room microphone</h4>
                                                            <p className="mt-1 text-[11px] leading-relaxed text-text-tertiary">
                                                                Enroll your voice so mixed room audio can label you conservatively. Three clean 8-second samples are required; overlapping or ambiguous speech remains unknown.
                                                            </p>
                                                        </div>
                                                        <span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-bold ${voiceProfile ? 'bg-emerald-500/15 text-emerald-300' : 'bg-orange-500/15 text-orange-300'}`}>
                                                            {voiceProfile ? 'Enrolled' : 'Not enrolled'}
                                                        </span>
                                                    </div>

                                                    <div className="rounded-xl border border-border-subtle bg-bg-input p-3">
                                                        <div className="mb-2">
                                                            <span className="block text-xs font-bold text-text-primary">Speaker processing</span>
                                                            <span className="mt-0.5 block text-[10px] text-text-tertiary">
                                                                Used automatically whenever you choose Another device.
                                                            </span>
                                                        </div>
                                                        <div className="grid grid-cols-2 gap-2">
                                                            <button
                                                                type="button"
                                                                onClick={() => selectDiarizationMode('cloud')}
                                                                aria-pressed={diarizationMode === 'cloud'}
                                                                className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                                                                    diarizationMode === 'cloud'
                                                                        ? 'border-blue-400 bg-blue-500/10 text-blue-100'
                                                                        : 'border-border-subtle bg-bg-card text-text-secondary hover:text-text-primary'
                                                                }`}
                                                            >
                                                                <span className="flex items-center gap-2 text-xs font-bold">
                                                                    <Cloud size={14} />
                                                                    Cloud
                                                                </span>
                                                                <span className="mt-1 block text-[9px] opacity-70">Recommended · lower latency</span>
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => selectDiarizationMode('local')}
                                                                aria-pressed={diarizationMode === 'local'}
                                                                className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                                                                    diarizationMode === 'local'
                                                                        ? 'border-violet-400 bg-violet-500/10 text-violet-100'
                                                                        : 'border-border-subtle bg-bg-card text-text-secondary hover:text-text-primary'
                                                                }`}
                                                            >
                                                                <span className="flex items-center gap-2 text-xs font-bold">
                                                                    <Shield size={14} />
                                                                    Local
                                                                </span>
                                                                <span className="mt-1 block text-[9px] opacity-70">Private · uses this PC</span>
                                                            </button>
                                                        </div>
                                                    </div>

                                                    {diarizationModelStatus?.state !== 'ready' ? (
                                                        <button
                                                            type="button"
                                                            onClick={downloadSpeakerModels}
                                                            disabled={voiceSetupBusy}
                                                            className="flex w-full items-center justify-center gap-2 rounded-xl bg-bg-input px-3 py-2 text-xs font-bold text-text-primary hover:bg-bg-elevated disabled:opacity-50"
                                                        >
                                                            {voiceSetupBusy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                                                            Download verified speaker models (~47 MB)
                                                        </button>
                                                    ) : (
                                                        <div className="space-y-2">
                                                            <div className="flex items-center justify-between text-[10px] text-text-tertiary">
                                                                <span>Verified Sherpa/Pyannote model pack</span>
                                                                <span className="text-emerald-300">Ready</span>
                                                            </div>
                                                            {!voiceProfile && (
                                                                <VoiceEnrollmentGuide
                                                                    sampleCount={voiceSampleCount}
                                                                    busy={voiceSetupBusy}
                                                                    onRecord={recordVoiceSample}
                                                                    onEnroll={completeVoiceEnrollment}
                                                                    onStartOver={resetVoiceEnrollment}
                                                                />
                                                            )}
                                                        </div>
                                                    )}

                                                    {voiceProfile && (
                                                        <div className="flex items-center justify-between rounded-xl bg-bg-input px-3 py-2">
                                                            <div>
                                                                <span className="block text-xs font-bold text-text-primary">{voiceProfile.name}</span>
                                                                <span className="text-[10px] text-text-tertiary">{Math.round(voiceProfile.sampleDurationMs / 1000)} seconds · encrypted locally</span>
                                                            </div>
                                                            <button
                                                                type="button"
                                                                onClick={resetVoiceEnrollment}
                                                                className="text-[10px] font-bold text-red-300 hover:text-red-200"
                                                            >
                                                                Delete profile
                                                            </button>
                                                        </div>
                                                    )}

                                                    {voiceSetupError && (
                                                        <p className="rounded-lg bg-red-500/10 px-3 py-2 text-[10px] text-red-300">{voiceSetupError}</p>
                                                    )}
                                                </div>

                                                <div className="h-px bg-border-subtle my-2" />

                                                <CustomSelect
                                                    label="Output Device"
                                                    icon={<Speaker size={16} />}
                                                    value={selectedOutput}
                                                    options={outputDevices}
                                                    onChange={(id) => {
                                                        setSelectedOutput(id);
                                                        void window.electronAPI.updateAppSettings({
                                                            preferredOutputDeviceId: id,
                                                        });
                                                    }}
                                                    placeholder="Default Speakers"
                                                />

                                                <div className="flex justify-end">
                                                    <button
                                                        onClick={async () => {
                                                            try {
                                                                const AudioContext = window.AudioContext || (window as AudioContextWindow).webkitAudioContext;
                                                                if (!AudioContext) {
                                                                    log.error("Web Audio API not supported");
                                                                    return;
                                                                }

                                                                const ctx = new AudioContext() as AudioContextWithSink;

                                                                if (ctx.state === 'suspended') {
                                                                    await ctx.resume();
                                                                }

                                                                const oscillator = ctx.createOscillator();
                                                                const gainNode = ctx.createGain();

                                                                oscillator.connect(gainNode);
                                                                gainNode.connect(ctx.destination);

                                                                oscillator.type = 'sine';
                                                                oscillator.frequency.setValueAtTime(523.25, ctx.currentTime);
                                                                gainNode.gain.setValueAtTime(0.5, ctx.currentTime);
                                                                gainNode.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 1.0);

                                                                if (selectedOutput && ctx.setSinkId) {
                                                                    try {
                                                                        await ctx.setSinkId(selectedOutput);
                                                                    } catch (e) {
                                                                        log.warn("Error setting sink for AudioContext", e);
                                                                    }
                                                                }

                                                                oscillator.start();
                                                                oscillator.stop(ctx.currentTime + 1.0);
                                                            } catch (e) {
                                                                log.error("Error playing test sound", e);
                                                            }
                                                        }}
                                                        className="text-xs bg-bg-input hover:bg-bg-elevated text-text-primary px-3 py-1.5 rounded-md transition-colors flex items-center gap-2"
                                                    >
                                                        <Speaker size={12} /> Test Sound
                                                    </button>
                                                </div>

                                            </div>
                                        </div>
                                    </div>
                                )}

                                {activeTab === 'keybinds' && (
                                    <div className="space-y-6 animated fadeIn h-full">
                                        <div className="flex flex-col h-full">
                                            <div className="mb-6">
                                                <h3 className="text-lg font-bold text-text-primary mb-1">Keyboard shortcuts</h3>
                                                <p className="text-xs text-text-secondary">View and customize global keybinds.</p>
                                            </div>

                                            <div className="flex-1 overflow-y-auto pr-2 space-y-6 custom-scrollbar pb-6">
                                                {/* Global / General Shortcuts */}
                                                <div>
                                                    <h4 className="text-[10px] font-black text-text-tertiary uppercase tracking-[0.2em] mb-3 px-1">General Control</h4>
                                                    <div className="space-y-2.5">
                                                        {[
                                                            { label: 'Toggle Visibility', key: 'Ctrl/Cmd+B / Alt+G', desc: 'Show or Hide the Ghost Writer interface' },
                                                            { label: 'Show/Center', key: 'Ctrl/Cmd+Shift+Space', desc: 'Bring Ghost Writer to the front and center' },
                                                            { label: 'Reset / Cancel', key: 'Ctrl/Cmd+R / Alt+C', desc: 'Cancel ongoing AI requests and clear state' },
                                                        ].map((kb, idx) => (
                                                            <div key={idx} className="bg-[var(--bg-card-alpha)] border border-border-subtle rounded-2xl p-4 flex items-center justify-between group hover:bg-bg-elevated transition-all duration-300">
                                                                <div>
                                                                    <span className="text-sm font-bold text-text-primary block mb-0.5">{kb.label}</span>
                                                                    <span className="text-[11px] text-text-tertiary font-medium">{kb.desc}</span>
                                                                </div>
                                                                <div className="bg-bg-input border border-border-strong rounded-xl px-4 py-2 text-[10px] font-black text-text-primary shadow-sm min-w-[100px] text-center uppercase tracking-wider">
                                                                    {kb.key}
                                                                </div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>

                                                {/* Meeting & Transcription */}
                                                <div>
                                                    <h4 className="text-[10px] font-black text-text-tertiary uppercase tracking-[0.2em] mb-3 px-1">Meeting Automation</h4>
                                                    <div className="space-y-2.5">
                                                        {[
                                                            { label: 'Start transcription', key: 'F9', desc: 'Global toggle to Start or End a meeting session' },
                                                            { label: 'What to answer', key: 'F8 / Ctrl/Cmd+J', desc: 'Ask AI for the best response to the current dialogue' },
                                                            { label: 'Process Context', key: 'Ctrl/Cmd+Enter', desc: 'Force process current screenshots & transcript' },
                                                        ].map((kb, idx) => (
                                                            <div key={idx} className="bg-[var(--bg-card-alpha)] border border-border-subtle rounded-2xl p-4 flex items-center justify-between group hover:bg-bg-elevated transition-all duration-300">
                                                                <div>
                                                                    <span className="text-sm font-bold text-text-primary block mb-0.5">{kb.label}</span>
                                                                    <span className="text-[11px] text-text-tertiary font-medium">{kb.desc}</span>
                                                                </div>
                                                                <div className="bg-bg-input border border-border-strong rounded-xl px-4 py-2 text-[10px] font-black text-text-primary shadow-sm min-w-[100px] text-center uppercase tracking-wider">
                                                                    {kb.key}
                                                                </div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>

                                                {/* Screenshot Tools */}
                                                <div>
                                                    <h4 className="text-[10px] font-black text-text-tertiary uppercase tracking-[0.2em] mb-3 px-1">Intelligence Capture</h4>
                                                    <div className="space-y-2.5">
                                                        {[
                                                            { label: 'Intelligence Shot', key: 'Ctrl/Cmd+H', desc: 'Capture screenshot and analyze immediately' },
                                                            { label: 'Contextual Selection', key: 'Ctrl/Cmd+Shift+H', desc: 'Attach a specific area as manual context' },
                                                        ].map((kb, idx) => (
                                                            <div key={idx} className="bg-[var(--bg-card-alpha)] border border-border-subtle rounded-2xl p-4 flex items-center justify-between group hover:bg-bg-elevated transition-all duration-300">
                                                                <div>
                                                                    <span className="text-sm font-bold text-text-primary block mb-0.5">{kb.label}</span>
                                                                    <span className="text-[11px] text-text-tertiary font-medium">{kb.desc}</span>
                                                                </div>
                                                                <div className="bg-bg-input border border-border-strong rounded-xl px-4 py-2 text-[10px] font-black text-text-primary shadow-sm min-w-[100px] text-center uppercase tracking-wider">
                                                                    {kb.key}
                                                                </div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>

                                                {/* Window Management */}
                                                <div>
                                                    <h4 className="text-[10px] font-black text-text-tertiary uppercase tracking-[0.2em] mb-3 px-1">Window Management</h4>
                                                    <div className="space-y-2.5">
                                                        {[
                                                            { label: 'Move Up', key: 'Ctrl/Cmd + Up', desc: 'Shift the active window upwards' },
                                                            { label: 'Move Down', key: 'Ctrl/Cmd + Down', desc: 'Shift the active window downwards' },
                                                            { label: 'Move Left', key: 'Ctrl/Cmd + Left', desc: 'Shift the active window to the left' },
                                                            { label: 'Move Right', key: 'Ctrl/Cmd + Right', desc: 'Shift the active window to the right' },
                                                        ].map((kb, idx) => (
                                                            <div key={idx} className="bg-[var(--bg-card-alpha)] border border-border-subtle rounded-2xl p-4 flex items-center justify-between group hover:bg-bg-elevated transition-all duration-300">
                                                                <div>
                                                                    <span className="text-sm font-bold text-text-primary block mb-0.5">{kb.label}</span>
                                                                    <span className="text-[11px] text-text-tertiary font-medium">{kb.desc}</span>
                                                                </div>
                                                                <div className="bg-bg-input border border-border-strong rounded-xl px-4 py-2 text-[10px] font-black text-text-primary shadow-sm min-w-[100px] text-center uppercase tracking-wider">
                                                                    {kb.key}
                                                                </div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {activeTab === 'interview' && (
                                    <SessionSettings mode="interview" />
                                )}

                                {activeTab === 'meeting' && (
                                    <SessionSettings mode="meeting" />
                                )}

                                {activeTab === 'about' && (
                                    <AboutSection />
                                )}

                                {activeTab === 'remote-sync' && (
                                    <RemoteSyncSection />
                                )}
                            </div>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
};

export default SettingsOverlay;
