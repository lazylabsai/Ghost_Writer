import React, { useEffect, useMemo, useState } from 'react';
import {
    Activity,
    ChevronDown,
    Cpu,
    FolderOpen,
    Gauge,
    Loader2,
    RefreshCw,
    RotateCcw,
    Search,
    SlidersHorizontal,
    Sparkles,
    X,
} from 'lucide-react';
import { useLocalSttStore } from '../../lib/localSttStore';
import {
    acceleratorLabel,
    adjustModelSpeedScores,
    backendText,
    filterLocalSttModels,
    getActiveModel,
    getGpuDevices,
    getLocalSttModelFamily,
    getLocalSttModelLanguages,
    getRecommendations,
    getRecommendedModel,
    shouldWarnOnnxCpu,
    type LocalSttModelFilter,
} from '../../lib/localSttUi';
import { LocalSttModelRow } from './LocalSttModelRow';

const FILTERS: Array<{ id: LocalSttModelFilter; label: string }> = [
    { id: 'all', label: 'All models' },
    { id: 'ready', label: 'Downloaded' },
    { id: 'multilingual', label: 'Multilingual' },
    { id: 'english', label: 'English support' },
];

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
        clearError,
    } = useLocalSttStore();
    const [query, setQuery] = useState('');
    const [filter, setFilter] = useState<LocalSttModelFilter>('all');
    const [showPerformance, setShowPerformance] = useState(false);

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
    const filteredModels = useMemo(
        () => filterLocalSttModels(adjustedModels, query, filter),
        [adjustedModels, filter, query],
    );

    const quickPicks = [
        { label: 'Fastest', model: recommendations.fastest, icon: Gauge },
        { label: 'Best balance', model: recommendations.balanced, icon: Sparkles },
        { label: 'Most accurate', model: recommendations.accurate, icon: Activity },
    ];

    return (
        <section
            className="relative overflow-hidden rounded-2xl border border-border-subtle bg-[var(--bg-card-alpha)] shadow-[0_18px_55px_rgba(0,0,0,0.16)] backdrop-blur-xl"
            aria-labelledby="local-models-title"
        >
            <div
                className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-[radial-gradient(circle_at_15%_0%,rgba(56,189,248,0.12),transparent_52%),radial-gradient(circle_at_82%_0%,rgba(139,92,246,0.08),transparent_44%)]"
                aria-hidden="true"
            />

            <div className="relative p-5">
                <header className="flex items-start justify-between gap-4">
                    <div className="flex min-w-0 items-start gap-3">
                        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-sky-400/15 bg-sky-400/10 text-sky-300">
                            <Cpu size={17} />
                        </div>
                        <div className="min-w-0">
                            <h4 id="local-models-title" className="text-[15px] font-semibold tracking-[-0.01em] text-text-primary">
                                Local Native Models
                            </h4>
                            <p className="mt-0.5 max-w-2xl text-[11px] leading-relaxed text-text-tertiary">
                                Private, in-process transcription. Choose the model that fits your language, speed, and accuracy needs.
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => refresh()}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-white/[0.025] text-text-tertiary transition-colors hover:border-border-muted hover:text-text-primary"
                        aria-label="Refresh local model status"
                        title="Refresh local model status"
                    >
                        <RefreshCw size={14} />
                    </button>
                </header>

                {status?.storageDir && (
                    <div className="mt-3 flex min-w-0 items-center gap-2 rounded-lg border border-border-subtle bg-black/15 px-3 py-2 text-[10px] text-text-tertiary">
                        <FolderOpen size={12} className="shrink-0 text-text-secondary" />
                        <span className="shrink-0 font-medium text-text-secondary">Model storage</span>
                        <span className="truncate font-mono" title={status.storageDir}>{status.storageDir}</span>
                    </div>
                )}

                <div className="mt-4 rounded-xl border border-sky-400/15 bg-gradient-to-br from-sky-400/[0.075] via-white/[0.018] to-violet-400/[0.045] p-4">
                    <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
                        <div className="min-w-0">
                            <div className="flex items-center gap-2 text-[9px] font-semibold uppercase tracking-[0.16em] text-sky-300">
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]" />
                                Active model
                            </div>
                            <div className="mt-1.5 flex flex-wrap items-center gap-2">
                                <h5 className="text-lg font-semibold tracking-[-0.02em] text-text-primary">
                                    {activeModel?.name || 'No model selected'}
                                </h5>
                                {activeModel && (
                                    <span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.1em] text-emerald-300">
                                        Ready
                                    </span>
                                )}
                            </div>
                            <p className="mt-1 text-[11px] text-text-tertiary">
                                {activeModel
                                    ? `${getLocalSttModelFamily(activeModel)} · ${getLocalSttModelLanguages(activeModel)} · ${activeModel.sizeMb} MB`
                                    : recommendedModel
                                        ? `Recommended: ${recommendedModel.name}`
                                        : 'Download a model to start private transcription.'}
                            </p>
                            <p className="mt-1.5 text-[10px] text-text-secondary">
                                {backendText(modelForBackend, status?.accelerator)}
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={() => benchmarkActiveModel()}
                            disabled={!activeModel?.isDownloaded || benchmarking}
                            className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg border border-border-muted bg-white/[0.045] px-4 text-[11px] font-semibold text-text-primary transition-colors hover:border-sky-400/30 hover:bg-sky-400/10 disabled:opacity-40"
                            title="Benchmarks use a short speech fixture when available. Accuracy is a model estimate unless evaluated on labeled fixtures."
                        >
                            {benchmarking ? <Loader2 size={13} className="animate-spin" /> : <Activity size={13} />}
                            {activeModel?.benchmark?.elapsedMs
                                ? `${activeModel.benchmark.elapsedMs} ms`
                                : 'Benchmark'}
                        </button>
                    </div>
                </div>

                <div className="mt-4">
                    <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-text-tertiary">
                        Quick picks
                    </div>
                    <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
                        {quickPicks.map(({ label, model, icon: Icon }) => (
                            <button
                                key={label}
                                type="button"
                                disabled={!model}
                                onClick={() => model && useOrDownloadModel(model)}
                                className="group flex min-w-0 items-center gap-2.5 rounded-xl border border-border-subtle bg-black/[0.12] px-3 py-2.5 text-left transition-colors hover:border-sky-400/25 hover:bg-sky-400/[0.055] disabled:opacity-40"
                            >
                                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/[0.04] text-text-tertiary transition-colors group-hover:text-sky-300">
                                    <Icon size={13} />
                                </div>
                                <div className="min-w-0">
                                    <div className="text-[9px] font-semibold uppercase tracking-[0.12em] text-text-tertiary">{label}</div>
                                    <div className="truncate text-[11px] font-semibold text-text-primary">{model?.name || 'Unavailable'}</div>
                                </div>
                                <span className="ml-auto shrink-0 text-[9px] text-text-tertiary">
                                    {model?.isDownloaded ? 'Ready' : `${model?.sizeMb || 0} MB`}
                                </span>
                            </button>
                        ))}
                    </div>
                </div>

                <div className="mt-4 overflow-hidden rounded-xl border border-border-subtle bg-black/[0.1]">
                    <button
                        type="button"
                        onClick={() => setShowPerformance((current) => !current)}
                        className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition-colors hover:bg-white/[0.025]"
                        aria-expanded={showPerformance}
                    >
                        <SlidersHorizontal size={14} className="text-text-tertiary" />
                        <div className="min-w-0 flex-1">
                            <div className="text-[11px] font-semibold text-text-primary">Performance settings</div>
                            <div className="truncate text-[10px] text-text-tertiary">
                                Whisper backend: {acceleratorLabel(status?.accelerator?.whisper || 'auto', 'whisper')} · ONNX backend: {acceleratorLabel(status?.accelerator?.ort || 'auto', 'ort')}
                            </div>
                        </div>
                        <ChevronDown size={14} className={`text-text-tertiary transition-transform ${showPerformance ? 'rotate-180' : ''}`} />
                    </button>

                    {showPerformance && (
                        <div className="border-t border-border-subtle px-3.5 py-3.5">
                            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                                <label className="space-y-1.5">
                                    <span className="text-[10px] font-medium text-text-secondary">Whisper backend</span>
                                    <select
                                        value={status?.accelerator?.whisper || 'auto'}
                                        onChange={(event) => setAccelerator({ whisper: event.target.value })}
                                        className="h-9 w-full rounded-lg border border-border-subtle bg-bg-input px-2.5 text-[11px] text-text-primary outline-none focus:border-sky-400/40"
                                    >
                                        {(accelerators?.whisper || ['auto', 'cpu']).map((option: string) => (
                                            <option key={option} value={option}>{acceleratorLabel(option, 'whisper')}</option>
                                        ))}
                                    </select>
                                </label>

                                <label className="space-y-1.5">
                                    <span className="text-[10px] font-medium text-text-secondary">ONNX backend</span>
                                    <select
                                        value={status?.accelerator?.ort || 'auto'}
                                        onChange={(event) => setAccelerator({ ort: event.target.value })}
                                        className="h-9 w-full rounded-lg border border-border-subtle bg-bg-input px-2.5 text-[11px] text-text-primary outline-none focus:border-sky-400/40"
                                    >
                                        {(accelerators?.ort || ['auto', 'cpu']).map((option: string) => (
                                            <option key={option} value={option}>{acceleratorLabel(option, 'ort')}</option>
                                        ))}
                                    </select>
                                </label>

                                {gpuDevices.length > 0 ? (
                                    <label className="space-y-1.5">
                                        <span className="text-[10px] font-medium text-text-secondary">Whisper GPU</span>
                                        <select
                                            value={status?.accelerator?.gpuDevice ?? -1}
                                            onChange={(event) => {
                                                const gpuDevice = Number(event.target.value);
                                                setAccelerator({ whisper: gpuDevice >= 0 ? 'gpu' : 'auto', gpuDevice });
                                            }}
                                            className="h-9 w-full rounded-lg border border-border-subtle bg-bg-input px-2.5 text-[11px] text-text-primary outline-none focus:border-sky-400/40"
                                        >
                                            <option value={-1}>Auto GPU</option>
                                            {gpuDevices.map((device) => {
                                                const totalVramMb = device.totalVramMb ?? device.total_vram_mb ?? 0;
                                                const vram = totalVramMb > 0
                                                    ? ` · ${totalVramMb >= 1024 ? `${(totalVramMb / 1024).toFixed(1)} GB` : `${totalVramMb} MB`}`
                                                    : '';
                                                return <option key={device.id} value={device.id}>{device.name}{vram}</option>;
                                            })}
                                        </select>
                                    </label>
                                ) : (
                                    <div className="flex items-end">
                                        <button
                                            type="button"
                                            onClick={() => resetAccelerators()}
                                            className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-border-subtle bg-white/[0.025] px-3 text-[10px] font-semibold text-text-secondary hover:text-text-primary"
                                        >
                                            <RotateCcw size={12} />
                                            Auto all accelerators
                                        </button>
                                    </div>
                                )}
                            </div>

                            <div className="mt-3 flex flex-col gap-2 text-[10px] leading-relaxed text-text-tertiary md:flex-row md:items-center md:justify-between">
                                <span>
                                    {accelerators?.ort?.includes?.('directml')
                                        ? 'DirectML is the Windows GPU path for ONNX models.'
                                        : 'GPU options appear when supported by the current runtime.'}
                                </span>
                                {gpuDevices.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => resetAccelerators()}
                                        className="inline-flex shrink-0 items-center gap-1.5 font-semibold text-text-secondary hover:text-text-primary"
                                    >
                                        <RotateCcw size={11} />
                                        Auto all accelerators
                                    </button>
                                )}
                            </div>

                            {shouldWarnOnnxCpu(modelForBackend, status?.accelerator, accelerators) && (
                                <div className="mt-3 rounded-lg border border-amber-400/15 bg-amber-400/[0.07] px-3 py-2 text-[10px] text-amber-200">
                                    ONNX is forced to CPU. Select Auto or GPU (DirectML) for better performance.
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {error && (
                    <div className="mt-4 flex items-center gap-3 rounded-xl border border-red-400/15 bg-red-400/[0.07] px-3.5 py-2.5 text-[11px] text-red-200">
                        <span className="min-w-0 flex-1">{error}</span>
                        <button
                            type="button"
                            onClick={clearError}
                            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-red-200/70 hover:bg-red-400/10 hover:text-red-100"
                            aria-label="Dismiss local model error"
                        >
                            <X size={12} />
                        </button>
                    </div>
                )}

                <div className="mt-5 flex flex-col gap-3 border-t border-border-subtle pt-5">
                    <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
                        <div>
                            <h5 className="text-[13px] font-semibold text-text-primary">Model library</h5>
                            <p className="mt-0.5 text-[10px] text-text-tertiary">
                                {adjustedModels.length} models · downloads stay on this PC
                            </p>
                        </div>
                        <div className="relative w-full md:w-[238px]">
                            <Search size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-tertiary" />
                            <input
                                value={query}
                                onChange={(event) => setQuery(event.target.value)}
                                placeholder="Search models or languages"
                                className="h-9 w-full rounded-lg border border-border-subtle bg-black/[0.14] pl-8 pr-3 text-[11px] text-text-primary outline-none placeholder:text-text-tertiary/60 focus:border-sky-400/35"
                                aria-label="Search local speech models"
                            />
                        </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter local speech models">
                        {FILTERS.map((item) => (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => setFilter(item.id)}
                                aria-pressed={filter === item.id}
                                className={`rounded-full border px-3 py-1.5 text-[10px] font-medium transition-colors ${
                                    filter === item.id
                                        ? 'border-sky-400/25 bg-sky-400/10 text-sky-300'
                                        : 'border-border-subtle bg-transparent text-text-tertiary hover:border-border-muted hover:text-text-secondary'
                                }`}
                            >
                                {item.label}
                            </button>
                        ))}
                    </div>

                    {!status ? (
                        <div className="flex min-h-36 items-center justify-center rounded-xl border border-border-subtle bg-black/[0.1] text-[11px] text-text-tertiary">
                            <Loader2 size={14} className="mr-2 animate-spin" />
                            Loading local model library
                        </div>
                    ) : filteredModels.length > 0 ? (
                        <div className="space-y-2">
                            {filteredModels.map((model) => (
                                <LocalSttModelRow
                                    key={model.id}
                                    model={model}
                                    busyModelId={busyModelId}
                                    focused={focusedModelId === model.id}
                                    recommended={model.id === status.recommendedModelId || Boolean(model.isRecommended)}
                                    onFocus={focusModel}
                                    onDownload={downloadModel}
                                    onCancel={cancelDownload}
                                    onDelete={deleteModel}
                                    onUse={useModel}
                                />
                            ))}
                        </div>
                    ) : (
                        <div className="flex min-h-36 flex-col items-center justify-center rounded-xl border border-dashed border-border-muted bg-black/[0.08] px-5 text-center">
                            <Search size={18} className="mb-2 text-text-tertiary" />
                            <div className="text-[12px] font-medium text-text-primary">No matching models</div>
                            <button
                                type="button"
                                onClick={() => {
                                    setQuery('');
                                    setFilter('all');
                                }}
                                className="mt-1 text-[10px] font-semibold text-sky-300 hover:text-sky-200"
                            >
                                Clear search and filters
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </section>
    );
};

export default LocalNativeSttPanel;
