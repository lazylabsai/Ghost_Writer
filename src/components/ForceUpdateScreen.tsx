import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowDownToLine, ExternalLink, RefreshCw, RotateCcw } from 'lucide-react';
import { APP_VERSION } from '../lib/appVersion';
import { createRendererLogger } from '../lib/logger';

const log = createRendererLogger('ForceUpdateScreen');

interface ForceUpdateScreenProps {
    minSupportedVersion: string;
    message?: string;
    onRefreshAccess: () => Promise<void> | void;
}

const RELEASES_URL = 'https://github.com/lazylabsai/Ghost_Writer/releases';

const ForceUpdateScreen: React.FC<ForceUpdateScreenProps> = ({
    minSupportedVersion,
    message,
    onRefreshAccess,
}) => {
    const [status, setStatus] = useState<'idle' | 'downloading' | 'ready' | 'error'>('idle');
    const [progress, setProgress] = useState(0);
    const [error, setError] = useState('');

    useEffect(() => {
        const unsubProgress = window.electronAPI.onDownloadProgress((obj) => {
            setStatus('downloading');
            setProgress(obj.percent);
        });
        const unsubDownloaded = window.electronAPI.onUpdateDownloaded(() => {
            setStatus('ready');
            setError('');
        });
        const unsubError = window.electronAPI.onUpdateError((err) => {
            setStatus('error');
            setError(err || 'Automatic update download failed.');
        });
        return () => {
            unsubProgress();
            unsubDownloaded();
            unsubError();
        };
    }, []);

    const handleDownloadUpdate = async () => {
        setStatus('downloading');
        setProgress(0);
        setError('');
        try {
            await window.electronAPI.checkForUpdates();
            await window.electronAPI.downloadUpdate();
        } catch (err) {
            log.error('Force update download failed:', err);
            setStatus('error');
            setError(err instanceof Error ? err.message : 'Download failed. Use GitHub Releases below.');
        }
    };

    const handleInstall = async () => {
        try {
            await window.electronAPI.restartAndInstall();
        } catch (err) {
            log.error('Force update install failed:', err);
            setStatus('error');
            setError('Failed to restart installer. Please download from GitHub Releases.');
        }
    };

    const handleOpenReleases = () => {
        if (window.electronAPI?.openExternal) {
            void window.electronAPI.openExternal(RELEASES_URL);
            return;
        }
        window.open(RELEASES_URL, '_blank');
    };

    return (
        <div className="fixed inset-0 z-[220] bg-[#0A0A0B] flex flex-col items-center justify-center p-8 text-center overflow-hidden">
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] bg-sky-500/10 blur-[120px] rounded-full pointer-events-none" />

            <motion.div
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.35 }}
                className="relative z-10 max-w-md w-full rounded-[2rem] bg-[#101116] border border-white/10 p-8 shadow-2xl space-y-6"
            >
                <div className="w-16 h-16 rounded-2xl bg-sky-500/10 border border-sky-500/20 flex items-center justify-center mx-auto text-sky-400">
                    <ArrowDownToLine size={28} />
                </div>

                <div className="space-y-2">
                    <h1 className="text-2xl font-bold text-white tracking-tight">
                        Update Required
                    </h1>
                    <p className="text-xs font-mono uppercase tracking-widest text-white/40">
                        {`Current v${APP_VERSION} · Minimum v${minSupportedVersion}`}
                    </p>
                    <p className="text-sm text-zinc-400 leading-relaxed pt-1">
                        {message || `A newer version of Ghost Writer (v${minSupportedVersion}+) is required to continue.`}
                    </p>
                </div>

                {status === 'downloading' && (
                    <div className="space-y-2">
                        <div className="w-full bg-white/10 h-2 rounded-full overflow-hidden">
                            <div
                                className="bg-accent-primary h-full transition-all duration-200"
                                style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
                            />
                        </div>
                        <p className="text-xs text-white/60 tabular-nums">{`Downloading update... ${Math.round(progress)}%`}</p>
                    </div>
                )}

                {error && (
                    <p className="text-xs text-red-300 bg-red-500/10 border border-red-500/20 rounded-xl py-2.5 px-3">
                        {error}
                    </p>
                )}

                <div className="space-y-3">
                    {status === 'ready' ? (
                        <button
                            type="button"
                            onClick={handleInstall}
                            className="w-full py-3 rounded-xl bg-accent-primary text-[#020205] text-xs font-bold uppercase tracking-widest hover:opacity-90 transition-opacity flex items-center justify-center gap-2"
                        >
                            <RotateCcw size={14} />
                            Restart &amp; Install Update
                        </button>
                    ) : (
                        <button
                            type="button"
                            onClick={handleDownloadUpdate}
                            disabled={status === 'downloading'}
                            className="w-full py-3 rounded-xl bg-accent-primary text-[#020205] text-xs font-bold uppercase tracking-widest hover:opacity-90 transition-opacity disabled:opacity-40 flex items-center justify-center gap-2"
                        >
                            <RefreshCw size={14} className={status === 'downloading' ? 'animate-spin' : ''} />
                            {status === 'downloading' ? 'Downloading...' : 'Download & Install Update'}
                        </button>
                    )}

                    <div className="grid grid-cols-2 gap-3">
                        <button
                            type="button"
                            onClick={handleOpenReleases}
                            className="py-2.5 px-3 rounded-xl bg-white/5 border border-white/10 text-xs text-white/80 hover:bg-white/10 transition-colors flex items-center justify-center gap-1.5"
                        >
                            <ExternalLink size={13} />
                            GitHub Releases
                        </button>
                        <button
                            type="button"
                            onClick={() => void onRefreshAccess()}
                            className="py-2.5 px-3 rounded-xl bg-white/5 border border-white/10 text-xs text-white/80 hover:bg-white/10 transition-colors flex items-center justify-center gap-1.5"
                        >
                            <RefreshCw size={13} />
                            Check Again
                        </button>
                    </div>
                </div>
            </motion.div>
        </div>
    );
};

export default ForceUpdateScreen;
