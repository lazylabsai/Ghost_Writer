import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
    AlertCircle,
    ArrowRight,
    CheckCircle2,
    Cloud,
    Laptop,
    Mic2,
    Settings,
    Shield,
    X,
} from 'lucide-react';
import type { DiarizationMode, MeetingAudioMode } from '../../shared/meetingTypes';
import { createRendererLogger } from '../lib/logger';
const log = createRendererLogger('MeetingStartModal');

interface MeetingStartModalProps {
    isOpen: boolean;
    onClose: () => void;
    onConfirm: (audioMode: MeetingAudioMode) => Promise<void>;
    onOpenAudioSettings: () => void;
    errorMessage?: string;
    meetingTitle?: string;
}

interface RoomReadiness {
    voiceProfile: boolean;
    modelPack: boolean;
    deepgram: boolean;
    localStt: boolean;
}

const EMPTY_READINESS: RoomReadiness = {
    voiceProfile: false,
    modelPack: false,
    deepgram: false,
    localStt: false,
};

const MeetingStartModal: React.FC<MeetingStartModalProps> = ({
    isOpen,
    onClose,
    onConfirm,
    onOpenAudioSettings,
    errorMessage,
    meetingTitle,
}) => {
    const [audioMode, setAudioMode] = useState<MeetingAudioMode>('same-device-dual-stream');
    const [diarizationMode, setDiarizationMode] = useState<DiarizationMode>('cloud');
    const [roomReadiness, setRoomReadiness] = useState<RoomReadiness>(EMPTY_READINESS);
    const [readinessLoading, setReadinessLoading] = useState(false);
    const [isStarting, setIsStarting] = useState(false);
    const [startingStatus, setStartingStatus] = useState('');

    useEffect(() => {
        if (!isOpen) return;

        setIsStarting(false);
        setStartingStatus('');
        setReadinessLoading(true);
        void window.electronAPI.prewarmMeetingPipeline?.();
        Promise.all([
            window.electronAPI.getAppSettings(),
            window.electronAPI.getVoiceEnrollmentProfile(),
            window.electronAPI.getDiarizationModelStatus(),
            window.electronAPI.getStoredCredentials(),
            window.electronAPI.getLocalSttModelStatus(),
        ]).then(([settings, profile, models, credentials, localStt]) => {
            setAudioMode(settings.meetingAudioMode);
            setDiarizationMode(settings.diarizationMode);
            setRoomReadiness({
                voiceProfile: Boolean(profile),
                modelPack: models?.state === 'ready',
                deepgram: Boolean(credentials?.hasDeepgramKey),
                localStt: Boolean(localStt?.selectedModel?.isDownloaded),
            });
        }).catch((error) => {
            log.error('[MeetingStart] Could not load room-microphone readiness:', error);
            setRoomReadiness(EMPTY_READINESS);
        }).finally(() => {
            setReadinessLoading(false);
        });
    }, [isOpen]);

    const roomReady = audioMode !== 'room-mic' || (
        roomReadiness.voiceProfile
        && roomReadiness.modelPack
        && (diarizationMode === 'cloud' ? roomReadiness.deepgram : roomReadiness.localStt)
    );

    const handleConfirm = async () => {
        if (isStarting || (audioMode === 'room-mic' && (readinessLoading || !roomReady))) return;

        setIsStarting(true);
        setStartingStatus('Preparing meeting pipeline...');
        try {
            await window.electronAPI.updateAppSettings({ meetingAudioMode: audioMode });
            await onConfirm(audioMode);
        } finally {
            setIsStarting(false);
            setStartingStatus('');
        }
    };

    useEffect(() => {
        if (!isOpen || !isStarting || !window.electronAPI.onMeetingAudioHealth) {
            return;
        }
        return window.electronAPI.onMeetingAudioHealth((health) => {
            if (health.status === 'starting' && health.message) {
                setStartingStatus(health.message);
            }
        });
    }, [isOpen, isStarting]);

    if (!isOpen) return null;

    return (
        <AnimatePresence>
            <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4">
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    onClick={() => {
                        if (!isStarting) onClose();
                    }}
                    className="absolute inset-0 bg-black/60 backdrop-blur-md"
                />

                <motion.div
                    initial={{ scale: 0.96, opacity: 0, y: 16 }}
                    animate={{ scale: 1, opacity: 1, y: 0 }}
                    exit={{ scale: 0.96, opacity: 0, y: 16 }}
                    transition={{ type: 'spring', damping: 26, stiffness: 320 }}
                    aria-busy={isStarting}
                    className="relative w-full max-w-xl overflow-hidden rounded-3xl border border-white/10 bg-bg-primary/90 shadow-2xl backdrop-blur-2xl"
                >
                    <div className="flex items-start justify-between px-7 pb-4 pt-7">
                        <div>
                            <h2 className="text-2xl font-bold tracking-tight text-text-primary">Start meeting</h2>
                            <p className="mt-1 text-sm text-text-tertiary">
                                Where is the meeting audio playing?
                            </p>
                            {meetingTitle?.trim() && (
                                <p className="mt-2 max-w-md truncate text-xs font-medium text-text-secondary">
                                    {meetingTitle.trim()}
                                </p>
                            )}
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={isStarting}
                            aria-label="Close meeting setup"
                            className="rounded-full p-2 text-text-tertiary transition-colors hover:bg-white/5 hover:text-text-primary"
                        >
                            <X size={20} />
                        </button>
                    </div>

                    <div className="space-y-5 px-7 pb-7">
                        <div className="grid grid-cols-2 gap-3">
                            <CaptureOption
                                selected={audioMode === 'same-device-dual-stream'}
                                icon={<Laptop size={22} />}
                                title="This PC"
                                description="The meeting is playing on this computer."
                                detail="Captures meeting audio and your microphone separately."
                                onClick={() => setAudioMode('same-device-dual-stream')}
                            />
                            <CaptureOption
                                selected={audioMode === 'room-mic'}
                                icon={<Mic2 size={22} />}
                                title="Another device"
                                description="The meeting is playing on a laptop, phone, or tablet."
                                detail="Uses this PC's microphone and your enrolled voice."
                                accent="emerald"
                                onClick={() => setAudioMode('room-mic')}
                            />
                        </div>

                        {audioMode === 'room-mic' && (
                            <div className="rounded-2xl border border-white/10 bg-black/10 p-4">
                                <div className="flex items-start justify-between gap-3">
                                    <div className="flex items-start gap-3">
                                        <div className="mt-0.5 rounded-lg bg-white/5 p-2 text-text-secondary">
                                            {diarizationMode === 'cloud' ? <Cloud size={16} /> : <Shield size={16} />}
                                        </div>
                                        <div>
                                            <p className="text-xs font-bold text-text-primary">
                                                {diarizationMode === 'cloud'
                                                    ? 'Cloud speaker processing'
                                                    : 'Local speaker processing'}
                                            </p>
                                            <p className="mt-0.5 text-[10px] text-text-tertiary">
                                                Saved in Settings &gt; Audio I/O
                                            </p>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={onOpenAudioSettings}
                                        className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[10px] font-bold text-text-secondary transition-colors hover:bg-white/5 hover:text-text-primary"
                                    >
                                        <Settings size={12} />
                                        Change
                                    </button>
                                </div>

                                <div className="mt-3 grid grid-cols-2 gap-2">
                                    <Readiness label="Voice enrolled" ready={roomReadiness.voiceProfile} loading={readinessLoading} />
                                    <Readiness label="Speaker models" ready={roomReadiness.modelPack} loading={readinessLoading} />
                                    <Readiness
                                        label={diarizationMode === 'cloud' ? 'Deepgram connected' : 'Local STT ready'}
                                        ready={diarizationMode === 'cloud' ? roomReadiness.deepgram : roomReadiness.localStt}
                                        loading={readinessLoading}
                                    />
                                    <div className="flex items-center gap-1.5 rounded-lg bg-white/[0.03] px-2.5 py-2 text-[10px] text-text-tertiary">
                                        <CheckCircle2 size={12} className="text-emerald-400" />
                                        Uncertain speech stays unknown
                                    </div>
                                </div>

                                {!readinessLoading && !roomReady && (
                                    <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-orange-500/20 bg-orange-500/10 px-3 py-2.5">
                                        <p className="text-[10px] leading-relaxed text-orange-200">
                                            Complete the missing audio setup before using another-device mode.
                                        </p>
                                        <button
                                            type="button"
                                            onClick={onOpenAudioSettings}
                                            className="shrink-0 rounded-lg bg-orange-300 px-2.5 py-1.5 text-[10px] font-bold text-orange-950"
                                        >
                                            Finish setup
                                        </button>
                                    </div>
                                )}
                            </div>
                        )}

                        {errorMessage && (
                            <div className="flex items-start gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
                                <AlertCircle size={16} className="shrink-0" />
                                <span>{errorMessage}</span>
                            </div>
                        )}

                        <div className="flex items-center justify-between gap-3 pt-1">
                            <div className="min-w-0 flex-1">
                                {isStarting && startingStatus && (
                                    <div className="flex items-center gap-2 text-xs text-text-secondary">
                                        <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-emerald-400" />
                                        <span className="truncate">{startingStatus}</span>
                                    </div>
                                )}
                            </div>
                            <div className="flex items-center gap-3">
                                <button
                                    type="button"
                                    onClick={onClose}
                                    disabled={isStarting}
                                    className="rounded-xl px-5 py-2.5 text-sm font-bold text-text-tertiary transition-colors hover:text-text-primary"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="button"
                                    onClick={handleConfirm}
                                    disabled={isStarting || (audioMode === 'room-mic' && (readinessLoading || !roomReady))}
                                    className="flex items-center gap-2 rounded-xl bg-emerald-500 px-7 py-2.5 text-sm font-black text-white shadow-xl transition-all hover:scale-[1.02] hover:bg-emerald-400 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                    {isStarting ? 'Starting...' : 'Start meeting'}
                                    <ArrowRight size={16} />
                                </button>
                            </div>
                        </div>
                    </div>
                </motion.div>
            </div>
        </AnimatePresence>
    );
};

const CaptureOption: React.FC<{
    selected: boolean;
    icon: React.ReactNode;
    title: string;
    description: string;
    detail: string;
    accent?: 'default' | 'emerald';
    onClick: () => void;
}> = ({ selected, icon, title, description, detail, accent = 'default', onClick }) => {
    const selectedClasses = accent === 'emerald'
        ? 'border-emerald-400 bg-emerald-500/10 shadow-[0_0_20px_rgba(16,185,129,0.12)]'
        : 'border-accent-primary bg-accent-primary/10';

    return (
        <button
            type="button"
            onClick={onClick}
            aria-pressed={selected}
            className={`rounded-2xl border-2 p-4 text-left transition-all ${
                selected ? selectedClasses : 'border-transparent bg-white/5 hover:border-white/15'
            }`}
        >
            <div className={`mb-3 flex h-10 w-10 items-center justify-center rounded-xl ${
                selected ? 'bg-white text-black' : 'bg-white/10 text-text-secondary'
            }`}>
                {icon}
            </div>
            <span className="block text-sm font-bold text-text-primary">{title}</span>
            <span className="mt-1 block text-[11px] leading-relaxed text-text-secondary">{description}</span>
            <span className="mt-2 block text-[10px] leading-relaxed text-text-tertiary">{detail}</span>
        </button>
    );
};

const Readiness: React.FC<{ label: string; ready: boolean; loading: boolean }> = ({
    label,
    ready,
    loading,
}) => (
    <div className="flex items-center gap-1.5 rounded-lg bg-white/[0.03] px-2.5 py-2 text-[10px]">
        <span className={`h-1.5 w-1.5 rounded-full ${
            loading ? 'animate-pulse bg-slate-400' : ready ? 'bg-emerald-400' : 'bg-orange-400'
        }`} />
        <span className={loading ? 'text-text-tertiary' : ready ? 'text-emerald-200' : 'text-orange-200'}>
            {loading ? `${label}: checking...` : ready ? label : `${label} missing`}
        </span>
    </div>
);

export default MeetingStartModal;
