import React from 'react';

export interface ConnectionTestDebug {
    provider: string;
    elapsedMs?: number;
    request?: unknown;
    response?: unknown;
}

export interface ConnectionTestResult {
    success: boolean;
    error?: string;
    debug?: ConnectionTestDebug;
}

const formatDebugValue = (value: unknown) => {
    if (value === undefined || value === null) return 'No data';
    try {
        return JSON.stringify(value, null, 2);
    } catch {
        return String(value);
    }
};

export const ConnectionDebugDetails: React.FC<{ debug?: ConnectionTestDebug | null }> = ({ debug }) => {
    if (!debug) return null;

    return (
        <details className="mt-3 w-full rounded-lg border border-white/10 bg-black/20 p-3 text-left">
            <summary className="cursor-pointer select-none text-[10px] font-bold uppercase tracking-[0.18em] text-text-secondary">
                Request / response details
                {typeof debug.elapsedMs === 'number' ? ` (${debug.elapsedMs}ms)` : ''}
            </summary>
            <div className="mt-3 space-y-3">
                <div>
                    <div className="mb-1 text-[10px] font-bold uppercase tracking-widest text-text-tertiary">Provider</div>
                    <pre className="max-h-32 overflow-auto rounded-md bg-black/30 p-2 text-[10px] leading-relaxed text-text-primary">
                        {debug.provider}
                    </pre>
                </div>
                <div>
                    <div className="mb-1 text-[10px] font-bold uppercase tracking-widest text-text-tertiary">Sent</div>
                    <pre className="max-h-56 overflow-auto rounded-md bg-black/30 p-2 text-[10px] leading-relaxed text-text-primary">
                        {formatDebugValue(debug.request)}
                    </pre>
                </div>
                <div>
                    <div className="mb-1 text-[10px] font-bold uppercase tracking-widest text-text-tertiary">Received</div>
                    <pre className="max-h-56 overflow-auto rounded-md bg-black/30 p-2 text-[10px] leading-relaxed text-text-primary">
                        {formatDebugValue(debug.response)}
                    </pre>
                </div>
            </div>
        </details>
    );
};

export default ConnectionDebugDetails;
