import React, { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, RefreshCw, Save } from 'lucide-react';
import type { OllamaModelCatalogEntry } from '../../types/electron';
import { createRendererLogger } from '../../lib/logger';
const log = createRendererLogger('AIModelsSettings');

interface CustomProvider {
    id: string;
    name: string;
    curlCommand: string;
}

interface ModelOption {
    id: string;
    name: string;
}

interface ModelSelectProps {
    value: string;
    options: ModelOption[];
    onChange: (value: string) => void;
    placeholder?: string;
}

interface DetectedGpuInfo {
    name: string;
    vramGB: number;
    tier: string;
    memoryType?: 'dedicated' | 'unified' | 'shared' | 'unknown';
    source?: string;
}

const ModelSelect: React.FC<ModelSelectProps> = ({ value, options, onChange, placeholder = 'Select model' }) => {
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

    const selectedOption = options.find(option => option.id === value);

    return (
        <div className="relative" ref={containerRef}>
            <button
                onClick={() => setIsOpen(!isOpen)}
                className="w-64 bg-white/5 border border-white/10 rounded-xl px-4 py-2 text-xs text-text-primary focus:outline-none focus:border-white/30 flex items-center justify-between hover:bg-white/10 transition-all duration-300 shadow-sm"
                type="button"
            >
                <span className="truncate pr-2 font-bold">{selectedOption?.name || placeholder}</span>
                <ChevronDown size={14} className={`text-text-tertiary transition-transform duration-500 ${isOpen ? 'rotate-180 text-white' : ''}`} />
            </button>

            {isOpen && (
                <div className="absolute top-full right-0 mt-1 w-full bg-bg-elevated border border-border-subtle rounded-lg shadow-xl z-50 max-h-60 overflow-y-auto animated fadeIn">
                    <div className="p-1 space-y-0.5">
                        {options.map(option => (
                            <button
                                key={option.id}
                                onClick={() => {
                                    onChange(option.id);
                                    setIsOpen(false);
                                }}
                                className={`w-full text-left px-3 py-2 text-xs rounded-md flex items-center justify-between group transition-colors ${value === option.id ? 'bg-bg-input hover:bg-bg-elevated text-text-primary' : 'text-text-secondary hover:bg-bg-input hover:text-text-primary'}`}
                                type="button"
                            >
                                <span className="truncate">{option.name}</span>
                                {value === option.id && <Check size={14} className="text-accent-primary shrink-0 ml-2" />}
                            </button>
                        ))}
                        {options.length === 0 && (
                            <div className="px-3 py-2 text-xs text-gray-500 italic">No models available</div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

export const AIModelsSettings: React.FC = () => {
    const [hasStoredKey, setHasStoredKey] = useState<Record<string, boolean>>({});
    const [customProviders, setCustomProviders] = useState<CustomProvider[]>([]);
    const [ollamaModels, setOllamaModels] = useState<OllamaModelCatalogEntry[]>([]);
    const [savedModel, setSavedModel] = useState('gemini');
    const [selectedModel, setSelectedModel] = useState('gemini');
    const [isApplying, setIsApplying] = useState(false);
    const [showApplied, setShowApplied] = useState(false);
    const [gpuInfo, setGpuInfo] = useState<DetectedGpuInfo | null>(null);
    const [applyError, setApplyError] = useState('');

    useEffect(() => {
        const loadSettings = async () => {
            try {
                const [currentConfig, creds, custom, models, gpu] = await Promise.all([
                    window.electronAPI.getCurrentLlmConfig(),
                    window.electronAPI.getStoredCredentials(),
                    window.electronAPI.invoke('get-custom-providers') as Promise<CustomProvider[]>,
                    window.electronAPI.getOllamaModelCatalog(),
                    window.electronAPI.getGpuInfo(),
                ]);

                setHasStoredKey({
                    gemini: creds.hasGeminiKey,
                    groq: creds.hasGroqKey,
                    openai: creds.hasOpenaiKey,
                    claude: creds.hasClaudeKey,
                    nvidia: creds.hasNvidiaKey,
                    deepseek: creds.hasDeepseekKey,
                });
                setCustomProviders(custom || []);
                setOllamaModels(models || []);
                if (gpu.success && gpu.info) {
                    setGpuInfo(gpu.info);
                }

                if (currentConfig.isOllama) {
                    setSavedModel(`ollama-${currentConfig.model}`);
                    setSelectedModel(`ollama-${currentConfig.model}`);
                    return;
                }

                if (currentConfig.provider === 'custom') {
                    const found = custom?.find(entry => entry.id === currentConfig.model || entry.name === currentConfig.model);
                    if (found) {
                        setSavedModel(found.id);
                        setSelectedModel(found.id);
                    }
                    return;
                }

                let id = 'gemini';
                if (currentConfig.provider === 'gemini') id = currentConfig.model === 'gemini-1.5-pro' ? 'gemini-pro' : 'gemini';
                else if (currentConfig.provider === 'openai') id = currentConfig.model;
                else if (currentConfig.provider === 'claude') id = currentConfig.model.includes('sonnet') ? 'claude-sonnet' : 'claude';
                else if (currentConfig.provider === 'groq') id = 'llama';
                else if (currentConfig.provider === 'nvidia') id = 'nvidia';
                else if (currentConfig.provider === 'deepseek') id = 'deepseek';
                else if (currentConfig.provider === 'openrouter') id = currentConfig.model;

                setSavedModel(id);
                setSelectedModel(id);
            } catch (error) {
                log.error('Failed to load AI Models settings:', error);
            }
        };
        loadSettings();
    }, []);

    const modelOptions = useMemo<ModelOption[]>(() => [
        ...(hasStoredKey.gemini ? [{ id: 'gemini', name: 'Gemini Flash (Cloud)' }, { id: 'gemini-pro', name: 'Gemini Pro (Cloud)' }] : []),
        ...(hasStoredKey.openai ? [
            { id: 'gpt-4o-mini', name: 'OpenAI GPT-4o Mini (Cloud)' },
            { id: 'gpt-4o', name: 'OpenAI GPT-4o (Cloud)' },
        ] : []),
        ...(hasStoredKey.claude ? [
            { id: 'claude', name: 'Claude Haiku (Cloud)' },
            { id: 'claude-sonnet', name: 'Claude Sonnet (Cloud)' },
        ] : []),
        ...(hasStoredKey.groq ? [{ id: 'llama', name: 'Groq Llama 3.3 (Cloud)' }] : []),
        ...(hasStoredKey.nvidia ? [{ id: 'nvidia', name: 'NVIDIA API (Cloud)' }] : []),
        ...(hasStoredKey.deepseek ? [{ id: 'deepseek', name: 'DeepSeek (Cloud)' }] : []),
        ...customProviders.map(provider => ({ id: provider.id, name: `${provider.name} (Custom)` })),
        ...ollamaModels.map(model => ({
            id: `ollama-${model.name}`,
            name: `${model.name} (${model.runtime === 'cloud' ? 'Cloud' : 'Local'})`,
        })),
    ], [customProviders, hasStoredKey, ollamaModels]);

    const selectedOllamaModel = selectedModel.startsWith('ollama-')
        ? ollamaModels.find(model => model.name === selectedModel.replace('ollama-', ''))
        : undefined;
    const selectedMemory = selectedOllamaModel?.memory;
    const capacityGiB = gpuInfo && gpuInfo.vramGB > 0 ? gpuInfo.vramGB : null;
    const recommendedGiB = selectedMemory?.recommendedGiB ?? null;
    const minimumGiB = selectedMemory?.minimumGiB ?? null;
    const ratio = capacityGiB && recommendedGiB ? Math.min((recommendedGiB / capacityGiB) * 100, 100) : null;
    const requiresOffload = capacityGiB !== null && minimumGiB !== null && minimumGiB > capacityGiB;
    const nearCapacity = !requiresOffload && capacityGiB !== null && recommendedGiB !== null && recommendedGiB > capacityGiB;
    const capacityLabel = capacityGiB === null
        ? 'Capacity unknown'
        : `${capacityGiB} GiB ${gpuInfo?.memoryType === 'unified' ? 'unified memory' : 'VRAM'}`;

    const handleApply = async () => {
        setIsApplying(true);
        setApplyError('');
        try {
            const result = await window.electronAPI.invoke('set-model', selectedModel) as { success: boolean; error?: string };
            if (!result?.success) {
                setApplyError(result?.error || 'Failed to apply the selected model.');
                return;
            }
            setSavedModel(selectedModel);
            setShowApplied(true);
            setTimeout(() => setShowApplied(false), 3000);
        } catch (error) {
            log.error('Failed to apply model settings:', error);
            setApplyError(error instanceof Error ? error.message : 'Failed to apply the selected model.');
        } finally {
            setIsApplying(false);
        }
    };

    return (
        <div className="space-y-5 animated fadeIn pb-10">
            <div>
                <h3 className="text-sm font-bold text-text-primary mb-1">Default Model for Chat</h3>
                <p className="text-xs text-text-secondary mb-2">Primary model for new chats. Other configured models act as fallbacks.</p>
            </div>

            <div className="relative z-30 bg-white/5 backdrop-blur-3xl rounded-2xl p-6 border border-white/10 flex items-center justify-between shadow-2xl transition-all duration-500 hover:bg-white/[0.07]">
                <div>
                    <label className="block text-xs font-medium text-text-primary uppercase tracking-wide mb-0">Active Model</label>
                    <p className="text-[10px] text-text-secondary">Applies to new chats instantly.</p>
                </div>
                <div className="flex items-center gap-3">
                    {showApplied && (
                        <div className="flex items-center gap-1.5 text-green-500 font-medium text-[10px] animated fadeIn">
                            <Check size={12} />
                            Applied
                        </div>
                    )}
                    <ModelSelect value={selectedModel} options={modelOptions} onChange={setSelectedModel} />
                    {selectedModel !== savedModel && (
                        <button
                            onClick={handleApply}
                            disabled={isApplying}
                            className="px-3 py-1.5 rounded-lg text-xs font-bold bg-accent-primary text-bg-primary hover:bg-accent-secondary disabled:opacity-50 transition-all flex items-center gap-2 shadow-sm hover:shadow-md"
                        >
                            {isApplying ? <RefreshCw size={12} className="animate-spin" /> : <Save size={12} />}
                            Apply
                        </button>
                    )}
                </div>
            </div>

            {applyError && (
                <div className="rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-[11px] text-red-300">
                    {applyError}
                </div>
            )}

            {selectedOllamaModel?.runtime === 'cloud' && (
                <div className="relative z-20 rounded-2xl border border-sky-500/20 bg-sky-500/10 p-6 text-[11px] text-sky-200">
                    <div className="mb-1 text-xs font-bold uppercase tracking-wide">Ollama Cloud</div>
                    This model is processed by Ollama&apos;s cloud service. It does not consume local model VRAM and is blocked by Full Privacy Mode.
                </div>
            )}

            {selectedOllamaModel?.runtime === 'local' && gpuInfo && (
                <div className="relative z-20 bg-white/5 backdrop-blur-3xl rounded-2xl p-6 border border-white/10 mt-4 space-y-4 shadow-xl transition-all duration-500 hover:bg-white/[0.07]">
                    <div className="flex items-center justify-between">
                        <label className="text-xs font-bold text-text-primary uppercase tracking-wide">Local Memory Estimate</label>
                        <span className="text-[10px] text-text-secondary bg-bg-input px-2 py-1 rounded-md border border-border-subtle">{gpuInfo.name}</span>
                    </div>

                    <div className="space-y-4">
                        <div className="space-y-1">
                            <div className="flex justify-between gap-4 text-[11px] font-medium">
                                <span className={requiresOffload ? 'text-red-400' : nearCapacity ? 'text-orange-400' : recommendedGiB ? 'text-emerald-400' : 'text-gray-400'}>
                                    {minimumGiB !== null && recommendedGiB !== null
                                        ? `Estimated full-GPU target: ${minimumGiB}-${recommendedGiB} GiB`
                                        : 'Estimated full-GPU target: Unknown'}
                                </span>
                                <span className="shrink-0 text-text-secondary">{capacityLabel}</span>
                            </div>
                            <div className="w-full h-1.5 bg-bg-input rounded-full overflow-hidden">
                                <div
                                    className={`h-full rounded-full transition-all duration-500 ${requiresOffload ? 'bg-red-500' : nearCapacity ? 'bg-orange-500' : recommendedGiB ? 'bg-emerald-500' : 'bg-gray-500/50'}`}
                                    style={{ width: `${ratio ?? 100}%` }}
                                />
                            </div>
                        </div>

                        {selectedMemory?.actualVramGiB !== null && selectedMemory?.actualVramGiB !== undefined && (
                            <div className="text-[10px] text-text-secondary">
                                Currently measured by Ollama: {selectedMemory.actualVramGiB} GiB VRAM
                                {selectedMemory.totalRuntimeGiB ? ` / ${selectedMemory.totalRuntimeGiB} GiB total runtime memory` : ''}.
                            </div>
                        )}

                        {requiresOffload && (
                            <div className="bg-red-500/10 border border-red-500/20 text-red-300 px-3 py-2 rounded-lg text-[11px] leading-relaxed">
                                This model is larger than the detected accelerator memory. Ollama will likely use partial CPU/RAM offload, which can substantially reduce generation speed.
                            </div>
                        )}
                        {!requiresOffload && nearCapacity && (
                            <div className="bg-orange-500/10 border border-orange-500/20 text-orange-300 px-3 py-2 rounded-lg text-[11px] leading-relaxed">
                                The model may run, but full GPU offload is not guaranteed at the current context length. Close GPU-heavy applications or reduce context if generation is slow.
                            </div>
                        )}
                        {!requiresOffload && !nearCapacity && recommendedGiB !== null && capacityGiB !== null && (
                            <div className="text-[10px] text-text-secondary italic">
                                The detected memory is within the recommended range for full GPU offload.
                            </div>
                        )}

                        <div className="text-[10px] text-text-secondary italic">
                            {selectedMemory?.note || 'Ollama did not provide enough metadata for a reliable estimate.'}
                            {selectedOllamaModel.parameterSize ? ` Model: ${selectedOllamaModel.parameterSize}` : ''}
                            {selectedOllamaModel.quantizationLevel ? `, ${selectedOllamaModel.quantizationLevel}` : ''}.
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
