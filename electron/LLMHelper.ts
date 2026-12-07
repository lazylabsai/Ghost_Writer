import { EventEmitter } from 'events';
import { GoogleGenAI, type ContentListUnion, type GenerateContentParameters, type GenerateContentResponse, type Part } from "@google/genai";
import { Anthropic } from "@anthropic-ai/sdk";
import type { OpenRouterModelEntry } from "../shared/ipcTypes";
import { getErrorMessage } from "../shared/errorUtils";
import OpenAI from "openai";
import Groq from "groq-sdk";
import fs from "fs";
import path from "path";
import crypto from "crypto";

import { GeminiProvider } from "./llm/providers/GeminiProvider";
import { OllamaProvider, isLikelyVisionModelName } from "./llm/providers/OllamaProvider";
import { isOllamaCloudModelName, type OllamaModelCatalogEntry } from "./llm/ollamaModelCatalog";
import { OpenAICompatProvider } from "./llm/providers/OpenAICompatProvider";
import { ClaudeProvider } from "./llm/providers/ClaudeProvider";
import { GroqProvider } from "./llm/providers/GroqProvider";
import { CustomCurlProvider } from "./llm/providers/CustomCurlProvider";
import { ILLMProvider, ChatPayload, estimateTokens } from "./llm/providers/ILLMProvider";
import { AnalyticsManager } from "./services/AnalyticsManager";
import { ScreenshotSessionContext } from "./llm/ScreenshotSessionContext";

import { CustomProvider } from "./types/customProviders";
import { GPUHelper, GPUInfo } from "./utils/GPUHelper";
import { MultimodalHelper } from "./utils/MultimodalHelper";
import { buildFullPrivacyBlockingMessage, getFullPrivacyStatus } from "./utils/fullPrivacyMode";
import {
  ANSWER_CAPABILITY_FIXTURES,
  ANSWER_CAPABILITY_VERSION,
  validateAnswerCapability,
} from "../shared/answerValidation";

import {
  UNIVERSAL_SYSTEM_PROMPT,
  UNIVERSAL_ASSIST_PROMPT,
  IMAGE_ANALYSIS_PROMPT,
  GEMINI_PRO_MODEL,
  GEMINI_FLASH_MODEL
} from "./llm/prompts";

export const OPENAI_MODEL = "gpt-4o-mini";
export const CLAUDE_MODEL = "claude-3-5-haiku-latest";
export const DEEPSEEK_MODEL = "deepseek-reasoner";
export const RUNPOD_MODEL = "openai/runpod-model";
export const NVIDIA_MODEL = "meta/llama-3.3-70b-instruct";
const GROQ_MODEL = "llama-3.3-70b-versatile";
const CLAUDE_SONNET_MODEL = "claude-3-5-sonnet-latest";

// Let the provider handle its own config, orchestrator shouldn't hardcode if possible
// We keep it for the OpenAI/Claude instances for now
const SCREENSHOT_VISION_PROXY_TIMEOUT_MS = 20000;

type PreparedChatPayload = {
  payload: ChatPayload;
  cleanupPaths: string[];
};

type ConnectionTestDebug = {
  provider: string;
  elapsedMs?: number;
  request?: unknown;
  response?: unknown;
};

type ConnectionTestResult = {
  success: boolean;
  error?: string;
  debug?: ConnectionTestDebug;
};

export class LLMHelper extends EventEmitter {
  private apiKey: string = ""
  private client: GoogleGenAI | null = null
  private geminiModel: string = GEMINI_FLASH_MODEL
  private currentModelId: string = GEMINI_FLASH_MODEL

  private useOllama: boolean = false
  private ollamaUrl: string = "http://localhost:11434"
  private ollamaModel: string = ""

  private groqApiKey: string = ""
  private groqClient: Groq | null = null

  private openaiApiKey: string = ""
  private openaiClient: OpenAI | null = null

  private claudeApiKey: string = ""
  private claudeClient: Anthropic | null = null

  private nvidiaApiKey: string = ""
  private nvidiaClient: OpenAI | null = null

  private deepseekApiKey: string = ""
  private deepseekClient: OpenAI | null = null
  
  private openrouterApiKey: string = ""
  private openrouterClient: OpenAI | null = null
  private openrouterModelsCache: { models: OpenRouterModelEntry[], timestamp: number } | null = null;

  private gpuInfo: GPUInfo | null = null
  private isInitializing: boolean = false
  private initPromise: Promise<void> | null = null

  private customProvider: CustomProvider | null = null;
  private airGapMode: boolean = false;
  private screenshotSessionContext = new ScreenshotSessionContext();
  private answerCapabilityCache = new Map<string, { checkedAt: number; result: ConnectionTestResult }>();
  private pendingAnswerCapabilityChecks = new Map<string, Promise<ConnectionTestResult>>();

  constructor(apiKey: string = "") {
    super()
    if (apiKey) {
      this.setApiKey(apiKey)
    }

    try {
      const { CredentialsManager } = require('./services/CredentialsManager');
      this.airGapMode = CredentialsManager.getInstance().getAirGapMode();
    } catch {
      this.airGapMode = false;
    }

    this.initializeGPUAndOllama()
  }

  // ─── INITIALIZATION ───────────────────────────────────────────────

  private async initializeGPUAndOllama() {
    if (this.isInitializing) return this.initPromise
    this.isInitializing = true

    this.initPromise = (async () => {
      try {
        this.gpuInfo = await GPUHelper.detectGPU()
        const provider = new OllamaProvider(this.ollamaUrl, this.ollamaModel)
        await provider.initializeModel()
        this.ollamaModel = provider.getModel() || this.ollamaModel
      } catch (error) {
        console.warn("[LLMHelper] Non-critical error initializing GPU/Ollama:", error)
      } finally {
        this.isInitializing = false
      }
    })()

    return this.initPromise
  }

  // ─── GETTERS & SETTERS ────────────────────────────────────────────

  public setApiKey(apiKey: string): void {
    if (!apiKey) {
      this.apiKey = "";
      this.client = null;
      return;
    }
    this.apiKey = apiKey
    this.client = new GoogleGenAI({
      apiKey: apiKey,
      httpOptions: { apiVersion: "v1alpha" }
    })
  }

  public setGroqApiKey(apiKey: string): void {
    if (!apiKey) {
      this.groqApiKey = "";
      this.groqClient = null;
      return;
    }
    this.groqApiKey = apiKey;
    this.groqClient = new Groq({ apiKey, dangerouslyAllowBrowser: true });
    GroqProvider.resolveModel(apiKey);
  }

  public setOpenaiApiKey(apiKey: string): void {
    if (!apiKey) {
      this.openaiApiKey = "";
      this.openaiClient = null;
      return;
    }
    this.openaiApiKey = apiKey;
    this.openaiClient = new OpenAI({ apiKey, dangerouslyAllowBrowser: true });
  }

  public setClaudeApiKey(apiKey: string): void {
    if (!apiKey) {
      this.claudeApiKey = "";
      this.claudeClient = null;
      return;
    }
    this.claudeApiKey = apiKey;
    this.claudeClient = new Anthropic({ apiKey });
  }

  public setNvidiaApiKey(apiKey: string): void {
    if (!apiKey) {
      this.nvidiaApiKey = "";
      this.nvidiaClient = null;
      return;
    }
    this.nvidiaApiKey = apiKey;
    this.nvidiaClient = new OpenAI({ apiKey, baseURL: 'https://integrate.api.nvidia.com/v1', dangerouslyAllowBrowser: true });
  }

  public setDeepseekApiKey(apiKey: string): void {
    if (!apiKey) {
      this.deepseekApiKey = "";
      this.deepseekClient = null;
      return;
    }
    this.deepseekApiKey = apiKey;
    this.deepseekClient = new OpenAI({ apiKey, baseURL: 'https://api.deepseek.com', dangerouslyAllowBrowser: true });
  }

  public setOpenrouterApiKey(apiKey: string): void {
    if (!apiKey) {
      this.openrouterApiKey = "";
      this.openrouterClient = null;
      this.openrouterModelsCache = null;
      return;
    }
    this.openrouterApiKey = apiKey;
    this.openrouterClient = new OpenAI({
      apiKey, 
      baseURL: 'https://openrouter.ai/api/v1', 
      dangerouslyAllowBrowser: true,
      defaultHeaders: {
        "HTTP-Referer": "https://ghostwriter.ai", // Required by OpenRouter
        "X-Title": "Ghost Writer"
      }
    });
  }

  public getGroqApiKey(): string { return this.groqApiKey; }
  public getClient(): GoogleGenAI | null { return this.client }
  public getGroqClient(): Groq | null { return this.groqClient }
  public getOpenaiClient(): OpenAI | null { return this.openaiClient }
  public getClaudeClient(): Anthropic | null { return this.claudeClient }
  public getNvidiaClient(): OpenAI | null { return this.nvidiaClient }
  public getDeepseekClient(): OpenAI | null { return this.deepseekClient }

  public getModel(): string { return this.useOllama ? `ollama-${this.ollamaModel}` : this.geminiModel }
  public getOllamaUrl(): string { return this.ollamaUrl }

  public getCurrentProvider(): string {
    if (this.useOllama) return 'ollama';
    if (this.customProvider) return 'custom';
    if (this.currentModelId.startsWith('gemini-')) return 'gemini';
    if (this.currentModelId.startsWith('gpt-')) return 'openai';
    if (this.currentModelId.startsWith('claude-')) return 'claude';
    if (this.currentModelId.startsWith('llama-') || this.currentModelId.includes('mixtral')) {
      if (this.currentModelId.includes('groq')) return 'groq';
      if (this.currentModelId.includes('nvidia') || this.currentModelId.includes('meta/')) return 'nvidia';
      return 'groq'; // Default to groq for llama if unsure
    }
    if (this.currentModelId === DEEPSEEK_MODEL) return 'deepseek';
    if (this.currentModelId.includes('/') || this.currentModelId.startsWith('openrouter-')) return 'openrouter';
    return 'unknown';
  }

  public getCurrentModel(): string {
    if (this.useOllama) return this.ollamaModel;
    if (this.customProvider) return this.customProvider.id || this.customProvider.name;
    return this.currentModelId;
  }

  public setAirGapMode(enabled: boolean): void {
    this.airGapMode = enabled;
    if (enabled && !this.useOllama) {
      this.useOllama = true;
      this.customProvider = null;
      console.log("[LLMHelper] Full Privacy Mode enabled: Switched to Ollama automatically");
    }
  }

  public setModel(modelId: string, customProviders: CustomProvider[] = []): void {
    const isOllama = modelId.startsWith("ollama:") || modelId.startsWith("ollama-");
    const ollamaModelName = isOllama
      ? modelId.replace(/^ollama[:-]/, "")
      : "";
    const isLocalOllama = isOllama && !isOllamaCloudModelName(ollamaModelName);

    // Strict Full Privacy Mode enforcement
    if (this.airGapMode && !isLocalOllama) {
      console.warn(`[LLMHelper] Blocked non-local model switch due to Full Privacy Mode: ${modelId}`);
      this.useOllama = true;
      return;
    }

    let targetModelId = modelId;
    if (modelId === 'gemini') targetModelId = GEMINI_FLASH_MODEL;
    if (modelId === 'gemini-pro') targetModelId = GEMINI_PRO_MODEL;
    if (modelId === 'gpt-4o-mini') targetModelId = OPENAI_MODEL;
    if (modelId === 'claude') targetModelId = CLAUDE_MODEL;
    if (modelId === 'claude-sonnet') targetModelId = CLAUDE_SONNET_MODEL;
    if (modelId === 'llama') targetModelId = GROQ_MODEL;
    if (modelId === 'nvidia') targetModelId = NVIDIA_MODEL;
    if (modelId === 'deepseek') targetModelId = DEEPSEEK_MODEL;

    if (targetModelId.startsWith('ollama-')) {
      this.useOllama = true;
      this.ollamaModel = targetModelId.replace('ollama-', '');
      this.customProvider = null;
      console.log(`[LLMHelper] Switched to Ollama: ${this.ollamaModel}`);
      this.preloadModel(this.ollamaModel);
      return;
    }

    const custom = customProviders.find(p => p.id === targetModelId);
    if (custom) {
      this.useOllama = false;
      this.customProvider = custom;
      this.currentModelId = custom.id || custom.name;
      console.log(`[LLMHelper] Switched to Custom Provider: ${custom.name}`);
      return;
    }

    this.useOllama = false;
    this.customProvider = null;
    this.currentModelId = targetModelId;

    if (targetModelId === GEMINI_PRO_MODEL) this.geminiModel = GEMINI_PRO_MODEL;
    if (targetModelId === GEMINI_FLASH_MODEL) this.geminiModel = GEMINI_FLASH_MODEL;

    console.log(`[LLMHelper] Switched to Cloud Model: ${targetModelId}`);
  }

  // ─── MODEL MANAGEMENT ─────────────────────────────────────────────

  public async preloadModel(modelId: string): Promise<void> {
    const provider = new OllamaProvider(this.ollamaUrl, this.ollamaModel);
    return provider.preloadModel(modelId);
  }

  public getBestAvailableModel(): string {
    let airGapMode = false;
    try {
      const { CredentialsManager } = require('./services/CredentialsManager');
      airGapMode = CredentialsManager.getInstance().getAirGapMode();
    } catch { }

    if (airGapMode) return `ollama-${this.ollamaModel}`;
    if (this.apiKey) return GEMINI_FLASH_MODEL;
    if (this.groqApiKey) return GROQ_MODEL;
    if (this.deepseekApiKey) return DEEPSEEK_MODEL;
    if (this.openaiApiKey) return OPENAI_MODEL;
    if (this.claudeApiKey) return CLAUDE_MODEL;
    if (this.nvidiaApiKey) return NVIDIA_MODEL;
    if (this.useOllama) return `ollama-${this.ollamaModel}`;

    if (!this.apiKey && !this.groqApiKey && !this.deepseekApiKey && !this.openaiApiKey && !this.claudeApiKey && !this.nvidiaApiKey) {
      return `ollama-${this.ollamaModel}`;
    }

    return GEMINI_FLASH_MODEL;
  }

  // ─── UTILITY METHODS ──────────────────────────────────────────────

  public cleanJsonResponse(text: string): string {
    let cleaned = text.replace(/```json\s*\n?/g, '').replace(/```\s*$/g, '').trim();
    const jsonStart = cleaned.indexOf('{');
    const jsonEnd = cleaned.lastIndexOf('}');
    if (jsonStart !== -1 && jsonEnd !== -1) {
      cleaned = cleaned.substring(jsonStart, jsonEnd + 1);
    }
    return cleaned;
  }

  public processResponse(text: string): string {
    if (!text) return "";
    let processed = text.replace(/\*\*(.+?)\*\*/g, '$1');
    const thinkStart = processed.indexOf('<think>');
    if (thinkStart !== -1) {
      const thinkEnd = processed.indexOf('</think>');
      if (thinkEnd !== -1) {
        processed = processed.substring(0, thinkStart) + processed.substring(thinkEnd + 8);
      }
    }
    processed = processed.replace(/<think>[\s\S]*?<\/think>/g, '');
    processed = processed.replace(/^[\s*#-]+/, '').trim();
    processed = processed.replace(/\n{3,}/g, '\n\n');
    return processed.trim();
  }

  public async withRetry<T>(fn: () => Promise<T>, retries = 3): Promise<T> {
    for (let i = 0; i < retries; i++) {
      try {
        return await fn();
      } catch (error: unknown) {
        if (i === retries - 1) throw error;
        const msg = getErrorMessage(error, "");
        if (msg.includes("503") || msg.includes("overloaded")) {
          await this.delay(1000 * (i + 1));
        } else {
          throw error;
        }
      }
    }
    throw new Error("All retries exhausted");
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  private async withTimeout<T>(promise: Promise<T>, timeoutMs: number, operationName: string): Promise<T> {
    let timeoutHandle: NodeJS.Timeout;
    const timeoutPromise = new Promise<T>((_, reject) => {
      timeoutHandle = setTimeout(() => reject(new Error(`${operationName} timed out after ${timeoutMs}ms`)), timeoutMs);
    });
    return Promise.race([
      promise.then((result) => { clearTimeout(timeoutHandle); return result; }),
      timeoutPromise
    ]);
  }

  private buildProviderPayload(
    payload: ChatPayload,
    defaultSystemPrompt?: string,
    overrides: Partial<ChatPayload> = {}
  ): ChatPayload {
    const merged: ChatPayload = {
      ...payload,
      ...overrides,
    };

    const resolvedSystemPrompt = payload.options?.skipSystemPrompt
      ? undefined
      : (overrides.systemPrompt ?? payload.systemPrompt ?? defaultSystemPrompt);

    merged.systemPrompt = this.appendAttachmentSourceRule(
      resolvedSystemPrompt,
      merged.imagePath
    );

    return merged;
  }

  private buildCustomPayload(payload: ChatPayload): ChatPayload {
    const basePayload = this.buildProviderPayload(payload, UNIVERSAL_ASSIST_PROMPT);
    return {
      ...basePayload,
      systemPrompt: basePayload.systemPrompt
        ? this.mapToCustomPrompt(basePayload.systemPrompt)
        : undefined,
    };
  }

  private appendContextNote(context: string | undefined, note: string): string {
    return context ? `${context}\n\n${note}` : note;
  }

  public clearSessionContext(): void {
    this.screenshotSessionContext.clear();
  }

  private appendAttachmentSourceRule(systemPrompt: string | undefined, imagePath?: string): string | undefined {
    if (!imagePath) {
      return systemPrompt;
    }

    const screenshotRule = systemPrompt && systemPrompt.includes("__SOURCES__:")
      ? `\n\n<screenshot_source_rule>\nIf you use the attached screenshot, include Screenshot in the same final __SOURCES__ list. Example: __SOURCES__: [Screenshot] or __SOURCES__: [Screenshot, Resume].\n</screenshot_source_rule>`
      : `\n\n<screenshot_source_rule>\nIf you use the attached screenshot to answer, append exactly one line at the very end: __SOURCES__: [Screenshot]. If other grounded sources were also used, include Screenshot in the same list.\n</screenshot_source_rule>`;

    return `${systemPrompt ?? ""}${screenshotRule}`.trim();
  }

  private async getBestVisionHelper(): Promise<ILLMProvider | null> {
    const isPrivacyActive = this.airGapMode;

    // 1. Native Cloud High-Speed Models (Skip if Privacy Active)
    if (!isPrivacyActive) {
      if (this.client) return new GeminiProvider(this.client);
      if (this.openaiClient) return new OpenAICompatProvider(this.openaiClient, OPENAI_MODEL, "OpenAI");
      if (this.claudeClient) return new ClaudeProvider(this.claudeClient);
    }
    
    // 2. Scan Ollama (Cloud vs Local)
    const ollama = new OllamaProvider(this.ollamaUrl, this.ollamaModel);
    const visionModelsWithMetadata = await ollama.getAvailableVisionModels();
    
    if (visionModelsWithMetadata.length > 0) {
      // Sort models: prioritize fast/small ones, but keep Cloud vs Local distinction if not in privacy mode
      const sortedModels = [...visionModelsWithMetadata]
        .filter(m => {
          // If Privacy Active, strictly skip any cloud models (explicit or heuristic)
          if (isPrivacyActive && m.isCloud) return false;
          return true;
        })
        .sort((a, b) => {
          // Prefer local Ollama vision models; native cloud providers are handled above.
          if (a.isCloud && !b.isCloud) return 1;
          if (!a.isCloud && b.isCloud) return -1;

          // Priority B: Small/Fast models (heuristics)
          const speedPriority = ['moondream', 'llava', 'qwen:4b', 'qwen:7b', 'qwen2:7b', 'qwen3.5:4b', 'qwen3.5:9b', 'qwen3.6', 'gemma4:e4b', 'gemma4'];
          const getScore = (name: string) => {
            const index = speedPriority.findIndex(p => name.toLowerCase().includes(p));
            return index === -1 ? 100 : index;
          };
          const scoreDiff = getScore(a.name) - getScore(b.name);
          if (scoreDiff !== 0) return scoreDiff;
          return (a.size ?? Number.MAX_SAFE_INTEGER) - (b.size ?? Number.MAX_SAFE_INTEGER);
        });

      if (sortedModels.length > 0) {
        const modeLabel = isPrivacyActive ? "Local-Only" : "Hybrid";
        const modelNames = visionModelsWithMetadata.map(m => `${m.name}${m.isCloud ? '(Cloud)' : ''}`);
        console.log(`[VisionGateway] Discovery [${modeLabel}]. Available: ${modelNames.join(', ')}. Selected: ${sortedModels[0].name}`);
        return new OllamaProvider(this.ollamaUrl, sortedModels[0].name);
      }
    }

    return null;
  }

  private async generateVisualDescriptionFromHelper(helper: ILLMProvider, imagePath: string): Promise<string> {
    console.log(`[VisionGateway] Delegating image analysis to ${helper.name}...`);

    const proxyPrompt = `Analyze the attached screenshot in detail. 
Focus on:
1. Text, code, or data visible.
2. UI elements, active windows, and their state.
3. The overall context of what the user is looking at.

Provide a comprehensive, objective description that will allow a text-only LLM to understand the visual context perfectly. 
Be literal and detailed. Do NOT include any filler, meta-talk, or advice. Just describe the visual reality.`;

    const description = await this.withTimeout(
      helper.generate({
        message: proxyPrompt,
        imagePath: imagePath,
        options: { skipSystemPrompt: true }
      }),
      SCREENSHOT_VISION_PROXY_TIMEOUT_MS,
      "Screenshot vision analysis"
    );

    if (!description || description.length < 10) {
      throw new Error(`Vision helper ${helper.name} returned an empty or invalid description.`);
    }

    return description;
  }

  private async generateVisualDescription(imagePath: string): Promise<string> {
    const helper = await this.getBestVisionHelper();
    if (!helper) {
      throw new Error("No vision-capable providers available for image analysis.");
    }
    return this.generateVisualDescriptionFromHelper(helper, imagePath);
  }

  private async isProviderMultimodal(): Promise<boolean> {
    const modelId = (this.currentModelId || "").toLowerCase();
    
    // Explicit blacklist for known text-only models (even if they have multimodal APIs)
    const textOnlyModelBlacklist = [
      'deepseek-reasoner',
      'deepseek-chat',
      'minimax',
      'minimax-m2',
      'llama-3.3',
      'llama-3.1',
      'r1',
    ];

    if (textOnlyModelBlacklist.some(id => modelId.includes(id))) {
      return false;
    }

    if (this.useOllama) {
      const provider = new OllamaProvider(this.ollamaUrl, this.ollamaModel);
      return provider.modelSupportsVision(this.ollamaModel);
    }

    if (this.customProvider) {
      // If Custom provider has {{IMAGE_BASE64}} in its curlCommand, 
      // AND it's not in our text-only blacklist, we assume multimodal.
      const hasBase64 = this.customProvider.curlCommand?.includes("{{IMAGE_BASE64}}") ?? false;
      const customName = (this.customProvider.name || "").toLowerCase();
      
      if (textOnlyModelBlacklist.some(id => customName.includes(id))) {
        return false;
      }
      return hasBase64;
    }

    // Default LLM IDs that support vision natives
    const multimodalIds = [
      GEMINI_FLASH_MODEL,
      GEMINI_PRO_MODEL,
      OPENAI_MODEL,
      CLAUDE_MODEL,
    ];
    if (multimodalIds.includes(this.currentModelId)) {
      return true;
    }
    if (this.currentModelId && isLikelyVisionModelName(this.currentModelId)) {
      return true;
    }
    return false;
  }

  private async preparePayload(payload: ChatPayload): Promise<PreparedChatPayload> {
    const normalizedPayload = this.screenshotSessionContext.applyPreviousWorkContext({
      ...payload,
      message: payload.message,
      context: payload.context,
      systemPrompt: payload.systemPrompt,
    });

    // Normalize: merge imagePath and imagePaths into a single array
    let allImagePaths: string[] = [];
    if (payload.imagePaths && payload.imagePaths.length > 0) {
      allImagePaths = [...payload.imagePaths];
    } else if (payload.imagePath) {
      allImagePaths = [payload.imagePath];
    }

    if (allImagePaths.length === 0) {
      return { payload: normalizedPayload, cleanupPaths: [] };
    }

    // Filter to only images that exist on disk
    const existingPaths = allImagePaths.filter(p => {
      if (!fs.existsSync(p)) {
        console.warn(`[LLMHelper] Attached image not found: ${p}`);
        return false;
      }
      return true;
    });

    if (existingPaths.length === 0) {
      return {
        payload: {
          ...normalizedPayload,
          imagePath: undefined,
          imagePaths: undefined,
          context: this.appendContextNote(
            payload.context,
            `Image attachment(s) unavailable: file(s) not found on disk.`
          ),
        },
        cleanupPaths: [],
      };
    }

    try {
      const multimodal = MultimodalHelper.getInstance();
      const cleanupPaths: string[] = [];
      const processedPaths: string[] = [];
      const allOcrTexts: string[] = [];

      // Process each image
      for (const imgPath of existingPaths) {
        const processed = await multimodal.prepareImage(imgPath, {
          runOCR: true,
          ocrTimeoutMs: 5000
        });

        if (processed.metadata.temporary && processed.processedPath !== imgPath) {
          cleanupPaths.push(processed.processedPath);
        }

        processedPaths.push(processed.processedPath);

        if (processed.ocrText) {
          allOcrTexts.push(processed.ocrText);
        }

        console.log(
          `[LLMHelper] Prepared image ${path.basename(imgPath)} -> ${path.basename(processed.processedPath)} (ocr=${processed.metadata.usedOCR}, size=${processed.metadata.processedSize})`
        );
      }

      // Merge OCR text from all images
      const mergedOcrText = allOcrTexts.length > 0
        ? (allOcrTexts.length === 1
          ? allOcrTexts[0]
          : allOcrTexts.map((t, i) => `[Image ${i + 1}]\n${t}`).join('\n\n'))
        : undefined;
      this.screenshotSessionContext.rememberScreenshotOCR(mergedOcrText, payload.message, processedPaths.length);

      let finalPayload: ChatPayload = {
        ...normalizedPayload,
        imagePath: processedPaths[0], // First image for backwards compat
        imagePaths: processedPaths,   // All images for multi-image providers
        message: this.screenshotSessionContext.buildMessageWithOCR(payload.message, mergedOcrText),
      };

      // --- VISION GATEWAY PROXY LOGIC ---
      if (!(await this.isProviderMultimodal())) {
        if (this.screenshotSessionContext.hasUsefulOCRText(mergedOcrText)) {
          finalPayload.context = this.appendContextNote(
            finalPayload.context,
            `[SCREENSHOT PROCESSING]
Readable screenshot text was extracted with OCR and will be used as the primary screenshot source.`
          );
          finalPayload.imagePath = undefined;
          finalPayload.imagePaths = undefined;
          console.log(`[LLMHelper] OCR fast path: using extracted text for ${processedPaths.length} image(s), skipping vision proxy for text-only model ${this.currentModelId}.`);
        } else {
          try {
            // Generate visual descriptions for ALL images
            const descriptions: string[] = [];
            for (let i = 0; i < processedPaths.length; i++) {
              const visualDescription = await this.generateVisualDescription(processedPaths[i]);
              descriptions.push(processedPaths.length > 1
                ? `[Image ${i + 1}]\n${visualDescription}`
                : visualDescription);
            }

            const formattedContext = `
[VISUAL ANALYSIS OF ATTACHED SCREENSHOT${processedPaths.length > 1 ? 'S' : ''}]
This is what I can see in the screenshot${processedPaths.length > 1 ? 's' : ''} you shared:
${descriptions.join('\n\n')}
[END VISUAL ANALYSIS]`;
          
            finalPayload.context = this.appendContextNote(
              finalPayload.context,
              formattedContext
            );
            // Strip image paths so text-only provider doesn't attempt native multimodal
            finalPayload.imagePath = undefined;
            finalPayload.imagePaths = undefined;
            console.log(`[VisionGateway] Successfully injected visual context for ${processedPaths.length} image(s) into primary text-only model. Model ID: ${this.currentModelId}`);
          } catch (proxyError: unknown) {
            console.warn(`[VisionGateway] Proxy analysis failed:`, getErrorMessage(proxyError));
            finalPayload.context = this.appendContextNote(
              finalPayload.context,
              `[SCREENSHOT PROCESSING]
The attached screenshot could not be analyzed visually by the available vision helper. Answer from the user's text and any OCR text that was extracted; ask for a clearer screenshot only if required details are missing.`
            );
            finalPayload.imagePath = undefined;
            finalPayload.imagePaths = undefined;
            console.log(`[VisionGateway] Falling back to OCR/text-only route for ${processedPaths.length} image(s).`);
          }
        }
      }

      return {
        payload: finalPayload,
        cleanupPaths,
      };
    } catch (error) {
      console.warn("[LLMHelper] Image preprocessing failed, using original images:", error);
      return {
        payload: {
          ...normalizedPayload,
          imagePath: existingPaths[0],
          imagePaths: existingPaths,
        },
        cleanupPaths: [],
      };
    }
  }

  private async cleanupPreparedPayload(cleanupPaths: string[]): Promise<void> {
    if (cleanupPaths.length === 0) {
      return;
    }

    const multimodal = MultimodalHelper.getInstance();
    await Promise.all(cleanupPaths.map((filePath) => multimodal.cleanupFile(filePath)));
  }

  private async getFullPrivacyBlockingMessage(imagePath?: string): Promise<string | null> {
    if (!this.airGapMode) {
      return null;
    }

    const status = await getFullPrivacyStatus();
    if (status.activeOllamaModel) {
      this.ollamaModel = status.activeOllamaModel;
    }
    this.useOllama = true;

    return buildFullPrivacyBlockingMessage(status, {
      requiresVision: !!imagePath,
    });
  }

  // ─── OLLAMA PROVIDER DELEGATIONS ──────────────────────────────────

  private async callOllamaWithModel(modelId: string, prompt: string, imagePath?: string): Promise<string> {
    const provider = new OllamaProvider(this.ollamaUrl, modelId);
    return provider.callWithModel(modelId, prompt, imagePath);
  }

  public async callOllama(prompt: string, imagePath?: string): Promise<string> {
    return this.callOllamaWithModel(this.ollamaModel, prompt, imagePath);
  }

  public async checkOllamaAvailable(): Promise<boolean> {
    const provider = new OllamaProvider(this.ollamaUrl, this.ollamaModel);
    return provider.checkAvailable();
  }

  private async initializeOllamaModel(): Promise<void> {
    const provider = new OllamaProvider(this.ollamaUrl, this.ollamaModel);
    await provider.initializeModel();
    const resolvedModel = provider.getModel();
    if (resolvedModel) this.ollamaModel = resolvedModel;
  }

  public isUsingOllama(): boolean {
    return this.useOllama;
  }

  public async getOllamaModels(): Promise<string[]> {
    const provider = new OllamaProvider(this.ollamaUrl, this.ollamaModel);
    return provider.getModels();
  }

  public async getOllamaModelCatalog(): Promise<OllamaModelCatalogEntry[]> {
    const provider = new OllamaProvider(this.ollamaUrl, this.ollamaModel);
    return provider.getModelCatalog();
  }

  public async isOllamaCloudModel(modelName: string): Promise<boolean> {
    if (isOllamaCloudModelName(modelName)) {
      return true;
    }
    const catalog = await this.getOllamaModelCatalog();
    return catalog.find(model => model.name === modelName)?.runtime === "cloud";
  }

  public async forceRestartOllama(): Promise<boolean> {
    const provider = new OllamaProvider(this.ollamaUrl, this.ollamaModel);
    return provider.forceRestart();
  }

  private async * streamWithOllama(payload: ChatPayload): AsyncGenerator<string, void, unknown> {
    const provider = new OllamaProvider(this.ollamaUrl, this.ollamaModel);
    yield* provider.stream(payload);
  }

  // ─── GEMINI PROVIDER DELEGATIONS ──────────────────────────────────

  public async generateWithPro(contents: ContentListUnion): Promise<string> {
    const provider = new GeminiProvider(this.client!);
    return provider.generateWithPro(contents);
  }

  public async generateWithFlash(contents: ContentListUnion): Promise<string> {
    const provider = new GeminiProvider(this.client!);
    return provider.generateWithFlash(contents);
  }

  public async generateContent(contents: ContentListUnion): Promise<string> {
    const provider = new GeminiProvider(this.client!);
    return provider.generateContent(contents, this.geminiModel);
  }

  // ─── GEMINI LLMHELPER METHODS (previously missed) ─────────────────

  public async extractProblemFromImages(imagePaths: string[]) {
    const parts: Part[] = [];
    for (const imagePath of imagePaths) {
      const imageData = await fs.promises.readFile(imagePath);
      parts.push({
        inlineData: { data: imageData.toString("base64"), mimeType: "image/png" }
      });
    }
    const prompt = `${IMAGE_ANALYSIS_PROMPT}\n\nYou are a wingman. Please analyze these images and extract the following information in JSON format:\n{\n  "problem_statement": "...",\n  "context": "...",\n  "suggested_responses": ["..."],\n  "reasoning": "..."\n}\nImportant: Return ONLY the JSON object.`;
    parts.push({ text: prompt });
    const text = await this.generateWithFlash(parts);
    return JSON.parse(this.cleanJsonResponse(text));
  }

  public async generateSolution(problemInfo: unknown) {
    const prompt = `${IMAGE_ANALYSIS_PROMPT}\n\nGiven this problem or situation:\n${JSON.stringify(problemInfo, null, 2)}\n\nPlease provide your response in the following JSON format:\n{\n  "solution": {\n    "code": "...",\n    "problem_statement": "...",\n    "context": "...",\n    "suggested_responses": ["..."],\n    "reasoning": "..."\n  }\n}\nImportant: Return ONLY the JSON object.`;
    const text = await this.generateWithFlash([{ text: prompt }]);
    return JSON.parse(this.cleanJsonResponse(text));
  }

  public async debugSolutionWithImages(problemInfo: unknown, currentCode: string, debugImagePaths: string[]) {
    const parts: Part[] = [];
    for (const imagePath of debugImagePaths) {
      const imageData = await fs.promises.readFile(imagePath);
      parts.push({
        inlineData: { data: imageData.toString("base64"), mimeType: "image/png" }
      });
    }
    const prompt = `${IMAGE_ANALYSIS_PROMPT}\n\nYou are a wingman. Given:\n1. The original problem or situation: ${JSON.stringify(problemInfo, null, 2)}\n2. The current response or approach: ${currentCode}\n3. The debug information in the provided images\n\nPlease analyze the debug information and provide feedback in this JSON format:\n{\n  "solution": {\n    "code": "...",\n    "problem_statement": "...",\n    "context": "...",\n    "suggested_responses": ["..."],\n    "reasoning": "..."\n  }\n}\nImportant: Return ONLY the JSON object.`;
    parts.push({ text: prompt });
    const text = await this.generateWithFlash(parts);
    return JSON.parse(this.cleanJsonResponse(text));
  }

  public async analyzeImageFile(imagePath: string) {
    const prompt = `${UNIVERSAL_ASSIST_PROMPT}\n\nDescribe the content of this image in a short, concise answer. If it contains code or a problem, solve it. \n\n${IMAGE_ANALYSIS_PROMPT}`;

    // Use the standardized, provider-agnostic chat logic
    const text = await this.chat({
      message: "Please describe this image.",
      imagePath: imagePath,
      systemPrompt: prompt
    });

    return { text, timestamp: Date.now() };
  }

  public async generateSuggestion(context: string, lastQuestion: string): Promise<string> {
    const systemPrompt = `You are an expert interview coach...\nCONVERSATION:\n${context}\nQUESTION:\n${lastQuestion}\nANSWER DIRECTLY:`;
    if (this.useOllama) {
      return await this.callOllama(systemPrompt);
    } else if (this.client) {
      const text = await this.generateWithFlash([{ text: systemPrompt }]);
      return this.processResponse(text);
    } else {
      throw new Error("No LLM provider configured");
    }
  }

  // ─── MORE GEMINI STREAMS ──────────────────────────────────────────

  private async * streamWithGeminiMultimodal(payload: ChatPayload): AsyncGenerator<string, void, unknown> {
    const provider = new GeminiProvider(this.client!, this.geminiModel);
    yield* provider.stream(payload);
  }

  private async * streamWithGeminiModel(payload: ChatPayload): AsyncGenerator<string, void, unknown> {
    const provider = new GeminiProvider(this.client!, this.geminiModel);
    yield* provider.stream(payload);
  }

  private async * streamWithGeminiParallelRace(payload: ChatPayload): AsyncGenerator<string, void, unknown> {
    const provider = new GeminiProvider(this.client!);
    yield* provider.streamParallelRace(payload);
  }

  private async collectStreamResponse(fullMessage: string, model: string): Promise<string> {
    const provider = new GeminiProvider(this.client!);
    return provider.collectResponse(fullMessage, model);
  }

  public createRobustClient(realClient: GoogleGenAI): GoogleGenAI {
    const provider = new GeminiProvider(realClient);
    return provider.createRobustClient(realClient);
  }

  private async generateWithFallback(client: GoogleGenAI, args: GenerateContentParameters): Promise<GenerateContentResponse> {
    const provider = new GeminiProvider(client);
    return provider.generateWithFallback(client, args);
  }

  // ─── GROQ PROVIDER DELEGATIONS ────────────────────────────────────

  private async generateWithGroq(payload: ChatPayload): Promise<string> {
    const provider = new GroqProvider(this.groqClient!);
    return provider.generate(payload);
  }

  private async generateWithGemini(payload: ChatPayload): Promise<string> {
    const provider = new GeminiProvider(this.client!, this.geminiModel);
    return provider.generate(payload);
  }

  private async * streamWithGroq(payload: ChatPayload): AsyncGenerator<string, void, unknown> {
    const provider = new GroqProvider(this.groqClient!);
    yield* provider.stream(payload);
  }

  public async * streamWithGroqOrGemini(payload: ChatPayload): AsyncGenerator<string, void, unknown> {
    const provider = new GroqProvider(this.groqClient!);
    yield* provider.streamWithGeminiFallback(
      payload,
      (p) => this.streamWithGeminiModel(p)
    );
  }

  // ─── OPENAI-COMPAT PROVIDER DELEGATIONS ───────────────────────────

  private async generateWithOpenai(payload: ChatPayload): Promise<string> {
    const provider = new OpenAICompatProvider(this.openaiClient!, this.currentModelId, "OpenAI");
    return provider.generate(payload);
  }

  private async generateWithNvidia(payload: ChatPayload): Promise<string> {
    const provider = new OpenAICompatProvider(this.nvidiaClient!, NVIDIA_MODEL, "NVIDIA");
    return provider.generate(payload);
  }

  private async generateWithDeepseek(payload: ChatPayload): Promise<string> {
    const provider = new OpenAICompatProvider(this.deepseekClient!, DEEPSEEK_MODEL, "DeepSeek");
    return provider.generate(payload);
  }

  private async * streamWithOpenai(payload: ChatPayload, modelId: string = this.currentModelId): AsyncGenerator<string, void, unknown> {
    const provider = new OpenAICompatProvider(this.openaiClient!, modelId, "OpenAI");
    yield* provider.stream(payload);
  }

  private async * streamWithOpenrouter(payload: ChatPayload): AsyncGenerator<string, void, unknown> {
    const provider = new OpenAICompatProvider(this.openrouterClient!, this.currentModelId, "OpenRouter");
    yield* provider.stream(payload);
  }

  private async * streamWithNvidia(payload: ChatPayload): AsyncGenerator<string, void, unknown> {
    const provider = new OpenAICompatProvider(this.nvidiaClient!, NVIDIA_MODEL, "NVIDIA");
    yield* provider.stream(payload);
  }

  private async * streamWithDeepseek(payload: ChatPayload): AsyncGenerator<string, void, unknown> {
    const provider = new OpenAICompatProvider(this.deepseekClient!, DEEPSEEK_MODEL, "DeepSeek");
    yield* provider.stream(payload);
  }

  private async * streamWithOpenaiMultimodal(payload: ChatPayload, modelId: string = this.currentModelId): AsyncGenerator<string, void, unknown> {
    const provider = new OpenAICompatProvider(this.openaiClient!, modelId, "OpenAI");
    yield* provider.stream(payload);
  }

  // ─── CLAUDE PROVIDER DELEGATIONS ──────────────────────────────────

  private async generateWithClaude(payload: ChatPayload): Promise<string> {
    const provider = new ClaudeProvider(this.claudeClient!, this.currentModelId);
    return provider.generate(payload);
  }

  private async * streamWithClaude(payload: ChatPayload, modelId: string = this.currentModelId): AsyncGenerator<string, void, unknown> {
    const provider = new ClaudeProvider(this.claudeClient!, modelId);
    yield* provider.stream(payload);
  }

  private async * streamWithClaudeMultimodal(payload: ChatPayload, modelId: string = this.currentModelId): AsyncGenerator<string, void, unknown> {
    const provider = new ClaudeProvider(this.claudeClient!, modelId);
    yield* provider.stream(payload);
  }

  // ─── CUSTOM CURL PROVIDER DELEGATIONS ─────────────────────────────

  private async executeCustomProvider(payload: ChatPayload): Promise<string> {
    const provider = new CustomCurlProvider(this.customProvider!);
    return provider.generate(payload);
  }

  private mapToCustomPrompt(prompt: string): string {
    if (!this.customProvider) return prompt;
    return CustomCurlProvider.mapToCustomPrompt(prompt);
  }

  private async * streamWithCustom(payload: ChatPayload): AsyncGenerator<string, void, unknown> {
    if (!this.customProvider) throw new Error("No custom provider configured");
    const provider = new CustomCurlProvider(this.customProvider!);
    yield* provider.stream(payload);
  }

  // ─── CONNECTION TESTING ───────────────────────────────────────────

  private redactDebugString(value: string): string {
    const truncated = value.length > 4000 ? `${value.slice(0, 4000)}...[truncated]` : value;
    return truncated
      .replace(/(authorization\s*[:=]\s*(?:bearer|token)?\s*)[^\s"',\\]+/gi, '$1[redacted]')
      .replace(/((?:api[-_]?key|x-api-key|xi-api-key|ocp-apim-subscription-key)\s*[:=]\s*)[^\s"',\\]+/gi, '$1[redacted]')
      .replace(/("(?:apiKey|api_key|token|secret|password|authorization)"\s*:\s*")[^"]+(")/gi, '$1[redacted]$2');
  }

  private sanitizeForConnectionDebug(value: unknown): unknown {
    if (value === null || value === undefined) return value;
    if (typeof value === 'string') return this.redactDebugString(value);
    if (typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(item => this.sanitizeForConnectionDebug(item));

    const sanitized: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (/(authorization|api[-_]?key|token|secret|password|credential)/i.test(key)) {
        sanitized[key] = '[redacted]';
      } else {
        sanitized[key] = this.sanitizeForConnectionDebug(entry);
      }
    }
    return sanitized;
  }

  private buildConnectionDebug(
    provider: string,
    request: unknown,
    response: unknown,
    startedAt: number
  ): ConnectionTestDebug {
    return {
      provider,
      elapsedMs: Date.now() - startedAt,
      request: this.sanitizeForConnectionDebug(request),
      response: this.sanitizeForConnectionDebug(response)
    };
  }

  private extractConnectionErrorResponse(error: unknown): unknown {
    const errObj = error as { status?: unknown; response?: { status?: unknown; data?: unknown }; error?: unknown; message?: unknown } | null | undefined;
    return {
      status: errObj?.status || errObj?.response?.status || 'error',
      body: errObj?.response?.data || errObj?.error || errObj?.message || 'Connection failed'
    };
  }

  public async testSpecificConnection(provider: string, apiKey: string): Promise<ConnectionTestResult> {
    let debugRequest: unknown;
    const startedAt = Date.now();
    try {
      switch (provider) {
        case 'gemini': {
          debugRequest = {
            transport: 'GoogleGenAI SDK',
            method: 'models.generateContent',
            headers: { apiKey: '[redacted]' },
            body: { model: GEMINI_FLASH_MODEL, contents: [{ role: 'user', parts: [{ text: 'Say "Hello"' }] }] }
          };
          const client = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: "v1alpha" } });
          const response = await client.models.generateContent({ model: GEMINI_FLASH_MODEL, contents: [{ role: 'user', parts: [{ text: 'Say "Hello"' }] }] });
          const debug = this.buildConnectionDebug(provider, debugRequest, {
            status: 'ok',
            body: { model: GEMINI_FLASH_MODEL, text: response?.text || '' }
          }, startedAt);
          return response?.text ? { success: true, debug } : { success: false, error: "Empty response", debug };
        }
        case 'groq': {
          const body = { model: GROQ_MODEL, messages: [{ role: "user" as const, content: "Say hello" }], max_tokens: 10 };
          debugRequest = {
            transport: 'Groq SDK',
            method: 'POST',
            url: 'https://api.groq.com/openai/v1/chat/completions',
            headers: { Authorization: 'Bearer [redacted]' },
            body
          };
          const client = new Groq({ apiKey, dangerouslyAllowBrowser: true });
          const response = await client.chat.completions.create(body);
          const debug = this.buildConnectionDebug(provider, debugRequest, {
            status: 'ok',
            body: {
              id: response?.id,
              model: response?.model,
              content: response?.choices?.[0]?.message?.content || '',
              usage: response?.usage
            }
          }, startedAt);
          return response?.choices?.[0]?.message?.content ? { success: true, debug } : { success: false, error: "Empty response", debug };
        }
        case 'openai': {
          const body = { model: OPENAI_MODEL, messages: [{ role: "user" as const, content: "Say hello" }], max_tokens: 10 };
          debugRequest = {
            transport: 'OpenAI SDK',
            method: 'POST',
            url: 'https://api.openai.com/v1/chat/completions',
            headers: { Authorization: 'Bearer [redacted]' },
            body
          };
          const client = new OpenAI({ apiKey, dangerouslyAllowBrowser: true });
          const response = await client.chat.completions.create(body);
          const debug = this.buildConnectionDebug(provider, debugRequest, {
            status: 'ok',
            body: {
              id: response?.id,
              model: response?.model,
              content: response?.choices?.[0]?.message?.content || '',
              usage: response?.usage
            }
          }, startedAt);
          return response?.choices?.[0]?.message?.content ? { success: true, debug } : { success: false, error: "Empty response", debug };
        }
        case 'claude': {
          const body = { model: CLAUDE_MODEL, max_tokens: 10, messages: [{ role: "user" as const, content: "Say hello" }] };
          debugRequest = {
            transport: 'Anthropic SDK',
            method: 'POST',
            url: 'https://api.anthropic.com/v1/messages',
            headers: { 'x-api-key': '[redacted]', 'anthropic-version': 'sdk-default' },
            body
          };
          const client = new Anthropic({ apiKey });
          const response = await client.messages.create(body);
          const block = response?.content?.[0];
          const text = block && 'text' in block ? block.text : '';
          const debug = this.buildConnectionDebug(provider, debugRequest, {
            status: 'ok',
            body: { id: response?.id, model: response?.model, content: response?.content, usage: response?.usage }
          }, startedAt);
          return text ? { success: true, debug } : { success: false, error: "Empty response", debug };
        }
        case 'nvidia': {
          const body = { model: NVIDIA_MODEL, messages: [{ role: "user" as const, content: "Say hello" }], max_tokens: 10 };
          debugRequest = {
            transport: 'OpenAI-compatible SDK',
            method: 'POST',
            url: 'https://integrate.api.nvidia.com/v1/chat/completions',
            headers: { Authorization: 'Bearer [redacted]' },
            body
          };
          const client = new OpenAI({ apiKey, baseURL: 'https://integrate.api.nvidia.com/v1', dangerouslyAllowBrowser: true });
          const response = await client.chat.completions.create(body);
          const debug = this.buildConnectionDebug(provider, debugRequest, {
            status: 'ok',
            body: {
              id: response?.id,
              model: response?.model,
              content: response?.choices?.[0]?.message?.content || '',
              usage: response?.usage
            }
          }, startedAt);
          return response?.choices?.[0]?.message?.content ? { success: true, debug } : { success: false, error: "Empty response", debug };
        }
        case 'deepseek': {
          const body = { model: DEEPSEEK_MODEL, messages: [{ role: "user" as const, content: "Say hello" }], max_tokens: 10 };
          debugRequest = {
            transport: 'OpenAI-compatible SDK',
            method: 'POST',
            url: 'https://api.deepseek.com/chat/completions',
            headers: { Authorization: 'Bearer [redacted]' },
            body
          };
          const client = new OpenAI({ apiKey, baseURL: 'https://api.deepseek.com', dangerouslyAllowBrowser: true });
          const response = await client.chat.completions.create(body);
          const debug = this.buildConnectionDebug(provider, debugRequest, {
            status: 'ok',
            body: {
              id: response?.id,
              model: response?.model,
              content: response?.choices?.[0]?.message?.content || '',
              usage: response?.usage
            }
          }, startedAt);
          return response?.choices?.[0]?.message?.content ? { success: true, debug } : { success: false, error: "Empty response", debug };
        }
        case 'ollama': {
          debugRequest = { method: 'GET', url: `${this.ollamaUrl}/api/tags` };
          const resp = await fetch(`${this.ollamaUrl}/api/tags`);
          const body = await resp.json().catch((): null => null);
          const debug = this.buildConnectionDebug(provider, debugRequest, {
            status: resp.status,
            ok: resp.ok,
            body
          }, startedAt);
          return resp.ok ? { success: true, debug } : { success: false, error: `HTTP ${resp.status}`, debug };
        }
        case 'custom': {
          // In this case, apiKey is actually the curlCommand (reused parameter)
          return await this.testCustomProvider(apiKey);
        }
        default:
          return { success: false, error: `Unknown provider: ${provider}` };
      }
    } catch (error: unknown) {
      const responseMsg = (error as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message;
      return {
        success: false,
        error: responseMsg || getErrorMessage(error, 'Connection failed'),
        debug: this.buildConnectionDebug(provider, debugRequest || { provider }, this.extractConnectionErrorResponse(error), startedAt)
      };
    }
  }

  public async testCustomProvider(curlCommand: string): Promise<ConnectionTestResult> {
    const startedAt = Date.now();
    const debugRequest = {
      transport: 'Custom cURL adapter',
      curlCommand: this.redactDebugString(curlCommand),
      body: {
        message: 'Hello',
        systemPrompt: "You are a helpful assistant. Reply only with 'Hello' if you hear me."
      }
    };
    try {
      const provider = new CustomCurlProvider({
        id: 'test',
        name: 'Test',
        curlCommand
      });
      const response = await provider.generate({
        message: "Hello",
        systemPrompt: "You are a helpful assistant. Reply only with 'Hello' if you hear me."
      });
      if (response && response.trim().length > 0) {
        return {
          success: true,
          debug: this.buildConnectionDebug('custom', debugRequest, { status: 'ok', body: { text: response } }, startedAt)
        };
      }
      return {
        success: false,
        error: "Empty response from custom provider",
        debug: this.buildConnectionDebug('custom', debugRequest, { status: 'empty', body: '' }, startedAt)
      };
    } catch (error: unknown) {
      return {
        success: false,
        error: getErrorMessage(error),
        debug: this.buildConnectionDebug('custom', debugRequest, this.extractConnectionErrorResponse(error), startedAt)
      };
    }
  }

  public async testConnection(): Promise<ConnectionTestResult> {
    const startedAt = Date.now();
    try {
      if (this.useOllama) {
        const request = { method: 'GET', url: `${this.ollamaUrl}/api/tags` };
        const available = await this.checkOllamaAvailable();
        if (!available) {
          return {
            success: false,
            error: `Ollama not available at ${this.ollamaUrl}`,
            debug: this.buildConnectionDebug('ollama', request, { status: 'unavailable' }, startedAt)
          };
        }
        await this.callOllama("Hello");
        return { success: true, debug: this.buildConnectionDebug('ollama', request, { status: 'ok' }, startedAt) };
      } else {
        if (!this.client) {
          return { success: false, error: "No Gemini client configured" };
        }
        const request = {
          transport: 'GoogleGenAI SDK',
          method: 'models.generateContent',
          headers: { apiKey: '[redacted]' },
          body: { model: this.geminiModel, contents: [{ text: 'Hello' }] }
        };
        const text = await this.generateContent([{ text: "Hello" }]);
        if (text) {
          return { success: true, debug: this.buildConnectionDebug('gemini', request, { status: 'ok', body: { text } }, startedAt) };
        } else {
          return { success: false, error: "Empty response from Gemini", debug: this.buildConnectionDebug('gemini', request, { status: 'empty' }, startedAt) };
        }
      }
    } catch (error: unknown) {
      return { success: false, error: getErrorMessage(error) };
    }
  }

  private static readonly VERIFIED_CAPABILITY_TTL_MS = 7 * 24 * 60 * 60 * 1000;

  private buildAnswerCapabilityCacheKey(): string {
    const provider = this.getCurrentProvider();
    const model = this.getCurrentModel();
    if (provider === 'custom' && this.customProvider) {
      const hash = crypto
        .createHash('sha256')
        .update(this.customProvider.curlCommand || '')
        .digest('hex')
        .slice(0, 12);
      return `custom:${model}:${hash}`;
    }
    return `${provider}:${model}`;
  }

  private async isOllamaReachableFast(timeoutMs = 2000): Promise<boolean> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(`${this.ollamaUrl}/api/tags`, { signal: controller.signal });
      return resp.ok;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  private isProviderConfiguredForFastCheck(provider: string): boolean {
    switch (provider) {
      case 'gemini':
        return Boolean(this.client || this.apiKey);
      case 'groq':
        return Boolean(this.groqClient || this.groqApiKey);
      case 'openai':
        return Boolean(this.openaiClient || this.openaiApiKey);
      case 'claude':
        return Boolean(this.claudeClient || this.claudeApiKey);
      case 'nvidia':
        return Boolean(this.nvidiaClient || this.nvidiaApiKey);
      case 'deepseek':
        return Boolean(this.deepseekClient || this.deepseekApiKey);
      case 'openrouter':
        return Boolean(this.openrouterClient || this.openrouterApiKey);
      case 'custom':
        return Boolean(this.customProvider?.curlCommand);
      default:
        return false;
    }
  }

  public prewarmSelectedModel(): void {
    if (this.useOllama && this.ollamaModel && !isOllamaCloudModelName(this.ollamaModel)) {
      void this.testAnswerCapability(false).catch(() => {});
    }
  }

  /**
   * Verify that the selected model can produce a direct, user-speakable answer.
   * A transport-only "hello" check is insufficient: tool-only/function models,
   * refusals, empty text, and meta-commentary must not activate a meeting.
   */
  public async testAnswerCapability(force = false): Promise<ConnectionTestResult> {
    const provider = this.getCurrentProvider();
    const cacheKey = this.buildAnswerCapabilityCacheKey();

    if (!force) {
      const cached = this.answerCapabilityCache.get(cacheKey);
      if (cached && cached.result.success && Date.now() - cached.checkedAt < 10 * 60 * 1000) {
        if (provider !== 'ollama') {
          return cached.result;
        }
        const reachable = await this.isOllamaReachableFast();
        if (reachable) {
          void new OllamaProvider(this.ollamaUrl, this.ollamaModel).warmUpModel(this.ollamaModel);
          return cached.result;
        }
        return { success: false, error: `Ollama is not reachable at ${this.ollamaUrl}. Start Ollama and try again.` };
      }

      try {
        const { CredentialsManager } = require('./services/CredentialsManager');
        const persisted = CredentialsManager.getInstance().getVerifiedAnswerModels()[cacheKey];
        if (
          persisted
          && persisted.version === ANSWER_CAPABILITY_VERSION
          && Date.now() - persisted.verifiedAt < LLMHelper.VERIFIED_CAPABILITY_TTL_MS
        ) {
          if (provider === 'ollama') {
            const reachable = await this.isOllamaReachableFast();
            if (!reachable) {
              return { success: false, error: `Ollama is not reachable at ${this.ollamaUrl}. Start Ollama and try again.` };
            }
            void new OllamaProvider(this.ollamaUrl, this.ollamaModel).warmUpModel(this.ollamaModel);
            const result: ConnectionTestResult = { success: true };
            this.answerCapabilityCache.set(cacheKey, { checkedAt: Date.now(), result });
            return result;
          }
          if (this.isProviderConfiguredForFastCheck(provider)) {
            const result: ConnectionTestResult = { success: true };
            this.answerCapabilityCache.set(cacheKey, { checkedAt: Date.now(), result });
            return result;
          }
        }
      } catch {
        // Fall through to live capability verification if encrypted store is unavailable.
      }
    }

    const inFlight = this.pendingAnswerCapabilityChecks.get(cacheKey);
    if (inFlight && !force) {
      return inFlight;
    }

    const checkPromise = (async (): Promise<ConnectionTestResult> => {
      try {
        let unsuitable: string | null = null;
        for (const fixture of ANSWER_CAPABILITY_FIXTURES) {
          const response = (await this.chatWithGemini({
            systemPrompt: 'Return only the exact first-person answer requested. Do not explain your role, use tools, return JSON, add coaching, or invent facts.',
            message: fixture.message,
            options: {
              maxTokens: 80,
              temperature: 0,
              skipSystemPrompt: false,
              strictSelectedProvider: true,
            },
          })).trim();
          unsuitable = validateAnswerCapability(response, fixture.evidence, fixture.validation);
          if (unsuitable) break;
        }
        const result: ConnectionTestResult = unsuitable
          ? { success: false, error: `The selected model failed the semantic answer check: ${unsuitable} Choose a general chat/instruct model.` }
          : { success: true };
        if (result.success) {
          this.answerCapabilityCache.set(cacheKey, { checkedAt: Date.now(), result });
          try {
            const { CredentialsManager } = require('./services/CredentialsManager');
            CredentialsManager.getInstance().setVerifiedAnswerModel(cacheKey, {
              verifiedAt: Date.now(),
              version: ANSWER_CAPABILITY_VERSION,
            });
          } catch {
            // Ignore persistence failures in isolated test contexts.
          }
        }
        return result;
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    })();

    this.pendingAnswerCapabilityChecks.set(cacheKey, checkPromise);
    try {
      return await checkPromise;
    } finally {
      if (this.pendingAnswerCapabilityChecks.get(cacheKey) === checkPromise) {
        this.pendingAnswerCapabilityChecks.delete(cacheKey);
      }
    }
  }

  // ─── SWItCHERS ────────────────────────────────────────────────────

  public async switchToOllama(model?: string, url?: string): Promise<void> {
    this.useOllama = true;
    this.customProvider = null;
    if (url) this.ollamaUrl = url;

    if (model) {
      this.ollamaModel = model;
      this.currentModelId = model;
    } else {
      if (this.initPromise) {
        await this.initPromise;
        if (this.ollamaModel) {
          this.currentModelId = this.ollamaModel;
          return;
        }
      }
      await this.initializeOllamaModel();
      this.currentModelId = this.ollamaModel;
    }
  }

  public async switchToGemini(apiKey?: string, modelId?: string): Promise<void> {
    if (modelId) {
      this.geminiModel = modelId;
      this.currentModelId = modelId;
    }

    if (apiKey) {
      this.apiKey = apiKey;
      this.client = new GoogleGenAI({
        apiKey: apiKey,
        httpOptions: { apiVersion: "v1alpha" }
      });
    } else if (!this.client) {
      throw new Error("No Gemini API key provided and no existing client");
    }

    this.useOllama = false;
    this.customProvider = null;
  }

  public async switchToCustom(provider: CustomProvider): Promise<void> {
    this.customProvider = provider;
    this.useOllama = false;
    this.currentModelId = provider.name;
    console.log(`[LLMHelper] Switched to Custom Provider: ${provider.name}`);
  }

  // ─── GEMINI GENERATION HELPERS ────────────────────────────────────

  private async tryGenerateResponse(payload: ChatPayload): Promise<string> {
    let rawResponse: string;

    if (payload.imagePath) {
      const imageData = await fs.promises.readFile(payload.imagePath);
      const contents = [
        { text: payload.message },
        { inlineData: { mimeType: "image/png", data: imageData.toString("base64") } }
      ];
      if (this.client) {
        rawResponse = await this.generateContent(contents);
      } else {
        throw new Error("No LLM provider configured");
      }
    } else {
      if (this.useOllama) {
        rawResponse = await this.callOllama(payload.message);
      } else if (this.client) {
        rawResponse = await this.generateContent([{ text: payload.message }]);
      } else {
        throw new Error("No LLM provider configured");
      }
    }

    return rawResponse || "";
  }

  // ─── CHAT ROUTING (NON-STREAMING) ─────────────────────────────────

  public async chatWithGemini(payload: ChatPayload): Promise<string> {
    const { payload: preparedPayload, cleanupPaths } = await this.preparePayload(payload);
    const isMultimodal = !!preparedPayload.imagePath;
    const fullPrivacyError = await this.getFullPrivacyBlockingMessage(preparedPayload.imagePath);

    if (fullPrivacyError) {
      await this.cleanupPreparedPayload(cleanupPaths);
      return fullPrivacyError;
    }

    const geminiPayload = this.buildProviderPayload(preparedPayload, UNIVERSAL_ASSIST_PROMPT);
    const groqPayload = this.buildProviderPayload(preparedPayload, UNIVERSAL_SYSTEM_PROMPT, {
      message: preparedPayload.options?.alternateGroqMessage || preparedPayload.message
    });
    const openaiPayload = this.buildProviderPayload(preparedPayload, UNIVERSAL_SYSTEM_PROMPT);
    const claudePayload = this.buildProviderPayload(preparedPayload, UNIVERSAL_SYSTEM_PROMPT);
    const customPayload = this.buildCustomPayload(preparedPayload);

    const processProviderResponse = async (request: Promise<string>): Promise<string> => {
      const response = await request;
      const processed = this.processResponse(response);
      this.screenshotSessionContext.rememberAssistantResponse(processed, this.getCurrentModel());
      return processed;
    };

    const trySelectedProvider = async (name: string, request: Promise<string>): Promise<string | null> => {
      try {
        return await processProviderResponse(request);
      } catch (error: unknown) {
        if (preparedPayload.options?.strictSelectedProvider) throw error;
        console.warn(`[LLMHelper] Selected provider ${name} failed, trying configured fallbacks: ${getErrorMessage(error)}`);
        return null;
      }
    };

    try {
      if (this.useOllama) {
        const ollamaProvider = new OllamaProvider(this.ollamaUrl, this.ollamaModel);
        return await processProviderResponse(ollamaProvider.generate(geminiPayload));
      }

      if (this.customProvider) {
        const provider = new CustomCurlProvider(this.customProvider);
        return await processProviderResponse(provider.generate(customPayload));
      }

      if ((this.currentModelId === GEMINI_FLASH_MODEL || this.currentModelId === GEMINI_PRO_MODEL) && this.client) {
        const provider = new GeminiProvider(this.client, this.geminiModel);
        const response = await trySelectedProvider("Gemini", provider.generate(geminiPayload));
        if (response) return response;
      }

      if (this.currentModelId.startsWith('gpt-') && this.openaiClient) {
        const provider = new OpenAICompatProvider(this.openaiClient, this.currentModelId, "OpenAI");
        const response = await trySelectedProvider("OpenAI", provider.generate(openaiPayload));
        if (response) return response;
      }

      if (this.currentModelId.startsWith('claude-') && this.claudeClient) {
        const provider = new ClaudeProvider(this.claudeClient, this.currentModelId);
        const response = await trySelectedProvider("Claude", provider.generate(claudePayload));
        if (response) return response;
      }

      if (this.currentModelId === GROQ_MODEL && this.groqClient && !isMultimodal) {
        const provider = new GroqProvider(this.groqClient);
        const response = await trySelectedProvider("Groq", provider.generate(groqPayload));
        if (response) return response;
      }

      if (this.currentModelId === NVIDIA_MODEL && this.nvidiaClient && !isMultimodal) {
        const provider = new OpenAICompatProvider(this.nvidiaClient, NVIDIA_MODEL, "NVIDIA");
        const response = await trySelectedProvider("NVIDIA", provider.generate(openaiPayload));
        if (response) return response;
      }

      if (this.currentModelId === DEEPSEEK_MODEL && this.deepseekClient && !isMultimodal) {
        const provider = new OpenAICompatProvider(this.deepseekClient, DEEPSEEK_MODEL, "DeepSeek");
        const response = await trySelectedProvider("DeepSeek", provider.generate(openaiPayload));
        if (response) return response;
      }

      if (this.openrouterClient && (this.currentModelId.includes('/') || this.currentModelId.startsWith('openrouter-'))) {
        const provider = new OpenAICompatProvider(this.openrouterClient, this.currentModelId, "OpenRouter");
        const response = await trySelectedProvider("OpenRouter", provider.generate(openaiPayload));
        if (response) return response;
      }

      if (preparedPayload.options?.strictSelectedProvider) {
        throw new Error(`The selected answer model is not configured or supported: ${this.currentModelId}`);
      }

      type ProviderAttempt = { name: string; execute: () => Promise<string> };
      const providers: ProviderAttempt[] = [];

      if (isMultimodal) {
        if (this.client) {
          const provider = new GeminiProvider(this.client);
          providers.push({ name: "Gemini Flash", execute: () => provider.generate(geminiPayload) });
        }
        if (this.openaiClient) {
          const provider = new OpenAICompatProvider(this.openaiClient, OPENAI_MODEL, "OpenAI");
          providers.push({ name: "OpenAI", execute: () => provider.generate(openaiPayload) });
        }
        if (this.claudeClient) {
          const provider = new ClaudeProvider(this.claudeClient, CLAUDE_MODEL);
          providers.push({ name: "Claude", execute: () => provider.generate(claudePayload) });
        }
        if (!this.useOllama) {
          const provider = new OllamaProvider(this.ollamaUrl, this.ollamaModel);
          providers.push({ name: "Ollama", execute: () => provider.generate(geminiPayload) });
        }
      } else {
        if (this.claudeClient) {
          const provider = new ClaudeProvider(this.claudeClient, CLAUDE_MODEL);
          providers.push({ name: "Claude", execute: () => provider.generate(claudePayload) });
        }
        if (this.client) {
          const provider = new GeminiProvider(this.client);
          providers.push({ name: "Gemini Flash", execute: () => provider.generate(geminiPayload) });
        }
        if (this.nvidiaClient) {
          const provider = new OpenAICompatProvider(this.nvidiaClient, NVIDIA_MODEL, "NVIDIA");
          providers.push({ name: "NVIDIA", execute: () => provider.generate(openaiPayload) });
        }
        if (this.deepseekClient) {
          const provider = new OpenAICompatProvider(this.deepseekClient, DEEPSEEK_MODEL, "DeepSeek");
          providers.push({ name: "DeepSeek", execute: () => provider.generate(openaiPayload) });
        }
        if (this.groqClient) {
          const provider = new GroqProvider(this.groqClient);
          providers.push({ name: "Groq", execute: () => provider.generate(groqPayload) });
        }
        if (this.openaiClient) {
          const provider = new OpenAICompatProvider(this.openaiClient, OPENAI_MODEL, "OpenAI");
          providers.push({ name: "OpenAI", execute: () => provider.generate(openaiPayload) });
        }
        if (!this.useOllama) {
          const provider = new OllamaProvider(this.ollamaUrl, this.ollamaModel);
          providers.push({ name: "Ollama", execute: () => provider.generate(geminiPayload) });
        }
      }

      if (providers.length === 0) {
        return "No AI providers configured. Please add at least one API key in Settings.";
      }

      for (let rotation = 0; rotation < 3; rotation++) {
        if (rotation > 0) {
          await this.delay(1000 * rotation);
        }

        for (const provider of providers) {
          try {
            const rawResponse = await provider.execute();
            if (rawResponse && rawResponse.trim().length > 0) {
              const processed = this.processResponse(rawResponse);
              this.screenshotSessionContext.rememberAssistantResponse(processed, this.getCurrentModel());
              return processed;
            }
          } catch {
            // Try the next provider in the rotation.
          }
        }
      }

      return "I apologize, but I couldn't generate a response. Please try again.";
    } catch (error: unknown) {
      if (preparedPayload.options?.strictSelectedProvider) throw error;
      const errMsg = getErrorMessage(error, "Unknown error");
      if (errMsg.includes("503") || errMsg.includes("overloaded")) {
        return "The AI service is currently overloaded. Please try again in a moment.";
      }
      if (errMsg.includes("API key")) {
        return "Authentication failed. Please check your API key in settings.";
      }
      return `I encountered an error: ${errMsg}. Please try again.`;
    } finally {
      await this.cleanupPreparedPayload(cleanupPaths);
    }
  }

  // ─── CHAT ROUTING (STREAMING W/ GEMINI FOCUS) ─────────────────────

  public async * streamChatWithGemini(payload: ChatPayload): AsyncGenerator<string, void, unknown> {
    const { payload: preparedPayload, cleanupPaths } = await this.preparePayload(payload);
    const isMultimodal = !!preparedPayload.imagePath || (preparedPayload.imagePaths && preparedPayload.imagePaths.length > 0);

    const geminiPayload = this.buildProviderPayload(preparedPayload, UNIVERSAL_SYSTEM_PROMPT);
    const groqPayload = this.buildProviderPayload(preparedPayload, UNIVERSAL_SYSTEM_PROMPT, {
      message: preparedPayload.options?.alternateGroqMessage || preparedPayload.message
    });
    const openaiPayload = this.buildProviderPayload(preparedPayload, UNIVERSAL_SYSTEM_PROMPT);
    const claudePayload = this.buildProviderPayload(preparedPayload, UNIVERSAL_SYSTEM_PROMPT);
    const customPayload = this.buildCustomPayload(preparedPayload);

    type StreamAttempt = {
      name: string;
      create: () => AsyncGenerator<string, void, unknown>;
    };

    const attempts: StreamAttempt[] = [];
    const addAttempt = (name: string, enabled: boolean, create: () => AsyncGenerator<string, void, unknown>) => {
      if (!enabled || attempts.some((attempt) => attempt.name === name)) {
        return;
      }
      attempts.push({ name, create });
    };

    try {
      if (this.useOllama) {
        addAttempt("Ollama", true, () => this.streamWithOllama(geminiPayload));
      } else if (this.customProvider) {
        addAttempt("Custom", true, () => this.streamWithCustom(customPayload));
      } else if (isMultimodal) {
        addAttempt("OpenRouter", !!this.openrouterClient && (this.currentModelId.includes('/') || this.currentModelId.startsWith('openrouter-')), () => this.streamWithOpenrouter(openaiPayload));
        addAttempt("OpenAI", !!this.openaiClient && this.currentModelId.startsWith('gpt-'), () => this.streamWithOpenai(openaiPayload));
        addAttempt("Claude", !!this.claudeClient && this.currentModelId.startsWith('claude-'), () => this.streamWithClaude(claudePayload));
        addAttempt("Gemini", !!this.client && (this.currentModelId === GEMINI_FLASH_MODEL || this.currentModelId === GEMINI_PRO_MODEL), () => this.streamWithGeminiModel(geminiPayload));
        addAttempt("Gemini", !!this.client, () => this.streamWithGeminiModel(geminiPayload));
        addAttempt("OpenAI", !!this.openaiClient, () => this.streamWithOpenai(openaiPayload, OPENAI_MODEL));
        addAttempt("Claude", !!this.claudeClient, () => this.streamWithClaude(claudePayload, CLAUDE_MODEL));
        addAttempt("Ollama", !this.useOllama, () => this.streamWithOllama(geminiPayload));
      } else {
        addAttempt("Claude", !!this.claudeClient && this.currentModelId.startsWith('claude-'), () => this.streamWithClaude(claudePayload));
        addAttempt("OpenAI", !!this.openaiClient && this.currentModelId.startsWith('gpt-'), () => this.streamWithOpenai(openaiPayload));
        addAttempt("Groq", !!this.groqClient && this.currentModelId === GROQ_MODEL, () => this.streamWithGroq(groqPayload));
        addAttempt("NVIDIA", !!this.nvidiaClient && this.currentModelId === NVIDIA_MODEL, () => this.streamWithNvidia(openaiPayload));
        addAttempt("DeepSeek", !!this.deepseekClient && this.currentModelId === DEEPSEEK_MODEL, () => this.streamWithDeepseek(openaiPayload));
        addAttempt("OpenRouter", !!this.openrouterClient && (this.currentModelId.includes('/') || this.currentModelId.startsWith('openrouter-')), () => this.streamWithOpenrouter(openaiPayload));
        addAttempt("Gemini", !!this.client && (this.currentModelId === GEMINI_FLASH_MODEL || this.currentModelId === GEMINI_PRO_MODEL), () => this.streamWithGeminiModel(geminiPayload));
        addAttempt("Claude", !!this.claudeClient, () => this.streamWithClaude(claudePayload, CLAUDE_MODEL));
        addAttempt("Gemini", !!this.client, () => this.streamWithGeminiModel(geminiPayload));
        addAttempt("NVIDIA", !!this.nvidiaClient, () => this.streamWithNvidia(openaiPayload));
        addAttempt("DeepSeek", !!this.deepseekClient, () => this.streamWithDeepseek(openaiPayload));
        addAttempt("Groq", !!this.groqClient, () => this.streamWithGroq(groqPayload));
        addAttempt("OpenAI", !!this.openaiClient, () => this.streamWithOpenai(openaiPayload, OPENAI_MODEL));
        addAttempt("Ollama", !this.useOllama, () => this.streamWithOllama(geminiPayload));
      }

      if (attempts.length === 0) {
        yield "No AI providers configured. Please add at least one API key in Settings.";
        return;
      }

      for (const attempt of attempts) {
        try {
          let hasContent = false;
          for await (const chunk of attempt.create()) {
            if (chunk) {
              hasContent = true;
              yield chunk;
            }
          }

          if (hasContent) {
            return;
          }
        } catch (error: unknown) {
          console.warn(`[LLMHelper] Stream attempt failed for ${attempt.name}: ${getErrorMessage(error)}`);
        }
      }

      if (isMultimodal) {
        yield "Image analysis requires a configured multimodal provider. Please add Gemini, OpenAI, Claude, or a vision-capable Ollama model.";
        return;
      }

      yield "All AI providers failed to generate a response. Please try again.";
    } finally {
      await this.cleanupPreparedPayload(cleanupPaths);
    }
  }

  // ─── UNIVERSAL STREAM ROUTING ─────────────────────────────────────

  public async * streamChat(payload: ChatPayload): AsyncGenerator<string, void, unknown> {
    const fullPrivacyError = await this.getFullPrivacyBlockingMessage(payload.imagePath);
    if (fullPrivacyError) {
      console.error("[LLMHelper] Full Privacy Mode block:", fullPrivacyError);
      yield fullPrivacyError;
      return;
    }

    const startedAt = Date.now();
    let fullResponse = "";
    for await (const chunk of this.streamChatWithGemini(payload)) {
      fullResponse += chunk;
      yield chunk;
    }
    this.screenshotSessionContext.rememberAssistantResponse(this.processResponse(fullResponse), this.getCurrentModel());
    console.log(`[LLMHelper] streamChat completed via ${this.getCurrentProvider()} in ${Date.now() - startedAt}ms`);
  }

  // ─── MEETING SUMMARY LOGIC ────────────────────────────────────────

  public async generateMeetingSummary(params: {
    systemPrompt: string;
    context: string;
    groqSystemPrompt?: string
  }): Promise<string> {
    const { systemPrompt, context, groqSystemPrompt } = params;
    const activeProvider = this.getCurrentProvider();
    const selectedSystemPrompt =
      activeProvider === 'groq' && groqSystemPrompt
        ? groqSystemPrompt
        : systemPrompt;
    const timeoutMs =
      this.useOllama || this.airGapMode
        ? 300000
        : 45000;

    const payload: ChatPayload = {
      message: "Return only the requested meeting output for the supplied context.",
      context,
      systemPrompt: selectedSystemPrompt,
    };

    try {
      const response = await this.withTimeout(
        this.chatWithGemini(payload),
        timeoutMs,
        `${this.getCurrentModel()} Meeting Summary`
      );
      if (response.trim().length > 0) {
        return response;
      }
    } catch (error) {
      console.warn(`[LLMHelper] Selected model summary generation failed for ${this.getCurrentModel()}:`, error);
    }

    throw new Error(`Failed to generate summary with selected model: ${this.getCurrentModel()}`);
  }

  // ─── UNIVERSAL CHAT (NON-STREAMING) ───────────────────────────────

  public async chat(payload: ChatPayload): Promise<string> {
    // ─── AIR-GAP PROTECTION ─────────────────────────────────────────
    const fullPrivacyError = await this.getFullPrivacyBlockingMessage(payload.imagePath);
    if (fullPrivacyError) {
      return fullPrivacyError;
    }

    let fullResponse = "";
    const startTime = Date.now();
    try {
      const stream = this.streamChat(payload);
      for await (const chunk of stream) {
        fullResponse += chunk;
      }
      
      const result = (fullResponse.trim().length > 0) 
        ? this.processResponse(fullResponse) 
        : await this.chatWithGemini(payload);

      // Enterprise Analytics Reporting
      try {
        const durationMs = Date.now() - startTime;
        const inputTokens = estimateTokens(payload.message + (payload.context || ""));
        const outputTokens = estimateTokens(result);
        AnalyticsManager.getInstance().reportInteraction({
          provider: this.getCurrentProvider(),
          modelId: this.currentModelId,
          inputTokens,
          outputTokens,
          cost: 0, // Cost is calculated server-side or via CostTracker
          durationMs,
          metadata: { type: 'chat' }
        }).catch(() => {});
      } catch {}

      return result;
    } catch {
      return this.chatWithGemini(payload);
    }
  }

  public async getOpenRouterModels(): Promise<OpenRouterModelEntry[]> {
    if (!this.openrouterApiKey) return [];

    // Cache for 1 hour
    if (this.openrouterModelsCache && Date.now() - this.openrouterModelsCache.timestamp < 3600000) {
      return this.openrouterModelsCache.models;
    }

    try {
      const response = await fetch('https://openrouter.ai/api/v1/models', {
        headers: {
          "HTTP-Referer": "https://ghostwriter.ai",
          "X-Title": "Ghost Writer"
        }
      });

      if (!response.ok) throw new Error('Failed to fetch OpenRouter models');

      const data = await response.json();
      const models: OpenRouterModelEntry[] = ((data.data || []) as Array<{
        id: string;
        name: string;
        description?: string;
        pricing?: { prompt?: string; completion?: string };
        context_length?: number;
      }>).map((m) => ({
        id: m.id,
        name: m.name,
        description: m.description,
        isFree: m.pricing?.prompt === "0" && m.pricing?.completion === "0",
        context_length: m.context_length
      }));

      this.openrouterModelsCache = { models, timestamp: Date.now() };
      return models;
    } catch (error) {
      console.error("[LLMHelper] OpenRouter discovery failed:", error);
      return [];
    }
  }
}
