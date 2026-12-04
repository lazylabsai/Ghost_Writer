export type LocalSttEngineType =
  | 'whisper'
  | 'parakeet'
  | 'moonshine'
  | 'moonshine-streaming'
  | 'sense-voice'
  | 'gigaam'
  | 'canary'
  | 'cohere'
  | string;

export interface LocalSttBenchmarkStatus {
  elapsedMs?: number;
  error?: string;
  testedAt?: string;
  audioSeconds?: number;
}

export interface LocalSttModelStatus {
  id: string;
  name: string;
  description: string;
  engineType: LocalSttEngineType;
  sizeMb: number;
  isDirectory: boolean;
  accuracyScore: number;
  speedScore: number;
  supportsTranslation: boolean;
  supportedLanguages: string[];
  isRecommended?: boolean;
  isDownloaded: boolean;
  isDownloading: boolean;
  partialSize: number;
  downloadedBytes: number;
  totalBytes: number;
  downloadSpeedMbps?: number;
  progress: number;
  selected: boolean;
  error?: string;
  benchmark?: LocalSttBenchmarkStatus;
}

export interface LocalSttAcceleratorSettings {
  whisper?: string;
  ort?: string;
  gpuDevice?: number;
}

export interface LocalSttStatus {
  selectedModelId: string;
  explicitSelectedModelId?: string | null;
  recommendedModelId?: string;
  hasSelectedModel?: boolean;
  selectedModel?: LocalSttModelStatus;
  models: LocalSttModelStatus[];
  isDownloading: boolean;
  storageDir: string;
  accelerator: LocalSttAcceleratorSettings;
}

export interface LocalSttGpuDevice {
  id: number;
  name: string;
  totalVramMb?: number;
  total_vram_mb?: number;
}

export interface AvailableLocalSttAccelerators {
  whisper?: string[];
  ort?: string[];
  gpuDevices?: LocalSttGpuDevice[];
  gpu_devices?: LocalSttGpuDevice[];
  error?: string;
}

export interface LocalSttGpuInfo {
  isNvidia?: boolean;
  vramGB?: number;
  tier?: 'low' | 'medium' | 'high' | string;
}

export interface LocalSttHardwareProfile {
  platform?: string;
  hardwareConcurrency?: number;
}

export interface LocalSttRecommendations {
  fastest: LocalSttModelStatus | null;
  balanced: LocalSttModelStatus | null;
  accurate: LocalSttModelStatus | null;
}

export type LocalSttModelFilter = 'all' | 'ready' | 'multilingual' | 'english';

const BYTES_PER_MIB = 1024 * 1024;
const ONNX_ENGINE_TYPES = new Set([
  'parakeet',
  'moonshine',
  'moonshine-streaming',
  'sense-voice',
  'gigaam',
  'canary',
  'cohere',
]);
const MODEL_FAMILY_LABELS: Record<string, string> = {
  whisper: 'Whisper',
  parakeet: 'Parakeet',
  moonshine: 'Moonshine',
  'moonshine-streaming': 'Moonshine',
  'sense-voice': 'SenseVoice',
  gigaam: 'GigaAM',
  canary: 'Canary',
  cohere: 'Cohere',
};

export const scorePct = (value: number): string => `${Math.round(value * 100)}%`;

export const formatMb = (bytes: number): string => {
  const value = bytes / BYTES_PER_MIB;
  return `${value.toFixed(bytes > 100 * BYTES_PER_MIB ? 0 : 1)}MB`;
};

export const acceleratorLabel = (option: string, family: 'whisper' | 'ort'): string => {
  const labels: Record<string, string> = {
    auto: 'Auto',
    cpu: 'CPU',
    gpu: family === 'whisper' ? 'GPU' : 'GPU',
    cuda: 'GPU (CUDA)',
    directml: 'GPU (DirectML)',
    rocm: 'GPU (ROCm)',
  };
  return labels[option] || option;
};

export const getGpuDevices = (accelerators: AvailableLocalSttAccelerators | null): LocalSttGpuDevice[] => (
  accelerators?.gpuDevices || accelerators?.gpu_devices || []
);

export const usesOrtAccelerator = (model?: Pick<LocalSttModelStatus, 'engineType'>): boolean => (
  !!model && ONNX_ENGINE_TYPES.has(String(model.engineType))
);

export const backendText = (
  model?: Pick<LocalSttModelStatus, 'name' | 'engineType'>,
  accelerator?: LocalSttAcceleratorSettings,
): string => {
  if (!model) return 'Download a model to see its active backend.';
  if (usesOrtAccelerator(model)) {
    return `${model.name} uses ONNX: ${acceleratorLabel(accelerator?.ort || 'auto', 'ort')}`;
  }
  return `${model.name} uses Whisper: ${acceleratorLabel(accelerator?.whisper || 'auto', 'whisper')}`;
};

export const getActiveModel = (status: LocalSttStatus | null): LocalSttModelStatus | undefined => (
  status?.models?.find((model) => model.selected && model.isDownloaded) || status?.selectedModel
);

export const getRecommendedModel = (status: LocalSttStatus | null): LocalSttModelStatus | undefined => (
  status?.models?.find((model) => model.id === status.recommendedModelId || model.isRecommended)
);

export const getRecommendations = (models: LocalSttModelStatus[]): LocalSttRecommendations => ({
  fastest: models.reduce<LocalSttModelStatus | null>((best, model) => (
    !best || model.speedScore > best.speedScore ? model : best
  ), null),
  balanced: models.find((model) => model.isRecommended) || null,
  accurate: models.reduce<LocalSttModelStatus | null>((best, model) => (
    !best || model.accuracyScore > best.accuracyScore ? model : best
  ), null),
});

export const getLocalSttModelFamily = (model: Pick<LocalSttModelStatus, 'engineType'>): string => (
  MODEL_FAMILY_LABELS[String(model.engineType)] || String(model.engineType)
);

export const getLocalSttModelLanguages = (
  model: Pick<LocalSttModelStatus, 'supportedLanguages'>,
): string => (
  model.supportedLanguages.length > 8
    ? 'Multilingual'
    : model.supportedLanguages.join(', ').toUpperCase()
);

export const filterLocalSttModels = (
  models: LocalSttModelStatus[],
  query: string,
  filter: LocalSttModelFilter,
): LocalSttModelStatus[] => {
  const normalizedQuery = query.trim().toLowerCase();
  return models.filter((model) => {
    const matchesQuery = !normalizedQuery || [
      model.name,
      model.description,
      getLocalSttModelFamily(model),
      model.supportedLanguages.join(' '),
    ].join(' ').toLowerCase().includes(normalizedQuery);
    const matchesFilter =
      filter === 'all'
      || (filter === 'ready' && model.isDownloaded)
      || (filter === 'multilingual' && model.supportedLanguages.length > 1)
      || (filter === 'english' && model.supportedLanguages.includes('en'));
    return matchesQuery && matchesFilter;
  });
};

export const shouldWarnOnnxCpu = (
  model: Pick<LocalSttModelStatus, 'engineType'> | undefined,
  accelerator: LocalSttAcceleratorSettings | undefined,
  accelerators: AvailableLocalSttAccelerators | null,
): boolean => (
  usesOrtAccelerator(model) &&
  accelerator?.ort === 'cpu' &&
  !!accelerators?.ort?.includes('directml')
);

export const getBenchmarkDescription = (model?: LocalSttModelStatus): string => {
  const base = 'Benchmarks use a short speech fixture when available. Accuracy is a model estimate unless evaluated on labeled fixtures.';
  if (!model?.benchmark?.audioSeconds) return base;
  return `${base} Last audio: ${model.benchmark.audioSeconds.toFixed(1)}s.`;
};

export const getDownloadProgressText = (model: LocalSttModelStatus): string => {
  const downloadedBytes = model.downloadedBytes || model.partialSize || 0;
  const totalBytes = model.totalBytes || model.sizeMb * BYTES_PER_MIB;
  const speedText = model.downloadSpeedMbps ? ` at ${model.downloadSpeedMbps.toFixed(1)}MB/s` : '';
  return `${formatMb(downloadedBytes)} / ${formatMb(totalBytes)}${speedText}`;
};

export const adjustModelSpeedScores = (
  models: LocalSttModelStatus[],
  accelerator: LocalSttAcceleratorSettings | undefined,
  accelerators: AvailableLocalSttAccelerators | null,
  gpuInfo: LocalSttGpuInfo | null,
  hardware: LocalSttHardwareProfile = {},
): LocalSttModelStatus[] => {
  const platform = hardware.platform || (typeof navigator !== 'undefined' ? navigator.platform : '');
  const isMac = platform.toLowerCase().includes('mac');
  const hasGpu = getGpuDevices(accelerators).length > 0 || isMac || !!gpuInfo?.isNvidia;
  const cpuCores = hardware.hardwareConcurrency || (typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 4) || 4;

  return models.map((model) => {
    const accelerationFamily: 'whisper' | 'ort' = usesOrtAccelerator(model) ? 'ort' : 'whisper';
    const selectedAccelerator = accelerationFamily === 'whisper' ? accelerator?.whisper : accelerator?.ort;
    const isGpuSelected =
      selectedAccelerator === 'gpu' ||
      selectedAccelerator === 'cuda' ||
      selectedAccelerator === 'directml' ||
      selectedAccelerator === 'rocm' ||
      (selectedAccelerator === 'auto' && hasGpu);

    let adjustedSpeed = model.speedScore;
    if (!isGpuSelected) {
      const coreMultiplier = Math.min(1.0, 0.4 + cpuCores / 32);
      if (model.sizeMb > 1500) adjustedSpeed = Math.min(0.2, adjustedSpeed * 0.15 * coreMultiplier);
      else if (model.sizeMb > 1000) adjustedSpeed = Math.min(0.3, adjustedSpeed * 0.25 * coreMultiplier);
      else if (model.sizeMb > 500) adjustedSpeed = Math.min(0.5, adjustedSpeed * 0.5 * coreMultiplier);
      else if (model.sizeMb > 200) adjustedSpeed = Math.min(0.8, adjustedSpeed * 0.8 * coreMultiplier);
      else adjustedSpeed = Math.min(0.95, adjustedSpeed * 0.95 * coreMultiplier);
    } else {
      const vram = gpuInfo?.vramGB || 4;
      const tier = gpuInfo?.tier || (isMac ? 'medium' : 'low');
      let gpuMultiplier = 1.0;
      if (tier === 'high' || vram >= 12) gpuMultiplier = 1.3;
      else if (tier === 'medium' || vram >= 6) gpuMultiplier = 1.1;
      else gpuMultiplier = 0.9;

      if (model.sizeMb > 1500) adjustedSpeed = Math.min(0.9, adjustedSpeed * 1.5 * gpuMultiplier);
      else if (model.sizeMb > 500) adjustedSpeed = Math.min(0.95, adjustedSpeed * 1.2 * gpuMultiplier);
      else adjustedSpeed = Math.min(0.99, adjustedSpeed * gpuMultiplier);
    }

    return { ...model, speedScore: adjustedSpeed };
  });
};
