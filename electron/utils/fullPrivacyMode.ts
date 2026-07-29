import { LocalSttModelManager } from "../audio/LocalSttModelManager";
import { OllamaProvider, isLikelyVisionModelName } from "../llm/providers/OllamaProvider";
import type { OllamaModelCatalogEntry } from "../llm/ollamaModelCatalog";
import { CredentialsManager } from "../services/CredentialsManager";

export type FullPrivacyStatusError =
  | "missing_local_stt_runtime"
  | "missing_local_stt_model"
  | "ollama_unreachable"
  | "missing_local_text_model"
  | "missing_local_vision_model";

export interface FullPrivacyStatus {
  enabled: boolean;
  activeSttProvider: string;
  localNativeReady: boolean;
  localNativeModelReady: boolean;
  localSttReady: boolean;
  localSttModelReady: boolean;
  localSttDownloading: boolean;
  ollamaReachable: boolean;
  localTextModelReady: boolean;
  localVisionModelReady: boolean;
  activeOllamaModel: string;
  errors: FullPrivacyStatusError[];
}

export function hasLocalTextModel(models: string[]): boolean {
  return models.some((model) => !isLikelyVisionModelName(model));
}

function localCatalogModels(models: OllamaModelCatalogEntry[]): OllamaModelCatalogEntry[] {
  return models.filter(model => model.runtime === "local");
}

export function hasLocalVisionModel(models: string[]): boolean {
  return models.some((model) => isLikelyVisionModelName(model));
}

export function buildFullPrivacyBlockingMessage(
  status: FullPrivacyStatus,
  options: { requiresVision?: boolean; requiresWhisper?: boolean } = {}
): string | null {
  const requiresLocalStt = options.requiresWhisper ?? true;

  if (requiresLocalStt && !status.localSttReady) {
    return "Full Privacy Mode is enabled, but Local Native STT is not ready. Download and select a local model before continuing.";
  }

  if (requiresLocalStt && !status.localSttModelReady) {
    return "Full Privacy Mode is enabled, but the selected Local Native STT model is missing. Download a local model before continuing.";
  }

  if (!status.ollamaReachable) {
    return "Full Privacy Mode is enabled, but Ollama is not running. Start Ollama locally before continuing.";
  }

  if (!status.localTextModelReady) {
    return "Full Privacy Mode is enabled, but no local Ollama text model is installed. Install one with `ollama pull llama3.2` or another local text model.";
  }

  if (options.requiresVision && !status.localVisionModelReady) {
    return "Full Privacy Mode requires a vision-capable local Ollama model for screenshot analysis. Install one with `ollama pull llava:7b` or `ollama pull qwen2.5-vl:7b`.";
  }

  return null;
}

export async function getFullPrivacyStatus(): Promise<FullPrivacyStatus> {
  const creds = CredentialsManager.getInstance();
  const ollamaUrl = process.env.OLLAMA_URL || "http://localhost:11434";
  const localNativeManager = LocalSttModelManager.getInstance();
  const localNativeStatus = localNativeManager.getStatus();

  const ollamaProvider = new OllamaProvider(ollamaUrl, creds.getOllamaModel() || "");
  const ollamaReachable = await ollamaProvider.checkAvailable();
  const ollamaCatalog = ollamaReachable ? await ollamaProvider.getModelCatalog() : [];
  const installedLocalModels = localCatalogModels(ollamaCatalog);
  const installedOllamaModels = installedLocalModels.map(model => model.name);
  const textModels = installedOllamaModels.filter((model) => !isLikelyVisionModelName(model));
  const visionModels = installedOllamaModels.filter((model) => isLikelyVisionModelName(model));

  const storedOllamaModel = creds.getOllamaModel() || "";
  const activeOllamaModel =
    (storedOllamaModel && installedOllamaModels.includes(storedOllamaModel) && storedOllamaModel) ||
    textModels[0] ||
    installedOllamaModels[0] ||
    "";

  const localNativeReady = localNativeManager.isReady();
  const localNativeModelReady = !!localNativeStatus.selectedModel?.isDownloaded;

  const status: FullPrivacyStatus = {
    enabled: creds.getAirGapMode(),
    activeSttProvider: "local-native",
    localNativeReady,
    localNativeModelReady,
    localSttReady: localNativeReady,
    localSttModelReady: localNativeModelReady,
    localSttDownloading: localNativeStatus.isDownloading,
    ollamaReachable,
    localTextModelReady: textModels.length > 0,
    localVisionModelReady: visionModels.length > 0,
    activeOllamaModel,
    errors: [],
  };

  if (!status.localSttReady) {
    status.errors.push("missing_local_stt_runtime");
  }
  if (!status.localSttModelReady) {
    status.errors.push("missing_local_stt_model");
  }
  if (!status.ollamaReachable) {
    status.errors.push("ollama_unreachable");
  }
  if (status.ollamaReachable && !status.localTextModelReady) {
    status.errors.push("missing_local_text_model");
  }
  if (status.ollamaReachable && !status.localVisionModelReady) {
    status.errors.push("missing_local_vision_model");
  }

  return status;
}
