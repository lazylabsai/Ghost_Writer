// ipcHandlers.ts — Coordinator
// Delegates to focused sub-handler modules in ./ipc/

import { app, dialog, ipcMain, shell, BrowserWindow } from "electron"
import fs from "fs"
import { AppState } from "./main"
import { DatabaseManager } from "./db/DatabaseManager"

import { ENGLISH_VARIANTS } from "./config/languages"
import {
  UNIVERSAL_ANSWER_PROMPT,
  injectUserContext
} from "./llm/prompts"

// Sub-handler modules
import { registerCredentialHandlers } from "./ipc/credentialHandlers"
import { registerSTTHandlers } from "./ipc/sttHandlers"
import { registerIntelligenceHandlers } from "./ipc/intelligenceHandlers"
import { registerRAGHandlers } from "./ipc/ragHandlers"
import { registerCalendarEmailHandlers } from "./ipc/calendarEmailHandlers"
import { registerCostHandlers } from "./ipc/costHandlers"
import { registerLicenseHandlers } from "./ipc/licenseHandlers"
import { registerAuthHandlers } from "./ipc/authHandlers"
import { registerSettingsHandlers } from "./ipc/settingsHandlers"

let ipcHandlersInitialized = false;

import { setupSystemHandlers } from './ipc/systemHandlers';
import { getErrorMessage } from '../shared/errorUtils';
import type { MeetingStartMetadata } from '../shared/meetingTypes';
import type { MeetingSummaryUpdates, RegenerateMeetingSummaryOptions, UserProfileRecord } from '../shared/ipcTypes';
import type { MeetingSummaryTemplateId } from '../shared/meetingTemplates';
import { logger } from './utils/logger';
const log = logger.createChild('IPC');

function buildGroundedChatSystemPrompt(appState: AppState): string {
  const isMeetingMode = appState.credentialsManager.getIsMeetingMode();
  const basePrompt = isMeetingMode
    ? (appState.credentialsManager.getMeetingPrompt() || UNIVERSAL_ANSWER_PROMPT)
    : (appState.credentialsManager.getInterviewPrompt() || UNIVERSAL_ANSWER_PROMPT);

  return injectUserContext(
    basePrompt,
    appState.contextManager.getResumeText(),
    appState.contextManager.getJDText(),
    appState.contextManager.getProjectKnowledgeText(),
    appState.contextManager.getAgendaText(),
    isMeetingMode ? "meeting" : "interview"
  );
}

function mergeRecentTranscriptContext(context: string | undefined, recentContext: string): string | undefined {
  const trimmedRecent = recentContext.trim();
  if (!trimmedRecent) {
    return context;
  }

  const recentSection = `[RECENT LIVE TRANSCRIPT]
${trimmedRecent}
[END RECENT LIVE TRANSCRIPT]`;

  const trimmedContext = context?.trim();
  if (!trimmedContext) {
    return recentSection;
  }

  if (trimmedContext.includes("[RECENT LIVE TRANSCRIPT]") || trimmedContext.includes(trimmedRecent.slice(0, 200))) {
    return trimmedContext;
  }

  return `${trimmedContext}\n\n${recentSection}`;
}

export function initializeIpcHandlers(appState: AppState): void {
  setupSystemHandlers();
  if (ipcHandlersInitialized) {
    log.info('Handlers already initialized, skipping');
    return;
  }
  ipcHandlersInitialized = true;

  // Coordinator-owned handlers. Focused domain handlers are registered below.
  const safeIpcHandle = <TArgs extends unknown[], TResult>(
    channel: string,
    handler: (event: Electron.IpcMainInvokeEvent, ...args: TArgs) => TResult | Promise<TResult>,
  ) => {
    ipcMain.handle(channel, handler);
  };
  // Register sub-handler modules
  registerCredentialHandlers(appState);
  registerSTTHandlers(appState);
  registerIntelligenceHandlers(appState);
  registerRAGHandlers(appState);
  registerCalendarEmailHandlers(appState);
  registerCostHandlers(appState);
  registerLicenseHandlers();
  registerAuthHandlers(appState);
  registerSettingsHandlers(appState);

  safeIpcHandle("get-recognition-languages", async () => {
    return ENGLISH_VARIANTS;
  });
  safeIpcHandle(
    "update-content-dimensions",
    async (event, { width, height }: { width: number; height: number }) => {
      if (!width || !height) return

      const senderWebContents = event.sender
      const settingsWin = appState.settingsWindowHelper.getSettingsWindow()
      const overlayWin = appState.getWindowHelper().getOverlayWindow()
      if (settingsWin && !settingsWin.isDestroyed() && settingsWin.webContents.id === senderWebContents.id) {
        appState.settingsWindowHelper.setWindowDimensions(settingsWin, width, height)
      } else if (
        overlayWin && !overlayWin.isDestroyed() && overlayWin.webContents.id === senderWebContents.id
      ) {
        // GhostWriterInterface logic - Resize ONLY the overlay window using dedicated method
        appState.getWindowHelper().setOverlayDimensions(width, height)
      }
    }
  )

  safeIpcHandle("set-window-mode", async (event, mode: 'launcher' | 'overlay') => {
    appState.getWindowHelper().setWindowMode(mode);
    return { success: true };
  })

  safeIpcHandle("delete-screenshot", async (event, path: string) => {
    return appState.deleteScreenshot(path)
  })

  safeIpcHandle("take-screenshot", async () => {
    try {
      log.info("take-screenshot called")
      const screenshotPath = await appState.takeScreenshot()
      const preview = await appState.getImagePreview(screenshotPath)

      // Broadcast screenshot-taken event to ALL windows immediately
      const windowHelper = appState.getWindowHelper()
      const windows = [windowHelper.getLauncherWindow(), windowHelper.getOverlayWindow()]
      for (const win of windows) {
        if (win && !win.isDestroyed()) {
          win.webContents.send("screenshot-taken", { path: screenshotPath, preview })
        }
      }
      log.info("screenshot-taken event broadcast to all windows")

      return { path: screenshotPath, preview }
    } catch (error) {
      log.error("Error taking screenshot:", error)
      throw error
    }
  })


  safeIpcHandle("get-screenshots", async () => {
    // console.log({ view: appState.getView() })
    try {
      let previews = []
      if (appState.getView() === "queue") {
        previews = await Promise.all(
          appState.getScreenshotQueue().map(async (path) => ({
            path,
            preview: await appState.getImagePreview(path)
          }))
        )
      } else {
        previews = await Promise.all(
          appState.getExtraScreenshotQueue().map(async (path) => ({
            path,
            preview: await appState.getImagePreview(path)
          }))
        )
      }
      // previews.forEach((preview: any) => console.log(preview.path))
      return previews
    } catch (error) {
      // console.error("Error getting screenshots:", error)
      throw error
    }
  })

  safeIpcHandle("get-image-preview", async (event, filepath: string) => {
    try {
      return await appState.getImagePreview(filepath);
    } catch (error) {
      throw error;
    }
  })

  safeIpcHandle("get-active-shortcut", async () => {
    return appState.shortcutsHelper.getActiveScreenshotShortcut();
  })

  safeIpcHandle("toggle-window", async () => {
    appState.toggleMainWindow()
  })

  safeIpcHandle("show-window", async () => {
    // Default show main window (Launcher usually)
    appState.showMainWindow()
  })

  safeIpcHandle("hide-window", async () => {
    appState.hideMainWindow()
  })

  safeIpcHandle("minimize-current-window", async (event) => {
    const senderWindow = BrowserWindow.fromWebContents(event.sender)
    const overlayWindow = appState.getWindowHelper().getOverlayWindow()
    const isUndetectable = appState.getUndetectable()

    if (!senderWindow || senderWindow.isDestroyed()) {
      return
    }

    if (isUndetectable) {
      // In Ghost Mode, minimize means completely disappear (hide)
      senderWindow.hide()
      return
    }

    // Normal Mode
    if (overlayWindow && senderWindow === overlayWindow) {
      appState.getWindowHelper().switchToLauncher()
      return
    }

    senderWindow.minimize()
  })

  safeIpcHandle("reset-queues", async () => {
    try {
      appState.clearQueues()
      // console.log("Screenshot queues have been cleared.")
      return { success: true }
    } catch (error: unknown) {
      // console.error("Error resetting queues:", error)
      return { success: false, error: getErrorMessage(error) }
    }
  })

  // Context Management Handlers
  safeIpcHandle("save-resume-text", async (event, text: string) => {
    await appState.contextManager.saveResumeText(text);
    return { success: true };
  });

  safeIpcHandle("save-jd-text", async (event, text: string) => {
    await appState.contextManager.saveJDText(text);
    return { success: true };
  });

  safeIpcHandle("save-project-text", async (event, text: string) => {
    await appState.contextManager.saveProjectKnowledgeText(text);
    return { success: true };
  });

  safeIpcHandle("save-agenda-text", async (event, text: string) => {
    await appState.contextManager.saveAgendaText(text);
    return { success: true };
  });

  safeIpcHandle("upload-resume", async (event, filePath: string) => {
    const text = await appState.contextManager.processFile(filePath, 'resume');
    return { success: true, text };
  });

  safeIpcHandle("upload-jd", async (event, filePath: string) => {
    const text = await appState.contextManager.processFile(filePath, 'jd');
    return { success: true, text };
  });

  safeIpcHandle("upload-project", async (event, filePath: string) => {
    const text = await appState.contextManager.processFile(filePath, 'project');
    return { success: true, text };
  });

  safeIpcHandle("upload-agenda", async (event, filePath: string) => {
    const text = await appState.contextManager.processFile(filePath, 'agenda');
    return { success: true, text };
  });

  safeIpcHandle("get-context-documents", async () => {
    const resumeText = appState.contextManager.getResumeText();
    const jdText = appState.contextManager.getJDText();
    const projectText = appState.contextManager.getProjectKnowledgeText();
    const agendaText = appState.contextManager.getAgendaText();
    const isMeetingMode = appState.credentialsManager.getIsMeetingMode();
    return { resumeText, jdText, projectText, agendaText, isMeetingMode };
  });

  safeIpcHandle("clear-resume", async () => {
    appState.contextManager.clearResume();
    return { success: true };
  });

  safeIpcHandle("clear-jd", async () => {
    appState.contextManager.clearJD();
    return { success: true };
  });

  safeIpcHandle("clear-project", async () => {
    appState.contextManager.clearProjectKnowledge();
    return { success: true };
  });

  safeIpcHandle("clear-agenda", async () => {
    appState.contextManager.clearAgenda();
    return { success: true };
  });

  safeIpcHandle("get-user-profile", async () => {
    try {
      return DatabaseManager.getInstance().getUserProfile();
    } catch (err: unknown) {
      log.error('get-user-profile failed (database may not be initialized):', getErrorMessage(err));
      return null;
    }
  });

  safeIpcHandle("save-user-profile", async (_event, profile: UserProfileRecord) => {
    let result: { success: boolean; error?: string; profile?: UserProfileRecord };
    try {
      result = DatabaseManager.getInstance().saveUserProfile(profile);
    } catch (err: unknown) {
      log.error('save-user-profile database write failed:', getErrorMessage(err));
      result = { success: false, error: 'Could not save your profile locally. Please restart the app and try again.' };
    }

    if (!result.success) {
      return result;
    }

    let cloudSync: { success: boolean; error?: string } | undefined;
    try {
      const { LicenseManager } = require('./services/LicenseManager');
      const syncResult = await Promise.race([
        LicenseManager.getInstance().syncUserProfile(result.profile),
        new Promise<{ success: false; error: string }>((resolve) => {
          setTimeout(() => resolve({
            success: false,
            error: 'Cloud sync timed out. Your profile was saved locally and will retry later.',
          }), 15000);
        }),
      ]);

      if ('cloudSyncError' in syncResult && syncResult.cloudSyncError) {
        cloudSync = { success: false, error: syncResult.cloudSyncError };
      } else if (!syncResult.success && syncResult.error) {
        cloudSync = { success: false, error: syncResult.error };
      } else {
        cloudSync = { success: true };
      }
    } catch (err: unknown) {
      log.warn('LicenseManager unavailable for background sync:', getErrorMessage(err));
      cloudSync = { success: false, error: 'Cloud sync is unavailable right now. Your profile was saved locally.' };
    }

    return { ...result, cloudSync };
  });


  // Generate suggestion from transcript - Ghost Writer style text-only reasoning
  safeIpcHandle("generate-suggestion", async (event, context: string, lastQuestion: string) => {
    try {
      const suggestion = await appState.processingHelper.getLLMHelper().generateSuggestion(context, lastQuestion)
      return { suggestion }
    } catch (error: unknown) {
      // console.error("Error generating suggestion:", error)
      throw error
    }
  })

  // IPC handler for analyzing image from file path
  safeIpcHandle("analyze-image-file", async (event, path: string) => {
    try {
      const result = await appState.processingHelper.getLLMHelper().analyzeImageFile(path)
      return result
    } catch (error: unknown) {
      // console.error("Error in analyze-image-file handler:", error)
      throw error
    }
  })

  safeIpcHandle("clear-llm-session-context", async () => {
    appState.processingHelper.getLLMHelper().clearSessionContext();
    return { success: true };
  })

  safeIpcHandle("gemini-chat", async (event, message: string, imagePath?: string, context?: string, options?: { skipSystemPrompt?: boolean }, imagePaths?: string[]) => {
    try {
      if (appState.getIsMeetingActive() && !options?.skipSystemPrompt) {
        const result = await appState.getIntelligenceManager().runActiveSessionQuestion(message);
        const { RemoteServer } = require('./services/RemoteServer');
        RemoteServer.getInstance().pushAnswer(result);
        return result;
      }

      const systemPrompt = options?.skipSystemPrompt
        ? undefined
        : buildGroundedChatSystemPrompt(appState);

      // Normalize imagePaths
      const resolvedImagePaths = imagePaths && imagePaths.length > 0
        ? imagePaths
        : (imagePath ? [imagePath] : undefined);

      const result = await appState.processingHelper.getLLMHelper().chatWithGemini({
        message,
        imagePath: resolvedImagePaths?.[0],
        imagePaths: resolvedImagePaths,
        context,
        systemPrompt,
        options: { skipSystemPrompt: options?.skipSystemPrompt }
      });

      log.info(`gemini - chat response: `, result ? result.substring(0, 50) : "(empty)");

      // Don't process empty responses
      if (!result || result.trim().length === 0) {
        log.warn("Empty response from LLM, not updating IntelligenceManager");
        throw new Error('The selected model returned an empty response.');
      }

      // Sync with IntelligenceManager so Follow-Up/Recap work
      const intelligenceManager = appState.getIntelligenceManager();

      // 1. Add user question to context (as 'user')
      intelligenceManager.addTranscript({
        text: message,
        speaker: 'user',
        timestamp: Date.now(),
        final: true
      });

      // 2. Add assistant response and set as last message
      log.info(`Updating IntelligenceManager with assistant message...`);
      intelligenceManager.addAssistantMessage(result);
      log.info(`Updated IntelligenceManager.Last message: `, intelligenceManager.getLastAssistantMessage()?.substring(0, 50));

      const { RemoteServer } = require('./services/RemoteServer');
      RemoteServer.getInstance().pushAnswer(result);

      // Log Usage
      intelligenceManager.logUsage('chat', message, result);

      return result;
    } catch (error: unknown) {
      // console.error("Error in gemini-chat handler:", error);
      throw error;
    }
  });

  // Streaming IPC Handler
  safeIpcHandle("gemini-chat-stream", async (event, message: string, imagePath?: string, context?: string, options?: { skipSystemPrompt?: boolean }, imagePaths?: string[]): Promise<null> => {
    try {
      log.info("gemini-chat-stream started using LLMHelper.streamChat");
      if (appState.getIsMeetingActive() && !options?.skipSystemPrompt) {
        const result = await appState.getIntelligenceManager().runActiveSessionQuestion(message);
        const { RemoteServer } = require('./services/RemoteServer');
        event.sender.send("gemini-stream-token", result);
        event.sender.send("gemini-stream-done");
        RemoteServer.getInstance().pushAnswer(result, context);
        return null;
      }

      const llmHelper = appState.processingHelper.getLLMHelper();
      const systemPrompt = options?.skipSystemPrompt
        ? undefined
        : buildGroundedChatSystemPrompt(appState);

      // Normalize imagePaths
      const resolvedImagePaths = imagePaths && imagePaths.length > 0
        ? imagePaths
        : (imagePath ? [imagePath] : undefined);

      // Update IntelligenceManager with USER message immediately
      const intelligenceManager = appState.getIntelligenceManager();
      intelligenceManager.addTranscript({
        text: message,
        speaker: 'user',
        timestamp: Date.now(),
        final: true
      });

      let fullResponse = "";

      // Merge the latest live transcript with any UI-provided chat context.
      try {
        const autoContext = intelligenceManager.getFormattedContext(100);
        const mergedContext = mergeRecentTranscriptContext(context, autoContext);
        if (mergedContext && mergedContext !== context) {
          context = mergedContext;
          log.info(`Merged recent live transcript into gemini-chat-stream context (${context.length} chars)`);
        }
      } catch (ctxErr) {
        log.warn("Failed to merge live transcript context:", ctxErr);
      }

      try {
        // USE streamChat which handles routing with structured payload
        const stream = llmHelper.streamChat({
          message,
          imagePath: resolvedImagePaths?.[0],
          imagePaths: resolvedImagePaths,
          context,
          systemPrompt,
          options: { skipSystemPrompt: options?.skipSystemPrompt }
        });

        const { RemoteServer } = require('./services/RemoteServer');
        for await (const token of stream) {
          event.sender.send("gemini-stream-token", token);
          RemoteServer.getInstance().pushToken(token);
          fullResponse += token;
        }

        if (!fullResponse.trim()) {
          throw new Error('The selected model returned an empty response.');
        }
        event.sender.send("gemini-stream-done");
        RemoteServer.getInstance().pushAnswer(fullResponse, context);

        // Update IntelligenceManager with ASSISTANT message after completion
        if (fullResponse.trim().length > 0) {
          intelligenceManager.addAssistantMessage(fullResponse);
          // Log Usage for streaming chat
          intelligenceManager.logUsage('chat', message, fullResponse);
        }

      } catch (streamError: unknown) {
        log.error("Streaming error:", streamError);
        event.sender.send("gemini-stream-error", getErrorMessage(streamError, "Unknown streaming error"));
      }

      return null; // Return null as data is sent via events

    } catch (error: unknown) {
      log.error("Error in gemini-chat-stream setup:", error);
      throw error;
    }
  });

  safeIpcHandle("quit-app", () => {
    app.quit()
  })

  safeIpcHandle("quit-and-install-update", () => {
    log.info('quit-and-install-update handler called')
    appState.quitAndInstallUpdate()
  })

  safeIpcHandle("delete-meeting", async (_, id: string) => {
    return DatabaseManager.getInstance().deleteMeeting(id);
  });

  safeIpcHandle("check-for-updates", async () => {
    await appState.checkForUpdates()
  })

  safeIpcHandle("download-update", async () => {
    appState.downloadUpdate()
  })

  // Window movement handlers
  safeIpcHandle("move-window-left", async () => {
    appState.moveWindowLeft()
  })

  safeIpcHandle("move-window-right", async () => {
    appState.moveWindowRight()
  })

  safeIpcHandle("move-window-up", async () => {
    appState.moveWindowUp()
  })

  safeIpcHandle("move-window-down", async () => {
    appState.moveWindowDown()
  })

  safeIpcHandle("center-and-show-window", async () => {
    appState.centerAndShowWindow()
  })

  // Settings Window
  safeIpcHandle("toggle-settings-window", (event, { x, y } = {}) => {
    appState.settingsWindowHelper.toggleWindow(x, y)
  })

  safeIpcHandle("close-settings-window", () => {
    appState.settingsWindowHelper.closeWindow()
  })



  safeIpcHandle("set-undetectable", async (_, state: boolean) => {
    appState.setUndetectable(state)
    return { success: true }
  })

  safeIpcHandle("set-disguise", async (_, mode: 'terminal' | 'settings' | 'activity' | 'none') => {
    appState.setDisguise(mode)
    return { success: true }
  })

  safeIpcHandle("get-undetectable", async () => {
    return appState.getUndetectable()
  })

  safeIpcHandle("set-open-at-login", async (_, openAtLogin: boolean) => {
    app.setLoginItemSettings({
      openAtLogin,
      openAsHidden: false,
      path: app.getPath('exe') // Explicitly point to executable for production reliability
    });
    return { success: true };
  });

  safeIpcHandle("get-open-at-login", async () => {
    const settings = app.getLoginItemSettings();
    return settings.openAtLogin;
  });

  // ==========================================
  // Meeting Lifecycle Handlers
  // ==========================================

  // LLM and STT Handlers are now primarily managed in focused modules:
  // - electron/ipc/credentialHandlers.ts
  // - electron/ipc/sttHandlers.ts
  // - electron/ipc/intelligenceHandlers.ts

  // ==========================================
  // Meeting Lifecycle Handlers
  // ==========================================

  safeIpcHandle("start-meeting", async (_event, metadata?: MeetingStartMetadata) => {
    try {
      const { LicenseManager } = require('./services/LicenseManager') as typeof import('./services/LicenseManager');
      const gate = LicenseManager.getInstance().isAccessCurrentlyAllowed();
      if (!gate.allowed) {
        return {
          success: false,
          error: gate.reason || 'Sign in and ensure active access before starting a meeting.',
        };
      }
      await appState.startMeeting(metadata);
      return { success: true };
    } catch (error: unknown) {
      log.error("Error starting meeting:", error);
      return { success: false, error: getErrorMessage(error) };
    }
  });

  safeIpcHandle("end-meeting", async () => {
    try {
      await appState.endMeeting();
      return { success: true };
    } catch (error: unknown) {
      log.error("Error ending meeting:", error);
      return { success: false, error: getErrorMessage(error) };
    }
  });

  safeIpcHandle("get-recent-meetings", async () => {
    // Fetch from SQLite (limit 50)
    return DatabaseManager.getInstance().getRecentMeetings(50);
  });

  safeIpcHandle("get-meeting-details", async (_event, id: string) => {
    // Helper to fetch full details
    return DatabaseManager.getInstance().getMeetingDetails(id);
  });

  safeIpcHandle("regenerate-meeting-summary", async (_event, id: string, options?: RegenerateMeetingSummaryOptions) => {
    return appState.getIntelligenceManager().regenerateMeetingSummary(id, options);
  });

  safeIpcHandle("update-meeting-title", async (_, { id, title }: { id: string; title: string }) => {
    return DatabaseManager.getInstance().updateMeetingTitle(id, title);
  });

  safeIpcHandle("update-meeting-summary", async (_, { id, updates }: { id: string; updates: MeetingSummaryUpdates }) => {
    return DatabaseManager.getInstance().updateMeetingSummary(id, updates);
  });

  safeIpcHandle("update-meeting-user-notes", async (_, { id, userNotes }: { id: string; userNotes: string }) => {
    return DatabaseManager.getInstance().updateMeetingUserNotes(id, userNotes);
  });

  safeIpcHandle("set-active-session-notes", async (_, notes: string) => {
    appState.getIntelligenceManager().setActiveSessionNotes(notes);
    return { success: true };
  });

  safeIpcHandle("get-active-session-notes", async () => {
    return appState.getIntelligenceManager().getActiveSessionNotes();
  });

  safeIpcHandle("set-active-session-template", async (_, templateId: MeetingSummaryTemplateId | null) => {
    appState.getIntelligenceManager().setActiveSessionTemplate(templateId);
    return { success: true };
  });

  safeIpcHandle("get-active-session-template", async () => {
    return appState.getIntelligenceManager().getActiveSessionTemplate();
  });

  safeIpcHandle("export-meeting-markdown", async (event, { filename, content }: { filename: string; content: string }) => {
    try {
      const ownerWindow = BrowserWindow.fromWebContents(event.sender) ?? BrowserWindow.getFocusedWindow();
      const saveOptions: Electron.SaveDialogOptions = {
        title: "Export Meeting Notes",
        defaultPath: filename || "ghost-writer-notes.md",
        filters: [
          { name: "Markdown", extensions: ["md"] },
          { name: "Text", extensions: ["txt"] },
        ],
      };
      const result = ownerWindow
        ? await dialog.showSaveDialog(ownerWindow, saveOptions)
        : await dialog.showSaveDialog(saveOptions);

      if (result.canceled || !result.filePath) {
        return { success: false, cancelled: true };
      }

      fs.writeFileSync(result.filePath, content, "utf8");
      return { success: true, filePath: result.filePath };
    } catch (error: unknown) {
      log.error("Failed to export meeting markdown:", error);
      return { success: false, error: getErrorMessage(error) };
    }
  });

  safeIpcHandle("seed-demo", async (_, options?: { force?: boolean }) => {
    const shouldForce = !!options?.force;
    const db = DatabaseManager.getInstance();

    if (!shouldForce && db.meetingExists('demo-meeting')) {
      return { success: true, seeded: false };
    }

    db.seedDemoMeeting();

    // Trigger RAG processing for the new demo meeting
    const ragManager = appState.getRAGManager();
    if (ragManager && ragManager.isReady()) {
      ragManager.reprocessMeeting('demo-meeting').catch((err: unknown) => log.error('Failed to reprocess demo meeting:', err));
    }

    BrowserWindow.getAllWindows().forEach((win) => {
      if (!win.isDestroyed()) {
        win.webContents.send('meetings-updated');
      }
    });

    return { success: true, seeded: true };
  });

  safeIpcHandle("flush-database", async () => {
    const result = DatabaseManager.getInstance().clearAllData();
    return { success: result };
  });

  safeIpcHandle("open-external", async (event, url: string) => {
    try {
      const parsed = new URL(url);
      if (['http:', 'https:', 'mailto:'].includes(parsed.protocol)) {
        await shell.openExternal(url);
      } else {
        log.warn(`Blocked potentially unsafe open-external: ${url}`);
      }
    } catch {
      log.warn(`Invalid URL in open-external: ${url}`);
    }
  });

  // ==========================================
  // Theme System Handlers
  // ==========================================

  safeIpcHandle("theme:get-mode", () => {
    const tm = appState.getThemeManager();
    return {
      mode: tm.getMode(),
      resolved: tm.getResolvedTheme()
    };
  });

  safeIpcHandle("theme:set-mode", (_, mode: 'system' | 'light' | 'dark') => {
    appState.getThemeManager().setMode(mode);
    return { success: true };
  });

  // ==========================================
  // Remote Display Handlers
  // ==========================================
  safeIpcHandle("get-remote-display-url", async () => {
    return {
      url: appState.remoteServer.isRunning() ? appState.remoteServer.getConnectionUrl() : '',
      port: appState.credentialsManager.getRemoteDisplayPort(),
      isActive: appState.remoteServer.isRunning()
    };
  });

  safeIpcHandle("restart-remote-server", async () => {
    if (!appState.credentialsManager.getRemoteDisplayEnabled()) {
      return { success: false, error: 'Enable Remote Display before starting its local server.' };
    }
    appState.remoteServer.stop();
    appState.remoteServer.start();
    return { success: true, url: appState.remoteServer.getConnectionUrl() };
  });

}
