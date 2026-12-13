// ProcessingHelper.ts

import { AppState } from "./main"
import { getErrorMessage } from "../shared/errorUtils"
import type { ProblemParameter, ProblemTestCase } from "../shared/ipcTypes"
import { LLMHelper } from "./LLMHelper"
import { CredentialsManager } from "./services/CredentialsManager"
import dotenv from "dotenv"
import { logger } from './utils/logger';
const log = logger.createChild('ProcessingHelper');

dotenv.config({ quiet: true })

export class ProcessingHelper {
  private appState: AppState
  private llmHelper: LLMHelper
  private currentProcessingAbortController: AbortController | null = null
  private currentExtraProcessingAbortController: AbortController | null = null
  private defaultOllamaUrl: string

  constructor(appState: AppState) {
    this.appState = appState

    // Check if user wants to use Ollama
    const useOllama = process.env.USE_OLLAMA === "true"
    this.defaultOllamaUrl = process.env.OLLAMA_URL || "http://localhost:11434"

    if (useOllama) {
      this.llmHelper = new LLMHelper()
    } else {
      // Try environment first (for development)
      let apiKey = process.env.GEMINI_API_KEY || ""
      let groqApiKey = process.env.GROQ_API_KEY
      let openaiApiKey = process.env.OPENAI_API_KEY
      let claudeApiKey = process.env.CLAUDE_API_KEY
      let nvidiaApiKey = process.env.NVIDIA_API_KEY
      let deepseekApiKey = process.env.DEEPSEEK_API_KEY

      // Allow initializing without key (will be loaded in loadStoredCredentials or via Settings)
      if (!apiKey) {
        log.warn("GEMINI_API_KEY not found in env. Will try CredentialsManager after ready.")
      }

      this.llmHelper = new LLMHelper(apiKey)
      if (groqApiKey) this.llmHelper.setGroqApiKey(groqApiKey)
      if (openaiApiKey) this.llmHelper.setOpenaiApiKey(openaiApiKey)
      if (claudeApiKey) this.llmHelper.setClaudeApiKey(claudeApiKey)
      if (nvidiaApiKey) this.llmHelper.setNvidiaApiKey(nvidiaApiKey)
      if (deepseekApiKey) this.llmHelper.setDeepseekApiKey(deepseekApiKey)
    }
  }

  /**
   * Load stored credentials from CredentialsManager
   * Should be called after app.whenReady() when CredentialsManager is initialized
   */
  public async loadStoredCredentials(): Promise<void> {
    const credManager = CredentialsManager.getInstance();

    const geminiKey = credManager.getGeminiApiKey();
    const groqKey = credManager.getGroqApiKey();
    const openaiKey = credManager.getOpenaiApiKey();
    const claudeKey = credManager.getClaudeApiKey();
    const nvidiaKey = credManager.getNvidiaApiKey();
    const deepseekKey = credManager.getDeepseekApiKey();

    if (geminiKey) {
      this.llmHelper.setApiKey(geminiKey);
    }

    if (groqKey) {
      this.llmHelper.setGroqApiKey(groqKey);
    }

    if (openaiKey) {
      this.llmHelper.setOpenaiApiKey(openaiKey);
    }

    if (claudeKey) {
      this.llmHelper.setClaudeApiKey(claudeKey);
    }

    if (nvidiaKey) {
      this.llmHelper.setNvidiaApiKey(nvidiaKey);
    }

    if (deepseekKey) {
      this.llmHelper.setDeepseekApiKey(deepseekKey);
    }

    // Load saved model preference if it exists
    const modelPreference = credManager.getModelPreference();
    const savedOllamaModel = credManager.getOllamaModel();
    const airGapMode = credManager.getAirGapMode();

    this.llmHelper.setAirGapMode(airGapMode);

    log.info(`Checking stored preference: ${modelPreference || 'MISSING'}`);
    if (savedOllamaModel) {
      log.info(`Found saved Ollama model: ${savedOllamaModel}`);
    }

    const hasCloudKey = !!(geminiKey || groqKey || openaiKey || claudeKey || nvidiaKey || deepseekKey);
    const shouldPreferOllama = airGapMode || process.env.USE_OLLAMA === "true" || !hasCloudKey;

    if (modelPreference) {
      log.info(`Applying saved model preference: ${modelPreference}`);
      if (modelPreference.startsWith('ollama-')) {
        const ollamaModelName = modelPreference.replace('ollama-', '');
        await this.llmHelper.switchToOllama(ollamaModelName, this.defaultOllamaUrl);
      } else {
        const customProviders = credManager.getCustomProviders();
        this.llmHelper.setModel(modelPreference, customProviders);
      }
    } else if (savedOllamaModel) {
      // Support for older settings where only ollamaModel was set
      log.info(`Falling back to saved Ollama model: ${savedOllamaModel}`);
      await this.llmHelper.switchToOllama(savedOllamaModel, this.defaultOllamaUrl);
    } else if (shouldPreferOllama) {
      log.info('No saved model preference found. Resolving best available Ollama model...');
      await this.llmHelper.switchToOllama(undefined, this.defaultOllamaUrl);
    } else {
      // Default fallback if no preference saved
      this.llmHelper.setModel(this.llmHelper.getBestAvailableModel());
    }

    // CRITICAL: Re-initialize IntelligenceManager now that keys are loaded
    this.appState.getIntelligenceManager().initializeLLMs();

    // CRITICAL: Initialize RAGManager (Embeddings) with loaded key
    // This fixes "RAG unavailable" in production where process.env is empty
    const ragManager = this.appState.getRAGManager();
    if (ragManager) {
      ragManager.initializeEmbeddings();

      // CRITICAL: Retry pending embeddings now that we have a key
      // This ensures any meetings that failed or were queued during startup get processed
      ragManager.retryPendingEmbeddings().catch((err: unknown) => log.error('Failed to retry pending embeddings:', err));

      // CRITICAL: Ensure demo meeting has chunks
      ragManager.ensureDemoMeetingProcessed().catch((err: unknown) => log.error('Failed to process demo meeting:', err));

      // CRITICAL: Cleanup stale queue items to prevent "Chunk not found" errors
      ragManager.cleanupStaleQueueItems();
    }
  }

  public async processScreenshots(): Promise<void> {
    const mainWindow = this.appState.getMainWindow()
    if (!mainWindow) return

    const view = this.appState.getView()

    if (view === "queue") {
      const screenshotQueue = this.appState.getScreenshotHelper().getScreenshotQueue()
      if (screenshotQueue.length === 0) {
        mainWindow.webContents.send(this.appState.PROCESSING_EVENTS.NO_SCREENSHOTS)
        return
      }



      const allPaths = this.appState.getScreenshotHelper().getScreenshotQueue();
      const lastPath = allPaths[allPaths.length - 1];

      // NEW: Handle screenshot as plain text (like audio)
      mainWindow.webContents.send(this.appState.PROCESSING_EVENTS.INITIAL_START)
      this.appState.setView("solutions")
      this.currentProcessingAbortController = new AbortController()
      try {
        const imageResult = await this.llmHelper.analyzeImageFile(lastPath);
        const problemInfo = {
          problem_statement: imageResult.text,
          input_format: { description: "Generated from screenshot", parameters: [] as ProblemParameter[] },
          output_format: { description: "Generated from screenshot", type: "string", subtype: "text" },
          complexity: { time: "N/A", space: "N/A" },
          test_cases: [] as ProblemTestCase[],
          validation_type: "manual",
          difficulty: "custom"
        };
        mainWindow.webContents.send(this.appState.PROCESSING_EVENTS.PROBLEM_EXTRACTED, problemInfo);
        this.appState.setProblemInfo(problemInfo);
      } catch (error: unknown) {
        // console.error("Image processing error:", error)
        mainWindow.webContents.send(this.appState.PROCESSING_EVENTS.INITIAL_SOLUTION_ERROR, getErrorMessage(error))
      } finally {
        this.currentProcessingAbortController = null
      }
      return;
    } else {
      // Debug mode
      const extraScreenshotQueue = this.appState.getScreenshotHelper().getExtraScreenshotQueue()
      if (extraScreenshotQueue.length === 0) {
        // console.log("No extra screenshots to process")
        mainWindow.webContents.send(this.appState.PROCESSING_EVENTS.NO_SCREENSHOTS)
        return
      }

      mainWindow.webContents.send(this.appState.PROCESSING_EVENTS.DEBUG_START)
      this.currentExtraProcessingAbortController = new AbortController()

      try {
        // Get problem info and current solution
        const problemInfo = this.appState.getProblemInfo()
        if (!problemInfo) {
          throw new Error("No problem info available")
        }

        // Get current solution from state
        const currentSolution = await this.llmHelper.generateSolution(problemInfo)
        const currentCode = currentSolution.solution.code

        // Debug the solution using vision model
        const debugResult = await this.llmHelper.debugSolutionWithImages(
          problemInfo,
          currentCode,
          extraScreenshotQueue
        )

        this.appState.setHasDebugged(true)
        mainWindow.webContents.send(
          this.appState.PROCESSING_EVENTS.DEBUG_SUCCESS,
          debugResult
        )

      } catch (error: unknown) {
        // console.error("Debug processing error:", error)
        mainWindow.webContents.send(
          this.appState.PROCESSING_EVENTS.DEBUG_ERROR,
          getErrorMessage(error)
        )
      } finally {
        this.currentExtraProcessingAbortController = null
      }
    }
  }

  public cancelOngoingRequests(): void {
    if (this.currentProcessingAbortController) {
      this.currentProcessingAbortController.abort()
      this.currentProcessingAbortController = null
    }

    if (this.currentExtraProcessingAbortController) {
      this.currentExtraProcessingAbortController.abort()
      this.currentExtraProcessingAbortController = null
    }

    this.appState.setHasDebugged(false)
  }



  public getLLMHelper() {
    return this.llmHelper;
  }
}
