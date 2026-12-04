import React from 'react';
import { Check, Download, Loader2, Play, Trash2, X } from 'lucide-react';
import {
    getDownloadProgressText,
    getLocalSttModelFamily,
    getLocalSttModelLanguages,
    scorePct,
    type LocalSttModelStatus,
} from '../../lib/localSttUi';

interface ScoreMetricProps {
    label: string;
    value: number;
}

const ScoreMetric: React.FC<ScoreMetricProps> = ({ label, value }) => (
    <div className="min-w-[108px]">
        <div className="mb-1 flex items-center justify-between gap-3 text-[10px]">
            <span className="font-medium text-text-tertiary">{label}</span>
            <span className="tabular-nums font-semibold text-text-secondary">{scorePct(value)}</span>
        </div>
        <div className="h-1 overflow-hidden rounded-full bg-white/[0.07]">
            <div
                className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-300 transition-[width] duration-300"
                style={{ width: `${Math.round(value * 100)}%` }}
            />
        </div>
    </div>
);

interface LocalSttModelRowProps {
    model: LocalSttModelStatus;
    busyModelId: string | null;
    focused: boolean;
    recommended: boolean;
    onFocus: (modelId: string) => void;
    onDownload: (modelId: string) => void;
    onCancel: (modelId: string) => void;
    onDelete: (modelId: string) => void;
    onUse: (modelId: string) => void;
}

export const LocalSttModelRow: React.FC<LocalSttModelRowProps> = ({
    model,
    busyModelId,
    focused,
    recommended,
    onFocus,
    onDownload,
    onCancel,
    onDelete,
    onUse,
}) => {
    const busy = busyModelId === model.id || model.isDownloading;
    const active = model.selected && model.isDownloaded;

    return (
        <article
            onMouseEnter={() => onFocus(model.id)}
            className={`group relative rounded-xl border px-4 py-3.5 transition-all duration-200 ${
                active
                    ? 'border-sky-400/35 bg-sky-400/[0.055] shadow-[inset_3px_0_0_rgba(56,189,248,0.75)]'
                    : focused
                        ? 'border-text-tertiary/25 bg-white/[0.025]'
                        : 'border-border-subtle bg-black/[0.12]'
            } hover:border-text-tertiary/30 hover:bg-white/[0.025]`}
        >
            <div className="flex items-start gap-4">
                <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <h5 className="truncate text-[13px] font-semibold text-text-primary">{model.name}</h5>
                        {active && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-sky-400/20 bg-sky-400/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.12em] text-sky-300">
                                <Check size={9} strokeWidth={3} />
                                Active
                            </span>
                        )}
                        {!active && recommended && (
                            <span className="rounded-full border border-violet-400/20 bg-violet-400/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.12em] text-violet-300">
                                Recommended
                            </span>
                        )}
                        {!active && model.isDownloaded && (
                            <span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.12em] text-emerald-300">
                                Ready
                            </span>
                        )}
                    </div>
                    <p className="mt-1 max-w-xl text-[11px] leading-[1.45] text-text-tertiary">
                        {model.description}
                    </p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] font-medium text-text-tertiary">
                        <span>{getLocalSttModelFamily(model)}</span>
                        <span className="h-1 w-1 rounded-full bg-text-tertiary/40" aria-hidden="true" />
                        <span>{getLocalSttModelLanguages(model)}</span>
                        <span className="h-1 w-1 rounded-full bg-text-tertiary/40" aria-hidden="true" />
                        <span>{model.sizeMb} MB</span>
                        {model.benchmark?.elapsedMs && !model.benchmark.error && (
                            <>
                                <span className="h-1 w-1 rounded-full bg-text-tertiary/40" aria-hidden="true" />
                                <span className="text-sky-300">{model.benchmark.elapsedMs} ms measured</span>
                            </>
                        )}
                    </div>
                </div>

                <div className="hidden w-[238px] shrink-0 grid-cols-2 gap-4 md:grid">
                    <ScoreMetric label="Accuracy" value={model.accuracyScore} />
                    <ScoreMetric label="Est. speed" value={model.speedScore} />
                </div>

                <div className="flex min-w-[104px] shrink-0 items-center justify-end gap-1.5">
                    {model.isDownloaded ? (
                        <>
                            <button
                                type="button"
                                onClick={() => onUse(model.id)}
                                disabled={active || busy}
                                className={`inline-flex h-9 min-w-[72px] items-center justify-center gap-1.5 rounded-lg px-3 text-[11px] font-semibold transition-colors disabled:cursor-default ${
                                    active
                                        ? 'border border-sky-400/15 bg-sky-400/10 text-sky-300'
                                        : 'border border-border-muted bg-white/[0.035] text-text-primary hover:border-sky-400/30 hover:bg-sky-400/10'
                                }`}
                            >
                                {active ? <Check size={13} /> : <Play size={12} fill="currentColor" />}
                                {active ? 'In use' : 'Use'}
                            </button>
                            {!active && (
                                <button
                                    type="button"
                                    onClick={() => onDelete(model.id)}
                                    disabled={busy}
                                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-transparent text-text-tertiary transition-colors hover:border-red-400/20 hover:bg-red-400/10 hover:text-red-300 disabled:opacity-40"
                                    aria-label={`Delete ${model.name}`}
                                    title={`Delete ${model.name}`}
                                >
                                    <Trash2 size={13} />
                                </button>
                            )}
                        </>
                    ) : model.isDownloading ? (
                        <button
                            type="button"
                            onClick={() => onCancel(model.id)}
                            className="inline-flex h-9 min-w-[96px] items-center justify-center gap-1.5 rounded-lg border border-border-muted bg-white/[0.035] px-3 text-[11px] font-semibold text-text-primary hover:bg-white/[0.06]"
                        >
                            <X size={12} />
                            Cancel
                        </button>
                    ) : (
                        <button
                            type="button"
                            onClick={() => onDownload(model.id)}
                            disabled={busy}
                            className="inline-flex h-9 min-w-[104px] items-center justify-center gap-1.5 rounded-lg border border-sky-400/20 bg-sky-400/10 px-3 text-[11px] font-semibold text-sky-300 transition-colors hover:border-sky-400/40 hover:bg-sky-400/15 disabled:opacity-40"
                        >
                            {busy ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                            Download
                        </button>
                    )}
                </div>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-3 md:hidden">
                <ScoreMetric label="Accuracy" value={model.accuracyScore} />
                <ScoreMetric label="Est. speed" value={model.speedScore} />
            </div>

            {model.isDownloading && (
                <div className="mt-3">
                    <div className="mb-1.5 flex items-center justify-between text-[10px] text-text-tertiary">
                        <span>{Math.round(model.progress || 0)}% downloaded</span>
                        <span>{getDownloadProgressText(model)}</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                        <div
                            className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-300 transition-[width] duration-300"
                            style={{ width: `${model.progress || 0}%` }}
                        />
                    </div>
                </div>
            )}
        </article>
    );
};
