const GIB = 1024 ** 3;

export type OllamaRuntimeLocation = "local" | "cloud";
export type MemoryEstimateConfidence = "measured" | "high" | "medium" | "low";
export type MemoryEstimateSource =
  | "ollama-runtime"
  | "ollama-model-size"
  | "ollama-parameter-metadata"
  | "model-name-fallback"
  | "unknown";

export interface OllamaMemoryEstimate {
  minimumGiB: number | null;
  recommendedGiB: number | null;
  actualVramGiB: number | null;
  totalRuntimeGiB: number | null;
  confidence: MemoryEstimateConfidence;
  source: MemoryEstimateSource;
  note: string;
}

export interface OllamaModelCatalogEntry {
  name: string;
  runtime: OllamaRuntimeLocation;
  sizeBytes: number | null;
  parameterSize: string | null;
  parameterCount: number | null;
  quantizationLevel: string | null;
  family: string | null;
  loaded: boolean;
  contextLength: number | null;
  memory: OllamaMemoryEstimate | null;
}

interface OllamaModelDetails {
  family?: string;
  parameter_size?: string;
  quantization_level?: string;
}

interface OllamaTagModel {
  name?: string;
  model?: string;
  size?: number;
  remote_host?: string;
  details?: OllamaModelDetails;
}

interface OllamaRunningModel extends OllamaTagModel {
  size_vram?: number;
  context_length?: number;
}

function roundUpTenth(value: number): number {
  return Math.ceil(value * 10) / 10;
}

function bytesToGiB(bytes: number | null | undefined): number | null {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes <= 0) {
    return null;
  }
  return bytes / GIB;
}

export function isOllamaCloudModelName(modelName: string): boolean {
  const normalized = modelName.trim().toLowerCase();
  return normalized.includes(":cloud") || /-cloud(?::[^:]*)?$/.test(normalized);
}

export function isOllamaCloudModel(model: unknown): boolean {
  if (typeof model === "string") {
    return isOllamaCloudModelName(model);
  }

  if (!model || typeof model !== "object") {
    return false;
  }

  const candidate = model as OllamaTagModel;
  const name = String(candidate.name || candidate.model || "");
  return (
    isOllamaCloudModelName(name) ||
    Boolean(candidate.remote_host) ||
    candidate.size === 0
  );
}

export function parseParameterCount(parameterSize?: string | null): number | null {
  const match = parameterSize?.trim().match(/^(\d+(?:\.\d+)?)\s*([KMBT])?$/i);
  if (!match) {
    return null;
  }

  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) {
    return null;
  }

  const multiplier: Record<string, number> = {
    K: 1e3,
    M: 1e6,
    B: 1e9,
    T: 1e12,
  };
  return value * (multiplier[(match[2] || "").toUpperCase()] || 1);
}

function bitsPerParameter(quantizationLevel?: string | null): number | null {
  if (!quantizationLevel) {
    return null;
  }

  const normalized = quantizationLevel.toUpperCase();
  if (normalized.includes("F32")) return 32;
  if (normalized.includes("F16") || normalized.includes("BF16")) return 16;
  if (normalized.includes("Q8")) return 8.5;
  if (normalized.includes("Q6")) return 6.5;
  if (normalized.includes("Q5")) return 5.5;
  if (normalized.includes("Q4")) return 4.5;
  if (normalized.includes("Q3")) return 3.5;
  if (normalized.includes("Q2")) return 2.75;
  return null;
}

function estimateWeightGiB(
  modelName: string,
  sizeBytes?: number | null,
  parameterSize?: string | null,
  quantizationLevel?: string | null
): { weightGiB: number | null; confidence: MemoryEstimateConfidence; source: MemoryEstimateSource } {
  const sizeGiB = bytesToGiB(sizeBytes);
  if (sizeGiB !== null) {
    return { weightGiB: sizeGiB, confidence: "high", source: "ollama-model-size" };
  }

  const parameterCount = parseParameterCount(parameterSize);
  const quantBits = bitsPerParameter(quantizationLevel);
  if (parameterCount && quantBits) {
    return {
      weightGiB: (parameterCount * quantBits / 8) / GIB,
      confidence: "medium",
      source: "ollama-parameter-metadata",
    };
  }

  const nameParameterMatch = modelName.match(/(?:^|[:_-])(\d+(?:\.\d+)?)b(?:$|[:_-])/i);
  if (nameParameterMatch) {
    const fallbackParameterCount = Number(nameParameterMatch[1]) * 1e9;
    return {
      weightGiB: (fallbackParameterCount * 4.5 / 8) / GIB,
      confidence: "low",
      source: "model-name-fallback",
    };
  }

  return { weightGiB: null, confidence: "low", source: "unknown" };
}

export function estimateOllamaMemory(
  modelName: string,
  tagModel: OllamaTagModel,
  runningModel?: OllamaRunningModel
): OllamaMemoryEstimate {
  const actualVramGiB = bytesToGiB(runningModel?.size_vram);
  const totalRuntimeGiB = bytesToGiB(runningModel?.size);
  const weightEstimate = estimateWeightGiB(
    modelName,
    tagModel.size,
    tagModel.details?.parameter_size,
    tagModel.details?.quantization_level
  );

  if (weightEstimate.weightGiB === null) {
    return {
      minimumGiB: null,
      recommendedGiB: null,
      actualVramGiB: actualVramGiB === null ? null : roundUpTenth(actualVramGiB),
      totalRuntimeGiB: totalRuntimeGiB === null ? null : roundUpTenth(totalRuntimeGiB),
      confidence: actualVramGiB === null ? "low" : "measured",
      source: actualVramGiB === null ? "unknown" : "ollama-runtime",
      note: actualVramGiB === null
        ? "Ollama did not provide enough metadata to estimate this model."
        : "Measured from the model currently loaded by Ollama.",
    };
  }

  const minimumGiB = roundUpTenth(weightEstimate.weightGiB * 1.03);
  const recommendedGiB = roundUpTenth(weightEstimate.weightGiB * 1.18 + 0.5);

  return {
    minimumGiB,
    recommendedGiB,
    actualVramGiB: actualVramGiB === null ? null : roundUpTenth(actualVramGiB),
    totalRuntimeGiB: totalRuntimeGiB === null ? null : roundUpTenth(totalRuntimeGiB),
    confidence: actualVramGiB === null ? weightEstimate.confidence : "measured",
    source: actualVramGiB === null ? weightEstimate.source : "ollama-runtime",
    note: actualVramGiB === null
      ? "Range includes model weights plus a runtime reserve. Context length and GPU offload settings can change actual usage."
      : "Current VRAM is measured. The recommended target estimates full-GPU operation with runtime headroom.",
  };
}

export function buildOllamaModelCatalog(
  tagModels: OllamaTagModel[] = [],
  runningModels: OllamaRunningModel[] = []
): OllamaModelCatalogEntry[] {
  const runningByName = new Map<string, OllamaRunningModel>();
  for (const model of runningModels) {
    const name = String(model.name || model.model || "");
    if (name) {
      runningByName.set(name, model);
    }
  }

  return tagModels
    .map((model): OllamaModelCatalogEntry | null => {
      const name = String(model.name || model.model || "").trim();
      if (!name) {
        return null;
      }

      const runtime: OllamaRuntimeLocation = isOllamaCloudModel(model) ? "cloud" : "local";
      const running = runningByName.get(name);
      const parameterSize = model.details?.parameter_size || running?.details?.parameter_size || null;

      return {
        name,
        runtime,
        sizeBytes: typeof model.size === "number" && model.size > 0 ? model.size : null,
        parameterSize,
        parameterCount: parseParameterCount(parameterSize),
        quantizationLevel: model.details?.quantization_level || running?.details?.quantization_level || null,
        family: model.details?.family || running?.details?.family || null,
        loaded: Boolean(running),
        contextLength: typeof running?.context_length === "number" ? running.context_length : null,
        memory: runtime === "cloud" ? null : estimateOllamaMemory(name, model, running),
      };
    })
    .filter((model): model is OllamaModelCatalogEntry => model !== null)
    .sort((a, b) => {
      if (a.runtime !== b.runtime) {
        return a.runtime === "local" ? -1 : 1;
      }
      return a.name.localeCompare(b.name);
    });
}
