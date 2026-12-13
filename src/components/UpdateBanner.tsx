import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { RefreshCw } from 'lucide-react';
import { APP_VERSION } from '../lib/appVersion';
import type { AppUpdateInfo } from '../../shared/ipcTypes';
import { createRendererLogger } from '../lib/logger';
const log = createRendererLogger('UpdateBanner');

const UpdateBanner: React.FC = () => {
    const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);
    const [isVisible, setIsVisible] = useState(false);
    const [downloadProgress, setDownloadProgress] = useState(0);
    const [errorMessage, setErrorMessage] = useState('');
    const [status, setStatus] = useState<'idle' | 'available' | 'downloading' | 'ready' | 'error'>('idle');

    useEffect(() => {
        const unsubAvailable = window.electronAPI.onUpdateAvailable((info) => {
            log.info('Update available:', info);
            setUpdateInfo(info);
            setErrorMessage('');
            setStatus((current) => (current === 'downloading' || current === 'ready' ? current : 'available'));
            setIsVisible(true);
        });

        // Listen for download progress
        const unsubProgress = window.electronAPI.onDownloadProgress((progressObj) => {
            setIsVisible(true);
            setStatus('downloading');
            setDownloadProgress(progressObj.percent);
        });

        // Listen for update-downloaded event
        const unsubDownloaded = window.electronAPI.onUpdateDownloaded((info) => {
            log.info('Update ready:', info);
            setUpdateInfo(info);
            setErrorMessage('');
            setStatus('ready');
            setIsVisible(true);
        });

        const unsubError = window.electronAPI.onUpdateError((err) => {
            setStatus((current) => {
                if (current === 'available' || current === 'downloading') {
                    setErrorMessage(err || 'Update check or download failed.');
                    setIsVisible(true);
                    return 'error';
                }
                return current;
            });
        });

        return () => {
            unsubAvailable();
            unsubProgress();
            unsubDownloaded();
            unsubError();
        };
    }, []);

    // Demo mode: Press Cmd+Shift+U to show the banner
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.metaKey && e.shiftKey && e.key.toLowerCase() === 'u') {
                e.preventDefault();
                setUpdateInfo({ version: APP_VERSION });
                setStatus('ready');
                setIsVisible(true);
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, []);

    const handleDownload = async () => {
        log.info('Download button clicked - starting update download...');
        setErrorMessage('');
        setDownloadProgress(0);
        setStatus('downloading');
        try {
            await window.electronAPI.downloadUpdate();
        } catch (err) {
            log.error('downloadUpdate failed:', err);
            setErrorMessage(err instanceof Error ? err.message : 'Failed to start update download.');
            setStatus('error');
        }
    };

    const handleRestart = async () => {
        log.info('Restart button clicked - calling restartAndInstall...');
        try {
            await window.electronAPI.restartAndInstall();
            log.info('restartAndInstall call completed');
        } catch (err) {
            log.error('restartAndInstall failed:', err);
        }
    };

    const handleDismiss = () => {
        setIsVisible(false);
    };

    return (
        <AnimatePresence>
            {isVisible && (
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.3, ease: "easeInOut" }}
                    className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/20 backdrop-blur-[2px]"
                >
                    <motion.div
                        initial={{ opacity: 0, scale: 0.95, y: 10, filter: "blur(10px)" }}
                        animate={{ opacity: 1, scale: 1, y: 0, filter: "none" }}
                        exit={{ opacity: 0, scale: 0.95, y: 10, filter: "blur(10px)" }}
                        transition={{ type: 'spring', damping: 30, stiffness: 400, mass: 1 }}
                        className="w-full max-w-[340px] mx-4"
                    >
                        <div className="relative bg-[#1e1e1eba] backdrop-filter backdrop-blur-xl saturate-[180%] border border-[#ffffff1a] rounded-[20px] shadow-[0_20px_50px_rgba(0,0,0,0.5),0_0_0_1px_rgba(0,0,0,0.2)] overflow-hidden">
                            <div className="p-6 flex flex-col items-center text-center">
                                {/* Subtle Icon */}
                                <div className="mb-4 text-[#ffffffcc] opacity-90">
                                    <RefreshCw size={26} strokeWidth={2} className={status === 'downloading' ? 'animate-spin' : ''} />
                                </div>

                                {/* Typography: Calm, sentence-case, confident */}
                                <h3 className="text-[17px] font-semibold text-[#ffffffe6] mb-1 tracking-tight">
                                    {status === 'downloading'
                                        ? 'Downloading Update...'
                                        : status === 'available'
                                            ? `Update Available${updateInfo?.version ? ` (v${updateInfo.version})` : ''}`
                                            : status === 'error'
                                                ? 'Update Failed'
                                                : 'Update Ready'}
                                </h3>

                                {status === 'downloading' ? (
                                    <div className="w-full mt-2 mb-4">
                                        <div className="w-full bg-white/10 h-1.5 rounded-full overflow-hidden">
                                            <motion.div
                                                className="bg-accent-primary h-full rounded-full"
                                                initial={{ width: 0 }}
                                                animate={{ width: downloadProgress + '%' }}
                                                transition={{ ease: "linear" }}
                                            />
                                        </div>
                                        <p className="text-[11px] text-[#ffffff8a] mt-2 font-medium tabular-nums">{Math.round(downloadProgress)}%</p>
                                    </div>
                                ) : status === 'available' ? (
                                    <p className="text-[13px] text-[#ffffff8a] leading-relaxed mb-6 font-medium">
                                        A new version of Ghost Writer{updateInfo?.version ? ` (v${updateInfo.version})` : ''} is available.<br />
                                        Download now to update.
                                    </p>
                                ) : status === 'error' ? (
                                    <p className="text-[13px] text-red-300 leading-relaxed mb-6 font-medium">
                                        {errorMessage || 'Could not download the update.'}
                                    </p>
                                ) : (
                                    <p className="text-[13px] text-[#ffffff8a] leading-relaxed mb-6 font-medium">
                                        A new version of Ghost Writer is ready.<br />
                                        Install now to update.
                                    </p>
                                )}

                                {/* Buttons: Horizontal, balanced, native feel */}
                                {status === 'available' && (
                                    <div className="flex w-full gap-3">
                                        <button
                                            onClick={handleDismiss}
                                            className="flex-1 py-[6px] text-[13px] font-medium text-[#ffffff99] hover:text-white hover:bg-[#ffffff10] rounded-[8px] transition-all duration-200"
                                        >
                                            Later
                                        </button>

                                        <button
                                            onClick={handleDownload}
                                            className="flex-1 py-[6px] bg-[#0091FF]/70 hover:bg-[#0091FF] active:scale-[0.98] text-[13px] font-medium text-white rounded-[8px] transition-all duration-200 shadow-[0_1px_2px_rgba(0,0,0,0.2)]"
                                        >
                                            Download Update
                                        </button>
                                    </div>
                                )}

                                {status === 'error' && (
                                    <div className="flex w-full gap-3">
                                        <button
                                            onClick={handleDismiss}
                                            className="flex-1 py-[6px] text-[13px] font-medium text-[#ffffff99] hover:text-white hover:bg-[#ffffff10] rounded-[8px] transition-all duration-200"
                                        >
                                            Dismiss
                                        </button>
                                    </div>
                                )}

                                {status === 'ready' && (
                                    <div className="flex w-full gap-3">
                                        <button
                                            onClick={handleDismiss}
                                            className="flex-1 py-[6px] text-[13px] font-medium text-[#ffffff99] hover:text-white hover:bg-[#ffffff10] rounded-[8px] transition-all duration-200"
                                        >
                                            Not now
                                        </button>

                                        <button
                                            onClick={handleRestart}
                                            className="flex-1 py-[6px] bg-[#0091FF]/70 hover:bg-[#0091FF] active:scale-[0.98] text-[13px] font-medium text-white rounded-[8px] transition-all duration-200 shadow-[0_1px_2px_rgba(0,0,0,0.2)]"
                                        >
                                            Install
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
};

export default UpdateBanner;
