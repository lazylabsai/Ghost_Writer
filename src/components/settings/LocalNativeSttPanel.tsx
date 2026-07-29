import React, { useEffect, useMemo } from 'react';
import { Activity, Check, Cpu, Download, Loader2, Play, RotateCcw, Trash2, X } from 'lucide-react';
import { useLocalSttStore } from '../../lib/localSttStore';
import {
    acceleratorLabel,
    adjustModelSpeedScores,
    backendText,
    getActiveModel,
    getBenchmarkDescription,
    getDownloadProgressText,
    getGpuDevices,
    getRecommendations,
    getRecommendedModel,
    scorePct,
    shouldWarnOnnxCpu,
    usesOrtAccelerator,
} from '../../lib/localSttUi';

export const LocalNativeSttPanel: React.FC = () => {
    const {
        status,
        accelerators,
        gpuInfo,
        busyModelId,
        focusedModelId,
        benchmarking,
        error,
        initialize,
        refresh,
        downloadModel,
        cancelDownload,
        deleteModel,
        useModel,
        useOrDownloadModel,
        setAccelerator,
        resetAccelerators,
        benchmarkActiveModel,
        focusModel,
    } = useLocalSttStore();

    useEffect(() => {
        initialize();
    }, [initialize]);

    const gpuDevices = useMemo(() => getGpuDevices(accelerators), [accelerators]);
    const hardwareProfile = useMemo(() => ({
        platform: typeof navigator !== 'undefined' ? navigator.platform : '',
        hardwareConcurrency: typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 4,
    }), []);
    const adjustedModels = useMemo(() => adjustModelSpeedScores(
        status?.models || [],
        status?.accelerator,
        accelerators,
        gpuInfo,
        hardwareProfile,
    ), [status?.models, status?.accelerator, accelerators, gpuInfo, hardwareProfile]);
    const activeModel = useMemo(() => getActiveModel(status), [status]);
    const recommendedModel = useMemo(() => getRecommendedModel(status), [status]);
    const recommendations = useMemo(() => getRecommendations(adjustedModels), [adjustedModels]);
    const modelForBackend = activeModel || recommendedModel;

    return (
        <div className="bg-[var(--bg-card-alpha)] backdrop-blur-xl rounded-xl border border-border-subtle p-4 space-y-4 relative" style={{ zIndex: 80 }}>
            <div className="flex items-start justify-between gap-3">
                <div>
                    <div className="flex items-center gap-2 mb-1">
                        <Cpu size={16} className="text-accent-primary" />
                        <h4 className="text-sm font-semibold text-text-primary">Local Native Models</h4>
                    </div>
                    <p className="text-[11px] text-text-tertiary">
                        Warm in-process STT using the OTT-style native engine. Whisper and Parakeet are model families inside this unified local provider.
                    </p>
                    {status?.storageDir && (
                        <p className="mt-1 text-[10px] text-text-tertiary font-mono truncate max-w-xl" title={status.storageDir}>
                            {status.storageDir}
                        </p>
                    )}
                </div>
                <button
                    onClick={() => refresh()}
                    className="p-2 rounded-lg bg-bg-input border border-border-subtle text-text-secondary hover:text-text-primary transition-colors"
                    title="Refresh local model status"
                >
                    <RotateCcw size={14} />
                </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                {[
                    { label: 'Fastest', model: recommendations.fastest },
                    { label: 'Balanced', model: recommendations.balanced },
                    { label: 'Most Accurate', model: recommendations.accurate },
                ].map((item) => (
                    <button
                        key={item.label}
                        type="button"
                        disabled={!item.model}
                        onClick={() => item.model && useOrDownloadModel(item.model)}
                        className="rounded-lg border border-border-subtle bg-bg-input px-3 py-2 text-left disabled:opacity-50 hover:bg-bg-elevated transition-colors"
                    >
                        <div className="text-[9px] uppercase tracking-widest text-text-tertiary font-bold">{item.label}</div>
                        <div className="text-xs text-text-primary font-semibold truncate">{item.model?.name || 'Unavailable'}</div>
                        <div className="text-[10px] text-text-tertiary mt-0.5">
                            {item.model?.isDownloaded ? 'Ready to use' : 'Download required'}
                        </div>
                    </button>
                ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="rounded-lg border border-border-subtle bg-bg-input p-3">
                    <div className="text-[10px] uppercase tracking-widest text-text-tertiary font-bold mb-1">Active model</div>
                    <div className="text-sm font-semibold text-text-primary">{activeModel?.name || 'No downloaded model selected'}</div>
                    <div className="text-[11px] text-text-tertiary">
                        {activeModel
                            ? `${activeModel.engineType} ready`
                            : recommendedModel
                                ? `Recommended: ${recommendedModel.name}`
                                : 'Download a model to begin'}
                    </div>
                </div>
                <div className="rounded-lg border border-border-subtle bg-bg-input p-3">
                    <div className="text-[10px] uppercase tracking-widest text-text-tertiary font-bold mb-1">Accelerators</div>
                    <div className="mb-1 text-[9px] uppercase tracking-widest text-text-tertiary font-bold">Whisper backend</div>
                    <div className={gpuDevices.length > 0 ? 'grid grid-cols-2 gap-2' : ''}>
                        <select
                            value={status?.accelerator?.whisper || 'auto'}
                            onChange={(event) => setAccelerator({ whisper: event.target.value })}
                            className="w-full min-w-0 bg-bg-card border border-border-subtle rounded-md px-2 py-1 text-xs text-text-primary"
                        >
                            {(accelerators?.whisper || ['auto', 'cpu']).map((option: string) => (
                                <option key={option} value={option}>{acceleratorLabel(option, 'whisper')}</option>
                            ))}
                        </select>
                        {gpuDevices.length > 0 && (
                            <select
                                value={status?.accelerator?.gpuDevice ?? -1}
                                onChange={(event) => {
                                    const gpuDevice = Number(event.target.value);
                                    setAccelerator({ whisper: gpuDevice >= 0 ? 'gpu' : 'auto', gpuDevice });
                                }}
                                className="min-w-0 bg-bg-card border border-border-subtle rounded-md px-2 py-1 text-xs text-text-primary"
                                title="Whisper GPU device"
                            >
                                <option value={-1}>Auto GPU</option>
                                {gpuDevices.map((device) => {
                                    const totalVramMb = device.totalVramMb ?? device.total_vram_mb ?? 0;
                                    const vram = totalVramMb > 0 ? ` (${totalVramMb >= 1024 ? `${(totalVramMb / 1024).toFixed(1)}GB` : `${totalVramMb}MB`})` : '';
                                    return (
                                        <option key={device.id} value={device.id}>
                                            {device.name}{vram}
                                        </option>
                                    );
                                })}
                            </select>
                        )}
                    </div>
                    <div className="mt-2 text-[9px] uppercase tracking-widest text-text-tertiary font-bold">ONNX backend</div>
                    <div className="mt-2">
                        <select
                            value={status?.accelerator?.ort || 'auto'}
                            onChange={(event) => setAccelerator({ ort: event.target.value })}
                            className="w-full bg-bg-card border border-border-subtle rounded-md px-2 py-1 text-xs text-text-primary"
                        >
                            {(accelerators?.ort || ['auto', 'cpu']).map((option: string) => (
                                <option key={option} value={option}>{acceleratorLabel(option, 'ort')}</option>
                            ))}
                        </select>
                    </div>
                    <button
                        type="button"
                        onClick={() => resetAccelerators()}
                        className="mt-2 w-full rounded-md border border-border-subtle bg-bg-card px-2 py-1 text-[10px] font-bold text-text-secondary hover:text-text-primary transition-colors"
                    >
                        Auto all accelerators
                    </button>
                    <div className="mt-2 text-[10px] text-text-tertiary leading-snug">
                        <div>{backendText(modelForBackend, status?.accelerator)}</div>
                        <div className="mt-1">
                            {accelerators?.ort?.includes?.('directml')
                                ? 'DirectML is the Windows GPU path for ONNX models.'
                                : 'GPU options appear only when this build/runtime reports them.'}
                        </div>
                        {shouldWarnOnnxCpu(modelForBackend, status?.accelerator, accelerators) && (
                            <div className="mt-1 text-amber-300">ONNX is forced to CPU. Select Auto or GPU (DirectML) for GPU acceleration.</div>
                        )}
                    </div>
                </div>
                <div className="rounded-lg border border-border-subtle bg-bg-input p-3">
                    <div className="text-[10px] uppercase tracking-widest text-text-tertiary font-bold mb-1">Benchmark</div>
                    <button
                        onClick={() => benchmarkActiveModel()}
                        disabled={!activeModel?.isDownloaded || benchmarking}
                        className="w-full px-3 py-1.5 rounded-md bg-accent-primary text-bg-primary text-xs font-bold disabled:opacity-50 flex items-center justify-center gap-2"
                    >
                        {benchmarking ? <Loader2 size={13} className="animate-spin" /> : <Activity size={13} />}
                        {activeModel?.benchmark?.elapsedMs ? `${activeModel.benchmark.elapsedMs}ms` : 'Run'}
                    </button>
                    <div className="mt-2 text-[10px] text-text-tertiary leading-snug">
                        {getBenchmarkDescription(activeModel)}
                    </div>
                </div>
            </div>

            {error && (
                <div className="rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                    {error}
                </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {adjustedModels.map((model) => {
                    const isBusy = busyModelId === model.id || model.isDownloading;
                    const selectedAndReady = model.selected && model.isDownloaded;
                    const isRecommended = !selectedAndReady && (model.id === status?.recommendedModelId || model.isRecommended);
                    const isFocused = focusedModelId === model.id;
                    return (
                        <div
                            key={model.id}
                            role="button"
                            tabIndex={0}
                            onMouseEnter={() => focusModel(model.id)}
                            onFocus={() => focusModel(model.id)}
                            onClick={() => focusModel(model.id)}
                            onKeyDown={(event) => {
                                if (event.key === 'Enter' || event.key === ' ') {
                                    event.preventDefault();
                                    focusModel(model.id);
                                }
                            }}
                            className={`rounded-lg border p-3 bg-bg-input ${
                                selectedAndReady
                                    ? 'border-accent-primary/60'
                                    : isFocused
                                        ? 'border-text-tertiary/60 bg-bg-elevated'
                                        : 'border-border-subtle'
                            } hover:border-text-tertiary/50 hover:bg-bg-elevated/70 focus:outline-none focus:border-text-tertiary/60 transition-colors`}
                        >
                            <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                    <div className="flex items-center gap-2">
                                        <h5 className="text-sm font-semibold text-text-primary truncate">{model.name}</h5>
                                        {selectedAndReady && <Check size={13} className="text-accent-primary shrink-0" />}
                                        {isRecommended && (
                                            <span className="rounded border border-border-subtle bg-bg-card px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-widest text-text-tertiary shrink-0">
                                                Recommended
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-[11px] text-text-tertiary mt-1 line-clamp-2">{model.description}</p>
                                </div>
                                <div className="text-[10px] text-text-tertiary font-bold uppercase shrink-0">{model.sizeMb}MB</div>
                            </div>

                            <div className="mt-3 flex flex-col gap-1 text-[10px] text-text-secondary">
                                {(model.accuracyScore > 0 || model.speedScore > 0) && (
                                    <div className="space-y-1">
                                        <div className="flex items-center gap-2">
                                            <span className="w-20 text-right uppercase tracking-widest font-bold">Accuracy</span>
                                            <div className="flex-1 h-1.5 bg-border-subtle rounded-full overflow-hidden">
                                                <div className="h-full bg-accent-primary rounded-full transition-all" style={{ width: `${model.accuracyScore * 100}%` }} />
                                            </div>
                                            <span className="w-10 text-left tabular-nums text-text-muted">{scorePct(model.accuracyScore)}</span>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <span className="w-20 text-right uppercase tracking-widest font-bold">Est. speed</span>
                                            <div className="flex-1 h-1.5 bg-border-subtle rounded-full overflow-hidden">
                                                <div className="h-full bg-accent-primary rounded-full transition-all" style={{ width: `${model.speedScore * 100}%` }} />
                                            </div>
                                            <span className="w-10 text-left tabular-nums text-text-muted">{scorePct(model.speedScore)}</span>
                                        </div>
                                    </div>
                                )}
                                <div className="mt-1 flex items-center gap-2 uppercase tracking-widest font-bold">
                                    <span className="w-20 text-right">Languages</span>
                                    <span>{model.supportedLanguages.length > 8 ? 'Multi' : model.supportedLanguages.join(', ')}</span>
                                </div>
                            </div>

                            {model.benchmark?.elapsedMs && !model.benchmark.error && (
                                <div className="mt-2 text-[10px] text-accent-primary">
                                    Measured on this device: {model.benchmark.elapsedMs}ms
                                </div>
                            )}

                            {model.isDownloading && (
                                <div className="mt-3 space-y-1.5">
                                    <div className="flex items-center justify-between text-[10px] text-text-tertiary">
                                        <span>{model.progress || 0}% downloaded</span>
                                        <span>{getDownloadProgressText(model)}</span>
                                    </div>
                                    <div className="h-1.5 rounded-full bg-bg-card overflow-hidden">
                                        <div className="h-full bg-accent-primary transition-all" style={{ width: `${model.progress || 0}%` }} />
                                    </div>
                                </div>
                            )}

                            <div className="mt-3 flex gap-2">
                                {model.isDownloaded ? (
                                    <>
                                        <button
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                useModel(model.id);
                                            }}
                                            disabled={model.selected || isBusy}
                                            className="flex-1 px-3 py-1.5 rounded-md bg-bg-card border border-border-subtle text-xs text-text-primary disabled:opacity-50 flex items-center justify-center gap-2"
                                        >
                                            {model.selected ? <Check size={12} /> : <Play size={12} />}
                                            {model.selected ? 'In use' : 'Use'}
                                        </button>
                                        <button
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                deleteModel(model.id);
                                            }}
                                            disabled={isBusy}
                                            className="px-3 py-1.5 rounded-md bg-red-500/10 border border-red-500/20 text-xs text-red-300 disabled:opacity-50"
                                            title="Delete local model"
                                        >
                                            <Trash2 size={12} />
                                        </button>
                                    </>
                                ) : model.isDownloading ? (
                                    <button
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            cancelDownload(model.id);
                                        }}
                                        className="w-full px-3 py-1.5 rounded-md bg-bg-card border border-border-subtle text-xs text-text-primary flex items-center justify-center gap-2"
                                    >
                                        <X size={12} /> Cancel {model.progress || 0}%
                                    </button>
                                ) : (
                                    <button
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            downloadModel(model.id);
                                        }}
                                        disabled={isBusy}
                                        className="w-full px-3 py-1.5 rounded-md bg-accent-primary text-bg-primary text-xs font-bold disabled:opacity-50 flex items-center justify-center gap-2"
                                    >
                                        {isBusy ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />}
                                        Download
                                    </button>
                                )}
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
};

export default LocalNativeSttPanel;
