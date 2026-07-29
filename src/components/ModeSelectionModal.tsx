import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
    X, Briefcase, Users, CheckCircle2, AlertCircle, 
    ArrowRight, Info, FileText, ClipboardList, Laptop, Mic2, Cloud, Shield
} from 'lucide-react';
import type { DiarizationMode, MeetingAudioMode } from '../../shared/meetingTypes';

interface ModeSelectionModalProps {
    isOpen: boolean;
    onClose: () => void;
    onConfirm: (
        mode: 'interview' | 'meeting',
        audioMode: MeetingAudioMode,
        diarizationMode: DiarizationMode,
    ) => void;
    errorMessage?: string;
}

const ModeSelectionModal: React.FC<ModeSelectionModalProps> = ({ isOpen, onClose, onConfirm, errorMessage }) => {
    const [selectedMode, setSelectedMode] = useState<'interview' | 'meeting'>('interview');
    const [audioMode, setAudioMode] = useState<MeetingAudioMode>('same-device-dual-stream');
    const [diarizationMode, setDiarizationMode] = useState<DiarizationMode>('cloud');
    const [roomReadiness, setRoomReadiness] = useState({
        voiceProfile: false,
        modelPack: false,
        deepgram: false,
        localStt: false,
    });
    const [status, setStatus] = useState({
        resume: false,
        jd: false,
        project: false,
        agenda: false
    });

    useEffect(() => {
        if (isOpen) {
            // Check data readiness
            window.electronAPI.getContextDocuments().then((docs: any) => {
                setStatus({
                    resume: !!docs.resumeText?.trim(),
                    jd: !!docs.jdText?.trim(),
                    project: !!docs.projectText?.trim(),
                    agenda: !!docs.agendaText?.trim()
                });
                
                // Set initial mode based on what's stored or default
                if (docs.isMeetingMode) {
                    setSelectedMode('meeting');
                } else {
                    setSelectedMode('interview');
                }
            });
            setAudioMode((localStorage.getItem('meetingAudioMode') as MeetingAudioMode) || 'same-device-dual-stream');
            setDiarizationMode((localStorage.getItem('diarizationMode') as DiarizationMode) || 'cloud');
            Promise.all([
                window.electronAPI.getVoiceEnrollmentProfile(),
                window.electronAPI.getDiarizationModelStatus(),
                window.electronAPI.getStoredCredentials(),
                window.electronAPI.getLocalSttModelStatus(),
            ]).then(([profile, models, credentials, localStt]) => {
                setRoomReadiness({
                    voiceProfile: Boolean(profile),
                    modelPack: models?.state === 'ready',
                    deepgram: Boolean(credentials?.hasDeepgramKey),
                    localStt: Boolean(localStt?.selectedModel?.isDownloaded),
                });
            }).catch((error) => {
                console.error('[ModeSelection] Could not load room microphone readiness:', error);
            });
        }
    }, [isOpen]);

    const handleConfirm = async () => {
        const isMeeting = selectedMode === 'meeting';
        await window.electronAPI.setMeetingMode(isMeeting);
        localStorage.setItem('meetingAudioMode', audioMode);
        localStorage.setItem('diarizationMode', diarizationMode);
        onConfirm(selectedMode, audioMode, diarizationMode);
    };

    const roomReady = audioMode !== 'room-mic' || (
        roomReadiness.voiceProfile
        && roomReadiness.modelPack
        && (diarizationMode === 'cloud' ? roomReadiness.deepgram : roomReadiness.localStt)
    );

    if (!isOpen) return null;

    return (
        <AnimatePresence>
            <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4">
                {/* Backdrop */}
                <motion.div 
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    onClick={onClose}
                    className="absolute inset-0 bg-black/60 backdrop-blur-md"
                />

                {/* Modal Container */}
                <motion.div 
                    initial={{ scale: 0.9, opacity: 0, y: 20 }}
                    animate={{ scale: 1, opacity: 1, y: 0 }}
                    exit={{ scale: 0.9, opacity: 0, y: 20 }}
                    transition={{ type: 'spring', damping: 25, stiffness: 300 }}
                    className="relative w-full max-w-2xl bg-bg-primary/80 border border-white/10 rounded-3xl shadow-2xl overflow-hidden backdrop-blur-2xl"
                >
                    {/* Header */}
                    <div className="p-8 pb-4 flex items-center justify-between">
                        <div>
                            <h2 className="text-2xl font-bold text-text-primary tracking-tight">Select Session Mode</h2>
                            <p className="text-sm text-text-tertiary mt-1">Ghost Writer works best when grounded in your context.</p>
                        </div>
                        <button 
                            onClick={onClose}
                            className="p-2 hover:bg-white/5 rounded-full text-text-tertiary hover:text-text-primary transition-colors"
                        >
                            <X size={20} />
                        </button>
                    </div>

                    <div className="p-8 pt-4 space-y-8">
                        {/* Mode Selection Grid */}
                        <div className="grid grid-cols-2 gap-4">
                            {/* Interview Card */}
                            <button 
                                onClick={() => setSelectedMode('interview')}
                                className={`group relative p-6 rounded-2xl border-2 transition-all duration-300 text-left ${
                                    selectedMode === 'interview' 
                                    ? 'bg-accent-primary/10 border-accent-primary shadow-[0_0_20px_rgba(var(--accent-primary-rgb),0.2)]' 
                                    : 'bg-white/5 border-transparent hover:border-white/20'
                                }`}
                            >
                                <div className={`w-12 h-12 rounded-xl flex items-center justify-center mb-4 transition-transform group-hover:scale-110 ${
                                    selectedMode === 'interview' ? 'bg-accent-primary text-black' : 'bg-white/10 text-text-secondary'
                                }`}>
                                    <Briefcase size={24} />
                                </div>
                                <h3 className="text-lg font-bold text-text-primary mb-1">Interview Mode</h3>
                                <p className="text-xs text-text-tertiary leading-relaxed mb-4">
                                    Optimized for job interviews. References your Resume and Job Description.
                                </p>
                                
                                {/* Status Indicator */}
                                <div className="space-y-2 pt-2 border-t border-white/5">
                                    <StatusRow icon={<FileText size={12} />} label="Resume" exists={status.resume} />
                                    <StatusRow icon={<ClipboardList size={12} />} label="Job Description" exists={status.jd} />
                                </div>
                            </button>

                            {/* Meeting Card */}
                            <button 
                                onClick={() => setSelectedMode('meeting')}
                                className={`group relative p-6 rounded-2xl border-2 transition-all duration-300 text-left ${
                                    selectedMode === 'meeting' 
                                    ? 'bg-emerald-500/10 border-emerald-500 shadow-[0_0_20px_rgba(16,185,129,0.2)]' 
                                    : 'bg-white/5 border-transparent hover:border-white/20'
                                }`}
                            >
                                <div className={`w-12 h-12 rounded-xl flex items-center justify-center mb-4 transition-transform group-hover:scale-110 ${
                                    selectedMode === 'meeting' ? 'bg-emerald-500 text-white' : 'bg-white/10 text-text-secondary'
                                }`}>
                                    <Users size={24} />
                                </div>
                                <h3 className="text-lg font-bold text-text-primary mb-1">Meeting Mode</h3>
                                <p className="text-xs text-text-tertiary leading-relaxed mb-4">
                                    Collaborative teamwork. Uses Project Knowledge and Agenda.
                                </p>

                                {/* Status Indicator */}
                                <div className="space-y-2 pt-2 border-t border-white/5">
                                    <StatusRow icon={<CheckCircle2 size={12} />} label="Project Context" exists={status.project} />
                                    <StatusRow icon={<Info size={12} />} label="Meeting Agenda" exists={status.agenda} />
                                </div>
                            </button>
                        </div>

                        <div className="space-y-3">
                            <div>
                                <h3 className="text-sm font-bold text-text-primary">Where is the meeting playing?</h3>
                                <p className="text-[11px] text-text-tertiary mt-0.5">Choose this correctly so Ghost Writer does not start a silent audio stream.</p>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <button
                                    type="button"
                                    onClick={() => setAudioMode('same-device-dual-stream')}
                                    className={`p-4 rounded-xl border text-left transition-colors ${audioMode === 'same-device-dual-stream' ? 'border-accent-primary bg-accent-primary/10' : 'border-white/10 bg-white/5'}`}
                                >
                                    <Laptop size={18} className="mb-2 text-accent-primary" />
                                    <span className="block text-xs font-bold text-text-primary">This PC</span>
                                    <span className="block text-[10px] text-text-tertiary mt-1">Captures PC audio and your microphone separately.</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setAudioMode('room-mic')}
                                    className={`p-4 rounded-xl border text-left transition-colors ${audioMode === 'room-mic' ? 'border-emerald-400 bg-emerald-500/10' : 'border-white/10 bg-white/5'}`}
                                >
                                    <Mic2 size={18} className="mb-2 text-emerald-400" />
                                    <span className="block text-xs font-bold text-text-primary">Another device</span>
                                    <span className="block text-[10px] text-text-tertiary mt-1">Uses this PC's room microphone and speaker identity.</span>
                                </button>
                            </div>

                            {audioMode === 'room-mic' && (
                                <div className="rounded-xl border border-white/10 bg-black/10 p-4 space-y-3">
                                    <div className="grid grid-cols-2 gap-2">
                                        <button
                                            type="button"
                                            onClick={() => setDiarizationMode('cloud')}
                                            className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${diarizationMode === 'cloud' ? 'border-blue-400 bg-blue-500/10 text-blue-200' : 'border-white/10 text-text-tertiary'}`}
                                        >
                                            <Cloud size={14} /> Cloud (recommended)
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setDiarizationMode('local')}
                                            className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${diarizationMode === 'local' ? 'border-violet-400 bg-violet-500/10 text-violet-200' : 'border-white/10 text-text-tertiary'}`}
                                        >
                                            <Shield size={14} /> Local privacy
                                        </button>
                                    </div>
                                    <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[10px]">
                                        <Readiness label="Voice enrolled" ready={roomReadiness.voiceProfile} />
                                        <Readiness label="Speaker model pack" ready={roomReadiness.modelPack} />
                                        <Readiness
                                            label={diarizationMode === 'cloud' ? 'Deepgram configured' : 'Local STT model'}
                                            ready={diarizationMode === 'cloud' ? roomReadiness.deepgram : roomReadiness.localStt}
                                        />
                                        <span className="text-text-tertiary">Overlap stays unknown</span>
                                    </div>
                                    {!roomReady && (
                                        <p className="text-[10px] text-orange-300">
                                            Finish the missing room-microphone setup under Settings → Audio I/O before starting.
                                        </p>
                                    )}
                                </div>
                            )}
                        </div>

                        {/* Recommendation Banner */}
                        <DataWarning mode={selectedMode} status={status} />

                        {errorMessage && (
                            <div className="flex items-start gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
                                <AlertCircle size={16} className="shrink-0" />
                                <span>{errorMessage}</span>
                            </div>
                        )}

                        {/* Footer Actions */}
                        <div className="flex items-center justify-end gap-3 pt-4">
                            <button 
                                onClick={onClose}
                                className="px-6 py-2.5 rounded-xl text-sm font-bold text-text-tertiary hover:text-text-primary transition-colors"
                            >
                                Cancel
                            </button>
                            <button 
                                onClick={handleConfirm}
                                disabled={!roomReady}
                                className={`px-8 py-2.5 rounded-xl text-sm font-black uppercase tracking-widest flex items-center gap-2 shadow-xl transition-all hover:scale-[1.02] active:scale-[0.98] ${
                                    selectedMode === 'interview' 
                                    ? 'bg-white text-black hover:bg-white/90' 
                                    : 'bg-emerald-500 text-white hover:bg-emerald-400'
                                } disabled:cursor-not-allowed disabled:opacity-40`}
                            >
                                Start session
                                <ArrowRight size={16} />
                            </button>
                        </div>
                    </div>
                </motion.div>
            </div>
        </AnimatePresence>
    );
};

const StatusRow: React.FC<{ icon: React.ReactNode, label: string, exists: boolean }> = ({ icon, label, exists }) => (
    <div className="flex items-center justify-between text-[10px] uppercase font-black tracking-widest">
        <div className="flex items-center gap-2 text-text-tertiary">
            {icon}
            <span>{label}</span>
        </div>
        {exists ? (
            <span className="text-emerald-400">Ready</span>
        ) : (
            <span className="text-orange-400/60">Missing</span>
        )}
    </div>
);

const Readiness: React.FC<{ label: string; ready: boolean }> = ({ label, ready }) => (
    <span className={ready ? 'text-emerald-300' : 'text-orange-300'}>
        {ready ? 'Ready' : 'Missing'} · {label}
    </span>
);

const DataWarning: React.FC<{ mode: 'interview' | 'meeting', status: any }> = ({ mode, status }) => {
    const isMissingData = mode === 'interview' 
        ? (!status.resume || !status.jd) 
        : (!status.project || !status.agenda);

    if (!isMissingData) return (
        <div className="flex items-start gap-4 p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
            <CheckCircle2 size={18} className="text-emerald-400 shrink-0 mt-0.5" />
            <p className="text-xs text-emerald-300 leading-relaxed font-medium">
                Your grounding documents are ready for this {mode}. They can improve answer relevance, but generated answers should still be reviewed.
            </p>
        </div>
    );

    return (
        <div className="flex items-start gap-4 p-4 rounded-xl bg-orange-500/10 border border-orange-500/20">
            <AlertCircle size={18} className="text-orange-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
                <p className="text-xs text-orange-300 leading-relaxed font-bold">
                    Heads up: Some context is missing.
                </p>
                <p className="text-[11px] text-orange-200/70 leading-relaxed">
                    While Ghost Writer will still work, providing your {mode === 'interview' ? 'Resume/JD' : 'Project Knowledge/Agenda'} significantly improves the quality and grounding of AI responses.
                </p>
            </div>
        </div>
    );
};

export default ModeSelectionModal;
