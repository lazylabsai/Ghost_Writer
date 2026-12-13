import { create } from 'zustand';
import type {
  AvailableLocalSttAccelerators,
  LocalSttAcceleratorSettings,
  LocalSttGpuInfo,
  LocalSttModelStatus,
  LocalSttStatus,
} from './localSttUi';

interface LocalSttStoreState {
  status: LocalSttStatus | null;
  accelerators: AvailableLocalSttAccelerators | null;
  gpuInfo: LocalSttGpuInfo | null;
  busyModelId: string | null;
  focusedModelId: string | null;
  benchmarking: boolean;
  error: string;
  initialized: boolean;
  refresh: () => Promise<void>;
  initialize: () => Promise<void>;
  downloadModel: (modelId: string) => Promise<void>;
  cancelDownload: (modelId: string) => Promise<void>;
  deleteModel: (modelId: string) => Promise<void>;
  useModel: (modelId: string) => Promise<void>;
  useOrDownloadModel: (model: LocalSttModelStatus) => Promise<void>;
  setAccelerator: (patch: LocalSttAcceleratorSettings) => Promise<void>;
  resetAccelerators: () => Promise<void>;
  benchmarkActiveModel: () => Promise<void>;
  focusModel: (modelId: string) => void;
  clearError: () => void;
}

let unsubscribeLocalSttStatus: (() => void) | null = null;

const getActionErrorMessage = (error: unknown): string => (
  error instanceof Error ? error.message : String(error)
);

const getElectronApi = () => {
  if (typeof window === 'undefined') return null;
  return window.electronAPI;
};

export const useLocalSttStore = create<LocalSttStoreState>((set, get) => ({
  status: null,
  accelerators: null,
  gpuInfo: null,
  busyModelId: null,
  focusedModelId: null,
  benchmarking: false,
  error: '',
  initialized: false,

  refresh: async () => {
    const electronAPI = getElectronApi();
    if (!electronAPI) return;

    const [modelStatus, acceleratorStatus, gpuResult] = await Promise.all([
      electronAPI.getLocalSttModelStatus?.(),
      electronAPI.getAvailableSttAccelerators?.(),
      electronAPI.getGpuInfo?.(),
    ]);

    set({
      status: modelStatus || get().status,
      accelerators: acceleratorStatus || get().accelerators,
      gpuInfo: gpuResult?.success ? gpuResult.info : get().gpuInfo,
    });
  },

  initialize: async () => {
    if (get().initialized) return;
    set({ initialized: true });

    const electronAPI = getElectronApi();
    if (electronAPI?.onLocalSttModelStatus && !unsubscribeLocalSttStatus) {
      unsubscribeLocalSttStatus = electronAPI.onLocalSttModelStatus((status: LocalSttStatus) => {
        set({ status });
      });
    }

    try {
      await get().refresh();
    } catch (error) {
      set({ error: getActionErrorMessage(error) });
    }
  },

  downloadModel: async (modelId: string) => {
    await runModelAction(set, get, modelId, () => getElectronApi()?.downloadLocalSttModel?.(modelId));
  },

  cancelDownload: async (modelId: string) => {
    await runModelAction(set, get, modelId, () => getElectronApi()?.cancelLocalSttModelDownload?.(modelId));
  },

  deleteModel: async (modelId: string) => {
    await runModelAction(set, get, modelId, () => getElectronApi()?.deleteLocalSttModel?.(modelId));
  },

  useModel: async (modelId: string) => {
    await runModelAction(set, get, modelId, () => getElectronApi()?.setLocalSttModel?.(modelId));
  },

  useOrDownloadModel: async (model: LocalSttModelStatus) => {
    if (model.isDownloaded) {
      await get().useModel(model.id);
      return;
    }
    await get().downloadModel(model.id);
  },

  setAccelerator: async (patch: LocalSttAcceleratorSettings) => {
    set({ error: '' });
    try {
      const result = await getElectronApi()?.setSttAccelerator?.(patch);
      if (!result?.success) {
        set({ error: result?.error || 'Could not update accelerator settings.' });
      }
      await get().refresh();
    } catch (error) {
      set({ error: getActionErrorMessage(error) });
    }
  },

  resetAccelerators: async () => {
    await get().setAccelerator({ whisper: 'auto', ort: 'auto', gpuDevice: -1 });
  },

  benchmarkActiveModel: async () => {
    set({ benchmarking: true, error: '' });
    try {
      const activeModel = get().status?.models?.find((model) => model.selected && model.isDownloaded) || get().status?.selectedModel;
      const modelIds = activeModel ? [activeModel.id] : undefined;
      const result = await getElectronApi()?.benchmarkLocalSttModels?.(modelIds);
      if (!result?.success) {
        set({ error: result?.error || 'Benchmark failed.' });
      }
      await get().refresh();
    } catch (error) {
      set({ error: getActionErrorMessage(error) });
    } finally {
      set({ benchmarking: false });
    }
  },

  focusModel: (modelId: string) => {
    set({ focusedModelId: modelId });
  },

  clearError: () => {
    set({ error: '' });
  },
}));

async function runModelAction(
  set: (patch: Partial<LocalSttStoreState>) => void,
  get: () => LocalSttStoreState,
  modelId: string,
  action: () => Promise<{ success: boolean; error?: string } | undefined> | undefined,
): Promise<void> {
  set({ busyModelId: modelId, error: '' });
  try {
    const result = await action();
    if (!result?.success) {
      set({ error: result?.error || 'Local STT action failed.' });
    }
    await get().refresh();
  } catch (error) {
    set({ error: getActionErrorMessage(error) });
  } finally {
    set({ busyModelId: null });
  }
}
