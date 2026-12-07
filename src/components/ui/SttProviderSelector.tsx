import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, ChevronDown, Cloud, Cpu, Mic, Settings } from 'lucide-react';
import { createRendererLogger } from '../../lib/logger';
const log = createRendererLogger('SttProviderSelector');

type SttProviderId =
    | 'groq'
    | 'openai'
    | 'deepgram'
    | 'elevenlabs'
    | 'azure'
    | 'ibmwatson'
    | 'local-native';

interface StoredCredentials {
    sttProvider: string;
    hasSttGroqKey: boolean;
    hasSttOpenaiKey: boolean;
    hasDeepgramKey: boolean;
    hasElevenLabsKey: boolean;
    hasAzureKey: boolean;
    hasIbmWatsonKey: boolean;
    airGapMode: boolean;
}

interface LocalSttStatus {
    hasBinary: boolean;
    hasModel: boolean;
    isDownloading: boolean;
}

interface ProviderReadinessContext {
    credentials: StoredCredentials | null;
    nativeStatus: LocalSttStatus | null;
}

interface ProviderOption {
    id: SttProviderId;
    label: string;
    description: string;
    kind: 'cloud' | 'local';
    isReady: (context: ProviderReadinessContext) => boolean;
    unavailableReason: (context: ProviderReadinessContext) => string;
}

const localSttReady = (status: LocalSttStatus | null): boolean =>
    Boolean(status?.hasBinary && status?.hasModel && !status?.isDownloading);

const localSttUnavailableReason = (status: LocalSttStatus | null): string =>
    status?.isDownloading ? 'Downloading model' : 'Setup in Settings';

const PROVIDERS: ProviderOption[] = [
    {
        id: 'local-native',
        label: 'Local Native',
        description: 'Warm in-process local STT',
        kind: 'local',
        isReady: ({ nativeStatus }) => localSttReady(nativeStatus),
        unavailableReason: ({ nativeStatus }) => localSttUnavailableReason(nativeStatus)
    },
    {
        id: 'groq',
        label: 'Groq',
        description: 'Fast Whisper API',
        kind: 'cloud',
        isReady: ({ credentials }) => Boolean(credentials?.hasSttGroqKey),
        unavailableReason: () => 'Add API key'
    },
    {
        id: 'openai',
        label: 'OpenAI',
        description: 'Cloud transcription',
        kind: 'cloud',
        isReady: ({ credentials }) => Boolean(credentials?.hasSttOpenaiKey),
        unavailableReason: () => 'Add API key'
    },
    {
        id: 'deepgram',
        label: 'Deepgram',
        description: 'Realtime streaming STT',
        kind: 'cloud',
        isReady: ({ credentials }) => Boolean(credentials?.hasDeepgramKey),
        unavailableReason: () => 'Add API key'
    },
    {
        id: 'elevenlabs',
        label: 'ElevenLabs',
        description: 'Cloud speech recognition',
        kind: 'cloud',
        isReady: ({ credentials }) => Boolean(credentials?.hasElevenLabsKey),
        unavailableReason: () => 'Add API key'
    },
    {
        id: 'azure',
        label: 'Azure',
        description: 'Azure Speech',
        kind: 'cloud',
        isReady: ({ credentials }) => Boolean(credentials?.hasAzureKey),
        unavailableReason: () => 'Add API key'
    },
    {
        id: 'ibmwatson',
        label: 'IBM Watson',
        description: 'Watson Speech',
        kind: 'cloud',
        isReady: ({ credentials }) => Boolean(credentials?.hasIbmWatsonKey),
        unavailableReason: () => 'Add API key'
    }
];

const displayName = (provider: string): string => {
    return PROVIDERS.find(option => option.id === provider)?.label || 'STT';
};

const normalizeNativeLocalSttStatus = (status: import('../../../shared/ipcTypes').LocalSttStatus | null | undefined): LocalSttStatus | null => {
    if (!status) return null;
    return {
        hasBinary: true,
        hasModel: Boolean(status.selectedModel?.isDownloaded),
        isDownloading: Boolean(status.isDownloading)
    };
};

export const SttProviderSelector: React.FC = () => {
    const [isOpen, setIsOpen] = useState(false);
    const [currentProvider, setCurrentProvider] = useState<SttProviderId>('deepgram');
    const [credentials, setCredentials] = useState<StoredCredentials | null>(null);
    const [nativeStatus, setNativeStatus] = useState<LocalSttStatus | null>(null);
    const [isSwitching, setIsSwitching] = useState(false);
    const [error, setError] = useState('');
    const dropdownRef = useRef<HTMLDivElement>(null);

    const readinessContext: ProviderReadinessContext = {
        credentials,
        nativeStatus
    };

    const loadStatus = async () => {
        try {
            const [creds, provider, nativeLocal] = await Promise.all([
                window.electronAPI?.getStoredCredentials?.(),
                window.electronAPI?.getSttProvider?.(),
                window.electronAPI?.getLocalSttModelStatus?.()
            ]);

            if (creds) {
                setCredentials(creds as StoredCredentials);
                setCurrentProvider(((provider || creds.sttProvider || 'deepgram') as SttProviderId));
            } else if (provider) {
                setCurrentProvider(provider as SttProviderId);
            }

            setNativeStatus(normalizeNativeLocalSttStatus(nativeLocal));
        } catch (loadError) {
            log.error('Failed to load STT status:', loadError);
        }
    };

    useEffect(() => {
        loadStatus();
    }, []);

    useEffect(() => {
        if (isOpen) {
            setError('');
            loadStatus();
        }
    }, [isOpen]);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
                setIsOpen(false);
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const openSettings = () => {
        setIsOpen(false);
        if (window.electronAPI?.toggleSettingsWindow) {
            window.electronAPI.toggleSettingsWindow();
            return;
        }
        window.electronAPI?.invoke?.('toggle-settings-window');
    };

    const handleSelect = async (option: ProviderOption) => {
        const cloudBlocked = credentials?.airGapMode && option.kind === 'cloud';
        const ready = option.isReady(readinessContext);

        if (cloudBlocked || !ready) {
            openSettings();
            return;
        }

        setIsSwitching(true);
        setError('');

        try {
            const result = await window.electronAPI?.setSttProvider?.(option.id);
            if (!result?.success) {
                setError(result?.error || `Could not switch STT to ${option.label}.`);
                return;
            }

            setCurrentProvider(option.id);
            setIsOpen(false);
            await loadStatus();
        } catch (switchError) {
            const message = switchError instanceof Error ? switchError.message : `Could not switch STT to ${option.label}.`;
            setError(message);
        } finally {
            setIsSwitching(false);
        }
    };

    const currentLabel = displayName(currentProvider);

    return (
        <div className="relative" ref={dropdownRef}>
            <button
                onClick={() => setIsOpen(prev => !prev)}
                className="flex items-center gap-2 px-3 py-1.5 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-all text-xs font-bold uppercase tracking-widest text-white min-w-[122px]"
                title="Switch speech-to-text provider"
            >
                {isSwitching ? (
                    <div className="w-3 h-3 border-2 border-white/40 border-t-white rounded-full animate-spin shrink-0" />
                ) : (
                    <Mic size={12} className="text-white/70 shrink-0" />
                )}
                <span className="truncate">STT {currentLabel}</span>
                <ChevronDown size={14} className={`shrink-0 ml-auto text-white/50 transition-transform duration-300 ${isOpen ? 'rotate-180' : ''}`} />
            </button>

            {isOpen && (
                <div className="absolute bottom-full left-0 mb-2 w-72 bg-[#12121a]/95 border border-white/10 rounded-2xl shadow-2xl z-50 overflow-hidden backdrop-blur-3xl">
                    <div className="px-3 py-2 border-b border-white/5 flex items-center justify-between">
                        <div className="text-[10px] font-black uppercase tracking-[0.2em] text-white/50">Speech Engine</div>
                        <button
                            onClick={openSettings}
                            className="p-1 rounded-lg text-white/40 hover:text-white hover:bg-white/10 transition-colors"
                            title="Open audio settings"
                        >
                            <Settings size={13} />
                        </button>
                    </div>

                    {credentials?.airGapMode && (
                        <div className="mx-2 mt-2 px-2 py-1.5 rounded-lg border border-emerald-500/20 bg-emerald-500/10 text-[10px] text-emerald-300 font-medium">
                            Full Privacy Mode allows Local Native STT only.
                        </div>
                    )}

                    <div className="p-2 max-h-[260px] overflow-y-auto custom-scrollbar">
                        {PROVIDERS.map(option => {
                            const cloudBlocked = credentials?.airGapMode && option.kind === 'cloud';
                            const ready = option.isReady(readinessContext);
                            const disabled = cloudBlocked || !ready;
                            const selected = currentProvider === option.id;
                            const reason = cloudBlocked ? 'Privacy mode' : option.unavailableReason(readinessContext);

                            return (
                                <button
                                    key={option.id}
                                    onClick={() => handleSelect(option)}
                                    className={`w-full flex items-center justify-between p-2 rounded-xl transition-all group ${selected ? 'bg-white/10 ring-1 ring-white/10' : 'hover:bg-white/5'} ${disabled ? 'opacity-60' : ''}`}
                                >
                                    <div className="flex items-center gap-3 min-w-0">
                                        <div className={`p-1.5 rounded-lg transition-all ${selected ? 'bg-white text-black' : 'bg-white/5 text-white/50 group-hover:text-white'}`}>
                                            {option.kind === 'local' ? <Cpu size={14} /> : <Cloud size={14} />}
                                        </div>
                                        <div className="text-left min-w-0">
                                            <div className={`text-xs font-bold uppercase tracking-widest truncate max-w-[145px] ${selected ? 'text-white' : 'text-white/70'}`}>
                                                {option.label}
                                            </div>
                                            <div className="text-[10px] text-white/50 font-medium truncate max-w-[170px]">
                                                {disabled ? reason : option.description}
                                            </div>
                                        </div>
                                    </div>
                                    {selected && <Check size={14} className="text-white opacity-40 shrink-0" />}
                                    {!selected && disabled && <AlertCircle size={12} className="text-amber-400/80 shrink-0" />}
                                </button>
                            );
                        })}
                    </div>

                    {error && (
                        <div className="px-3 py-2 border-t border-red-500/10 text-[10px] text-red-300 bg-red-500/10">
                            {error}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

export default SttProviderSelector;
