// Credential & Provider IPC Handlers
// Handles API key management, custom providers, and credential storage

import { ipcMain, dialog } from "electron";
import type { AppState } from "../main";
import { getFullPrivacyStatus } from "../utils/fullPrivacyMode";
import type { CustomProvider, CredentialsManager } from "../services/CredentialsManager";
import type { LLMHelper } from "../LLMHelper";
import type { PromptSettingsPatch } from "../../shared/ipcTypes";
import { getErrorMessage } from "../../shared/errorUtils";
import { logger } from '../utils/logger';
const log = logger.createChild('credentialHandlers');

function resolveLocalSttProviderForFullPrivacy(_previousSttProvider: string): "local-native" {
  return "local-native";
}

let credentialHandlersInitialized = false;

/**
 * Helper: Set an API key for a provider with standard pattern
 * - Save to CredentialsManager
 * - Update LLMHelper
 * - Re-init IntelligenceManager
 */
function makeApiKeySetter(
  appState: AppState,
  channel: string,
  credSetter: (creds: CredentialsManager, key: string) => void,
  llmSetter: (llm: LLMHelper, key: string) => void
) {
  ipcMain.handle(channel, async (_, apiKey: string) => {
    try {
      const { CredentialsManager: CredentialsManagerClass } = require('../services/CredentialsManager') as {
        CredentialsManager: { getInstance: () => CredentialsManager };
      };
      credSetter(CredentialsManagerClass.getInstance(), apiKey);

      const llmHelper = appState.processingHelper.getLLMHelper();
      llmSetter(llmHelper, apiKey);

      // Auto-switch to best model if currently on a weak fallback
      llmHelper.setModel(llmHelper.getBestAvailableModel());
      appState.getIntelligenceManager().initializeLLMs();

      return { success: true };
    } catch (error: unknown) {
      log.error(`Error saving API key [\${channel}]:`, error);
      return { success: false, error: getErrorMessage(error) };
    }
  });
}

function mapCurrentModelToSelectionId(appState: AppState): string | undefined {
  const { CredentialsManager } = require('../services/CredentialsManager');
  const { GEMINI_PRO_MODEL } = require('../llm/prompts');
  const creds = CredentialsManager.getInstance();
  const storedPreference = creds.getModelPreference();
  if (storedPreference) {
    return storedPreference;
  }

  const llmHelper = appState.processingHelper.getLLMHelper();
  const provider = llmHelper.getCurrentProvider();
  const model = llmHelper.getCurrentModel();

  if (!model) {
    return undefined;
  }

  if (llmHelper.isUsingOllama()) {
    return `ollama-\${model}`;
  }

  if (provider === 'custom') {
    const customProvider = creds.getCustomProviders().find((entry: CustomProvider) => entry.name === model || entry.id === model);
    return customProvider?.id;
  }

  switch (provider) {
    case 'gemini':
      return model === GEMINI_PRO_MODEL ? 'gemini-pro' : 'gemini';
    case 'openai':
      return 'gpt-4o';
    case 'claude':
      return 'claude';
    case 'groq':
      return 'llama';
    case 'nvidia':
      return 'nvidia';
    case 'deepseek':
      return 'deepseek';
    case 'openrouter':
      return model;
    default:
      return undefined;
  }
}

export function registerCredentialHandlers(appState: AppState): void {
  if (credentialHandlersInitialized) return;
  credentialHandlersInitialized = true;

  const broadcastToWindows = (channel: string, payload?: unknown) => {
    const windowHelper = appState.getWindowHelper();
    const windows = [
      windowHelper.getMainWindow(),
      windowHelper.getLauncherWindow(),
      windowHelper.getOverlayWindow()
    ].filter((window, index, allWindows) => {
      return !!window && !window.isDestroyed() && allWindows.indexOf(window) === index;
    });

    for (const window of windows) {
      window.webContents.send(channel, payload);
    }
  };

  // ==========================================
  // LLM Provider Config
  // ==========================================

  ipcMain.handle("get-current-llm-config", async () => {
    try {
      const llmHelper = appState.processingHelper.getLLMHelper();
      return {
        provider: llmHelper.getCurrentProvider(),
        model: llmHelper.getCurrentModel(),
        isOllama: llmHelper.isUsingOllama()
      };
    } catch (error: unknown) {
      throw error;
    }
  });

  ipcMain.handle("get-available-ollama-models", async () => {
    try {
      const llmHelper = appState.processingHelper.getLLMHelper();
      return await llmHelper.getOllamaModels();
    } catch (error: unknown) {
      throw error;
    }
  });

  ipcMain.handle("get-ollama-model-catalog", async () => {
    try {
      const llmHelper = appState.processingHelper.getLLMHelper();
      return await llmHelper.getOllamaModelCatalog();
    } catch (error: unknown) {
      log.error("Error getting Ollama model catalog:", error);
      return [];
    }
  });

  ipcMain.handle("get-available-openrouter-models", async () => {
    try {
      const llmHelper = appState.processingHelper.getLLMHelper();
      return await llmHelper.getOpenRouterModels();
    } catch (error: unknown) {
      log.error("Error getting OpenRouter models:", error);
      return [];
    }
  });

  ipcMain.handle("switch-to-ollama", async (_, model?: string, url?: string) => {
    try {
      const llmHelper = appState.processingHelper.getLLMHelper();
      const { CredentialsManager } = require('../services/CredentialsManager');
      if (model && CredentialsManager.getInstance().getAirGapMode() && await llmHelper.isOllamaCloudModel(model)) {
        return { success: false, error: "Full Privacy Mode blocks Ollama Cloud models. Choose a model marked Local or disable Full Privacy Mode." };
      }

      await llmHelper.switchToOllama(model, url);
      appState.getIntelligenceManager().initializeLLMs();
      appState.prewarmMeetingPipeline();

      const resolvedModel = llmHelper.getCurrentModel();
      if (resolvedModel) {
        CredentialsManager.getInstance().setOllamaModel(resolvedModel);
      }

      return { success: true };
    } catch (error: unknown) {
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle("force-restart-ollama", async () => {
    try {
      const llmHelper = appState.processingHelper.getLLMHelper();
      const success = await llmHelper.forceRestartOllama();
      return { success };
    } catch (error: unknown) {
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle("switch-to-gemini", async (_, apiKey?: string, modelId?: string) => {
    try {
      const { CredentialsManager } = require('../services/CredentialsManager');
      if (CredentialsManager.getInstance().getAirGapMode()) {
        return { success: false, error: "Full Privacy Mode is enabled. Disable it before switching to a cloud model." };
      }

      const llmHelper = appState.processingHelper.getLLMHelper();
      await llmHelper.switchToGemini(apiKey, modelId);
      appState.getIntelligenceManager().initializeLLMs();

      if (apiKey) {
        CredentialsManager.getInstance().setGeminiApiKey(apiKey);
      }

      return { success: true };
    } catch (error: unknown) {
      return { success: false, error: getErrorMessage(error) };
    }
  });

  // ==========================================
  // API Key Setters (using DRY helper)
  // ==========================================

  makeApiKeySetter(appState, "set-gemini-api-key",
    (c, k) => c.setGeminiApiKey(k), (l, k) => l.setApiKey(k));

  makeApiKeySetter(appState, "set-groq-api-key",
    (c, k) => c.setGroqApiKey(k), (l, k) => l.setGroqApiKey(k));

  makeApiKeySetter(appState, "set-openai-api-key",
    (c, k) => c.setOpenaiApiKey(k), (l, k) => l.setOpenaiApiKey(k));

  makeApiKeySetter(appState, "set-claude-api-key",
    (c, k) => c.setClaudeApiKey(k), (l, k) => l.setClaudeApiKey(k));

  makeApiKeySetter(appState, "set-nvidia-api-key",
    (c, k) => c.setNvidiaApiKey(k), (l, k) => l.setNvidiaApiKey(k));

  makeApiKeySetter(appState, "set-deepseek-api-key",
    (c, k) => c.setDeepseekApiKey(k), (l, k) => l.setDeepseekApiKey(k));

  makeApiKeySetter(appState, "set-openrouter-api-key",
    (c, k) => c.setOpenrouterApiKey(k), (l, k) => l.setOpenrouterApiKey(k));

  // ==========================================
  // Custom Provider Handlers
  // ==========================================

  ipcMain.handle("get-custom-providers", async () => {
    try {
      const { CredentialsManager } = require('../services/CredentialsManager');
      return CredentialsManager.getInstance().getCustomProviders();
    } catch (error: unknown) {
      log.error("Error getting custom providers:", error);
      return [];
    }
  });

  ipcMain.handle("save-custom-provider", async (_, provider: CustomProvider) => {
    try {
      const { CredentialsManager } = require('../services/CredentialsManager');
      CredentialsManager.getInstance().saveCustomProvider(provider);
      return { success: true };
    } catch (error: unknown) {
      log.error("Error saving custom provider:", error);
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle("delete-custom-provider", async (_, id: string) => {
    try {
      const { CredentialsManager } = require('../services/CredentialsManager');
      CredentialsManager.getInstance().deleteCustomProvider(id);
      return { success: true };
    } catch (error: unknown) {
      log.error("Error deleting custom provider:", error);
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle("switch-to-custom-provider", async (_, providerId: string) => {
    try {
      const { CredentialsManager } = require('../services/CredentialsManager');
      if (CredentialsManager.getInstance().getAirGapMode()) {
        return { success: false, error: "Full Privacy Mode is enabled. Disable it before switching to a custom provider." };
      }

      const provider = CredentialsManager.getInstance().getCustomProviders().find((p: CustomProvider) => p.id === providerId);

      if (!provider) {
        throw new Error("Provider not found");
      }

      const llmHelper = appState.processingHelper.getLLMHelper();
      await llmHelper.switchToCustom(provider);

      appState.getIntelligenceManager().initializeLLMs();

      return { success: true };
    } catch (error: unknown) {
      log.error("Error switching to custom provider:", error);
      return { success: false, error: getErrorMessage(error) };
    }
  });

  // ==========================================
  // Stored Credentials (masked for UI)
  // ==========================================

  ipcMain.handle("get-stored-credentials", async () => {
    try {
      const { CredentialsManager } = require('../services/CredentialsManager');
      const manager = CredentialsManager.getInstance();
      const creds = manager.getAllCredentials();

      return {
        hasGeminiKey: !!creds.geminiApiKey,
        hasGroqKey: !!creds.groqApiKey,
        hasOpenaiKey: !!creds.openaiApiKey,
        hasClaudeKey: !!creds.claudeApiKey,
        hasNvidiaKey: !!creds.nvidiaApiKey,
        hasDeepseekKey: !!creds.deepseekApiKey,
        hasOpenrouterKey: !!creds.openrouterApiKey,
        googleServiceAccountPath: creds.googleServiceAccountPath || null,
        sttProvider: manager.getSttProvider(),
        groqSttModel: manager.getGroqSttModel(),
        hasSttGroqKey: !!manager.getGroqSttApiKey(),
        hasSttOpenaiKey: !!manager.getOpenAiSttApiKey(),
        hasDeepgramKey: !!manager.getDeepgramApiKey(),
        hasElevenLabsKey: !!manager.getElevenLabsApiKey(),
        hasAzureKey: !!manager.getAzureApiKey(),
        azureRegion: manager.getAzureRegion(),
        hasIbmWatsonKey: !!manager.getIbmWatsonApiKey(),
        ibmWatsonRegion: manager.getIbmWatsonRegion(),
        hasResume: !!creds.resumePath,
        hasJobDescription: !!creds.jobDescriptionText,
        airGapMode: !!creds.airGapMode,
        telemetryEnabled: creds.telemetryEnabled ?? false,
      };
    } catch {
      return {
        hasGeminiKey: false, hasGroqKey: false, hasOpenaiKey: false, hasClaudeKey: false,
        hasNvidiaKey: false, hasDeepseekKey: false, hasOpenrouterKey: false,
        googleServiceAccountPath: null, sttProvider: 'deepgram', groqSttModel: 'whisper-large-v3-turbo',
        hasSttGroqKey: false, hasSttOpenaiKey: false, hasDeepgramKey: false, hasElevenLabsKey: false,
        hasAzureKey: false, azureRegion: 'eastus', hasIbmWatsonKey: false, ibmWatsonRegion: 'us-south',
        hasResume: false, hasJobDescription: false, airGapMode: false, telemetryEnabled: false
      };
    }
  });

  // ==========================================
  // Model Selection & Testing
  // ==========================================

  ipcMain.handle("set-model-preference", (_, type: "flash" | "pro") => {
    try {
      const { CredentialsManager } = require('../services/CredentialsManager');
      if (CredentialsManager.getInstance().getAirGapMode()) {
        return { success: false, error: "Full Privacy Mode is enabled. Choose a local Ollama model or disable Full Privacy Mode first." };
      }

      const { GEMINI_FLASH_MODEL, GEMINI_PRO_MODEL } = require('../llm/prompts');
      const im = appState.getIntelligenceManager();
      const model = type === 'pro' ? GEMINI_PRO_MODEL : GEMINI_FLASH_MODEL;

      CredentialsManager.getInstance().setModelPreference(model);

      im.setModel(model);
      return { success: true };
    } catch (error: unknown) {
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle("set-model", async (_, modelId: string) => {
    try {
      const llmHelper = appState.processingHelper.getLLMHelper();
      const { CredentialsManager } = require('../services/CredentialsManager');
      const creds = CredentialsManager.getInstance();
      const isOllama = modelId.startsWith('ollama-');
      const ollamaModelName = isOllama ? modelId.replace('ollama-', '') : '';
      const isOllamaCloud = isOllama && await llmHelper.isOllamaCloudModel(ollamaModelName);
      const isLocalOllama = isOllama && !isOllamaCloud;

      if (creds.getAirGapMode() && !isLocalOllama) {
        return {
          success: false,
          error: isOllamaCloud
            ? "Full Privacy Mode blocks Ollama Cloud models. Choose a model marked Local or disable Full Privacy Mode."
            : "Full Privacy Mode is enabled. Choose a local Ollama model or disable Full Privacy Mode first."
        };
      }

      // Persist model selection to disk
      creds.setModelPreference(modelId);
      if (isOllama) {
        creds.setOllamaModel(ollamaModelName);
      }

      const customProviders = creds.getCustomProviders();
      llmHelper.setModel(modelId, customProviders);
      appState.getIntelligenceManager().initializeLLMs();
      appState.prewarmMeetingPipeline();
      broadcastToWindows('model-selected', { modelId });
      log.info(`Active model updated to: \${modelId}`);
      return { success: true };
    } catch (error: unknown) {
      log.error("Error setting model:", error);
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle("test-llm-connection", async (_, provider?: string, apiKey?: string) => {
    try {
      const llmHelper = appState.processingHelper.getLLMHelper();
      if (provider && apiKey) {
        return await llmHelper.testSpecificConnection(provider, apiKey);
      }
      return await llmHelper.testConnection();
    } catch (error: unknown) {
      const axiosResp = (error as { response?: { data?: { error?: { message?: string }; message?: string } } })?.response;
      const msg = axiosResp?.data?.error?.message || axiosResp?.data?.message || getErrorMessage(error, 'Connection failed');
      log.error("LLM connection test failed:", msg);
      return { success: false, error: msg };
    }
  });

  // Service Account Selection
  ipcMain.handle("select-service-account", async () => {
    try {
      const result = await dialog.showOpenDialog({
        properties: ['openFile'],
        filters: [{ name: 'JSON', extensions: ['json'] }]
      });

      if (result.canceled || result.filePaths.length === 0) {
        return { success: false, cancelled: true };
      }

      const filePath = result.filePaths[0];

      appState.updateGoogleCredentials(filePath);

      const { CredentialsManager } = require('../services/CredentialsManager');
      CredentialsManager.getInstance().setGoogleServiceAccountPath(filePath);

      return { success: true, path: filePath };
    } catch (error: unknown) {
      log.error("Error selecting service account:", error);
      return { success: false, error: getErrorMessage(error) };
    }
  });

  // ==========================================
  // Customizable Prompts
  // ==========================================

  ipcMain.handle("get-prompt-settings", async () => {
    try {
      const { CredentialsManager } = require('../services/CredentialsManager');
      return CredentialsManager.getInstance().getPromptSettings();
    } catch (error: unknown) {
      log.error("Error getting prompt settings:", error);
      return {};
    }
  });

  ipcMain.handle("update-prompt-settings", async (_, mode: string, patch: PromptSettingsPatch) => {
    try {
      const { CredentialsManager } = require('../services/CredentialsManager');
      CredentialsManager.getInstance().updatePromptSetting(mode, patch);
      return { success: true };
    } catch (error: unknown) {
      log.error(`Error updating prompt settings for \${mode}:`, error);
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle("update-global-instructions", async (_, sessionMode: 'interview' | 'meeting', instructions: string) => {
    try {
      const { CredentialsManager } = require('../services/CredentialsManager');
      CredentialsManager.getInstance().updateGlobalInstructions(sessionMode, instructions);
      return { success: true };
    } catch (error: unknown) {
      log.error(`Error updating global instructions for \${sessionMode}:`, error);
      return { success: false, error: getErrorMessage(error) };
    }
  });
  ipcMain.handle("get-default-global-instructions", async () => {
    const { DEFAULT_GLOBAL_INTERVIEW_INSTRUCTIONS, DEFAULT_GLOBAL_MEETING_INSTRUCTIONS } = require('../llm/promptRegistry');
    return {
      globalInterviewInstructions: DEFAULT_GLOBAL_INTERVIEW_INSTRUCTIONS,
      globalMeetingInstructions: DEFAULT_GLOBAL_MEETING_INSTRUCTIONS
    };
  });

  ipcMain.handle("get-global-instructions", async () => {
    try {
      const { CredentialsManager } = require('../services/CredentialsManager');
      const { DEFAULT_GLOBAL_INTERVIEW_INSTRUCTIONS, DEFAULT_GLOBAL_MEETING_INSTRUCTIONS } = require('../llm/promptRegistry');
      const creds = CredentialsManager.getInstance().getAllCredentials();
      return {
        globalInterviewInstructions: creds.globalInterviewInstructions ?? DEFAULT_GLOBAL_INTERVIEW_INSTRUCTIONS,
        globalMeetingInstructions: creds.globalMeetingInstructions ?? DEFAULT_GLOBAL_MEETING_INSTRUCTIONS
      };
    } catch (error: unknown) {
      log.error("Error getting global instructions:", error);
      return { globalInterviewInstructions: '', globalMeetingInstructions: '' };
    }
  });

  ipcMain.handle("get-default-prompt-templates", async () => {
    try {
      const { getDefaultPromptTemplates } = require('../llm/promptRegistry');
      return getDefaultPromptTemplates();
    } catch (error: unknown) {
      log.error("Error getting default prompt templates:", error);
      return {};
    }
  });

  ipcMain.handle("get-custom-prompts", async () => {
    try {
      const { CredentialsManager } = require('../services/CredentialsManager');
      const cm = CredentialsManager.getInstance();
      return {
        interviewPrompt: cm.getPromptSettings().whatToAnswer.fullOverride || null,
        meetingPrompt: cm.getPromptSettings().answer.fullOverride || null
      };
    } catch (error: unknown) {
      log.error("Error getting custom prompts:", error);
      return { interviewPrompt: null, meetingPrompt: null };
    }
  });

  ipcMain.handle("set-custom-prompt", async (_, type: 'interview' | 'meeting', prompt: string) => {
    try {
      const { CredentialsManager } = require('../services/CredentialsManager');
      const cm = CredentialsManager.getInstance();
      if (type === 'interview') {
        cm.updatePromptSetting('whatToAnswer', { fullOverride: prompt });
      } else {
        cm.updatePromptSetting('answer', { fullOverride: prompt });
      }
      return { success: true };
    } catch (error: unknown) {
      log.error(`Error setting custom \${type} prompt:`, error);
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle("get-default-prompts", async () => {
    try {
      const { getDefaultPromptTemplates } = require('../llm/promptRegistry');
      const templates = getDefaultPromptTemplates();
      return {
        interviewPrompt: templates.whatToAnswer.prompt,
        meetingPrompt: templates.answer.prompt
      };
    } catch (error: unknown) {
      log.error("Error getting default prompts:", error);
      return { interviewPrompt: "", meetingPrompt: "" };
    }
  });

  // ==========================================
  // Telemetry
  // ==========================================

  ipcMain.handle("get-telemetry-settings", async () => {
    try {
      const { CredentialsManager } = require('../services/CredentialsManager');
      const enabled = CredentialsManager.getInstance().getTelemetryEnabled();
      return { enabled };
    } catch (error: unknown) {
      log.error("Error getting telemetry settings:", error);
      return { enabled: false };
    }
  });

  ipcMain.handle("set-telemetry-settings", async (_, enabled: boolean) => {
    try {
      const { CredentialsManager } = require('../services/CredentialsManager');
      const { AnalyticsManager } = require('../services/AnalyticsManager');

      CredentialsManager.getInstance().setTelemetryEnabled(enabled);
      const analyticsManager = AnalyticsManager.getInstance();
      if (enabled) {
        analyticsManager.startTracking();
      } else {
        analyticsManager.stopTracking();
      }

      broadcastToWindows('telemetry-settings-changed', { enabled });
      return { success: true };
    } catch (error: unknown) {
      log.error("Error setting telemetry:", error);
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle("get-meeting-mode", async () => {
    try {
      const { CredentialsManager } = require('../services/CredentialsManager');
      return CredentialsManager.getInstance().getIsMeetingMode();
    } catch (error: unknown) {
      log.error("Error getting meeting mode:", error);
      return false;
    }
  });

  ipcMain.handle("set-meeting-mode", async (_, isMeeting: boolean) => {
    try {
      const { CredentialsManager } = require('../services/CredentialsManager');
      CredentialsManager.getInstance().setIsMeetingMode(isMeeting);
      return { success: true };
    } catch (error: unknown) {
      log.error("Error setting meeting mode:", error);
      return { success: false, error: getErrorMessage(error) };
    }
  });

  // ==========================================
  // Security & Stealth
  // ==========================================

  ipcMain.handle("get-air-gap-mode", async () => {
    try {
      const { CredentialsManager } = require('../services/CredentialsManager');
      return CredentialsManager.getInstance().getAirGapMode();
    } catch (error: unknown) {
      log.error("Error getting air gap mode:", error);
      return false;
    }
  });

  ipcMain.handle("get-full-privacy-status", async () => {
    try {
      return await getFullPrivacyStatus();
    } catch (error: unknown) {
      log.error("Error getting full privacy status:", error);
      return {
        enabled: false,
        activeSttProvider: "local-native",
        localNativeReady: false,
        localNativeModelReady: false,
        localSttReady: false,
        localSttModelReady: false,
        localSttDownloading: false,
        ollamaReachable: false,
        localTextModelReady: false,
        localVisionModelReady: false,
        activeOllamaModel: "",
        errors: ["missing_local_stt_runtime", "missing_local_stt_model", "ollama_unreachable"]
      };
    }
  });

  ipcMain.handle("set-air-gap-mode", async (_, enabled: boolean) => {
    try {
      const { CredentialsManager } = require('../services/CredentialsManager');
      const creds = CredentialsManager.getInstance();
      const llmHelper = appState.processingHelper.getLLMHelper();
      const alreadyEnabled = creds.getAirGapMode();

      if (alreadyEnabled === enabled) {
        return { success: true, status: await getFullPrivacyStatus() };
      }

      if (enabled) {
        const previousSttProvider = creds.getSttProvider();
        if (previousSttProvider !== 'local-native') {
          creds.setFullPrivacyPreviousSttProvider(previousSttProvider);
        }

        const previousModelId = mapCurrentModelToSelectionId(appState);
        if (previousModelId) {
          const previousOllamaName = previousModelId.startsWith('ollama-')
            ? previousModelId.replace('ollama-', '')
            : '';
          const previousWasCloud = !previousOllamaName || await llmHelper.isOllamaCloudModel(previousOllamaName);
          if (previousWasCloud) {
            creds.setFullPrivacyPreviousModel(previousModelId);
          }
        }

        creds.setAirGapMode(true);
        creds.setSttProvider(resolveLocalSttProviderForFullPrivacy(previousSttProvider));
        llmHelper.setAirGapMode(true);

        const privacyStatus = await getFullPrivacyStatus();
        await llmHelper.switchToOllama(privacyStatus.activeOllamaModel || creds.getOllamaModel());

        const currentOllamaModel = llmHelper.getCurrentModel();
        if (currentOllamaModel) {
          creds.setOllamaModel(currentOllamaModel);
          const modelId = `ollama-\${currentOllamaModel}`;
          creds.setModelPreference(modelId);
          broadcastToWindows('model-selected', { modelId });
        }
      } else {
        const previousSttProvider = creds.getFullPrivacyPreviousSttProvider();
        const previousModelId = creds.getFullPrivacyPreviousModel();

        creds.setAirGapMode(false);
        llmHelper.setAirGapMode(false);

        if (previousSttProvider) {
          creds.setSttProvider(previousSttProvider);
        }

        if (previousModelId) {
          creds.setModelPreference(previousModelId);
          llmHelper.setModel(previousModelId, creds.getCustomProviders());
          broadcastToWindows('model-selected', { modelId: previousModelId });
        }

        creds.clearFullPrivacyBackups();
      }

      appState.getIntelligenceManager().initializeLLMs();
      await appState.reconfigureSttProvider();

      return { success: true, status: await getFullPrivacyStatus() };
    } catch (error: unknown) {
      log.error("Error setting air gap mode:", error);
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle("get-remote-display-pin", async () => {
    try {
      const { CredentialsManager } = require("../services/CredentialsManager");
      return CredentialsManager.getInstance().getRemoteDisplayPin();
    } catch (error: unknown) {
      log.error("Error getting remote display pin:", error);
      return "0000";
    }
  });

  ipcMain.handle("set-remote-display-pin", async (_, pin: string) => {
    try {
      if (!/^\d{6}$/.test(pin)) {
        return { success: false, error: 'Remote display PIN must be exactly 6 digits.' };
      }
      const { CredentialsManager } = require("../services/CredentialsManager");
      CredentialsManager.getInstance().setRemoteDisplayPin(pin);
      return { success: true };
    } catch (error: unknown) {
      log.error("Error setting remote display pin:", error);
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle("get-remote-display-port", async () => {
    try {
      const { CredentialsManager } = require("../services/CredentialsManager");
      return CredentialsManager.getInstance().getRemoteDisplayPort();
    } catch (error: unknown) {
      log.error("Error getting remote display port:", error);
      return 4004;
    }
  });

  ipcMain.handle("set-remote-display-port", async (_, port: number) => {
    try {
      if (!Number.isInteger(port) || port < 1024 || port > 65535) {
        return { success: false, error: 'Remote display port must be between 1024 and 65535.' };
      }
      const { CredentialsManager } = require("../services/CredentialsManager");
      CredentialsManager.getInstance().setRemoteDisplayPort(port);
      return { success: true };
    } catch (error: unknown) {
      log.error("Error setting remote display port:", error);
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle("get-remote-display-enabled", async () => {
    const { CredentialsManager } = require("../services/CredentialsManager");
    return CredentialsManager.getInstance().getRemoteDisplayEnabled();
  });

  ipcMain.handle("set-remote-display-enabled", async (_, enabled: boolean) => {
    try {
      const { CredentialsManager } = require("../services/CredentialsManager");
      CredentialsManager.getInstance().setRemoteDisplayEnabled(Boolean(enabled));
      if (enabled) {
        appState.remoteServer.start();
      } else {
        appState.remoteServer.stop();
      }
      return { success: true, enabled: Boolean(enabled) };
    } catch (error: unknown) {
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle("get-live-cross-meeting-memory", async () => {
    try {
      const { CredentialsManager } = require("../services/CredentialsManager");
      return CredentialsManager.getInstance().getLiveCrossMeetingMemoryEnabled();
    } catch (error: unknown) {
      log.error("Error getting live cross-meeting memory setting:", error);
      return true;
    }
  });

  ipcMain.handle("set-live-cross-meeting-memory", async (_, enabled: boolean) => {
    try {
      const { CredentialsManager } = require("../services/CredentialsManager");
      CredentialsManager.getInstance().setLiveCrossMeetingMemoryEnabled(Boolean(enabled));
      return { success: true, enabled: Boolean(enabled) };
    } catch (error: unknown) {
      return { success: false, error: getErrorMessage(error) };
    }
  });


}
