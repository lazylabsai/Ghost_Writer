import { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain } from "electron"
import path from "path"
import fs from "fs"

const APP_NAME = "Ghost Writer";
const LEGACY_USER_DATA_NAME = "Electron";

function copyIfMissing(sourcePath: string, targetPath: string): void {
  if (!fs.existsSync(sourcePath) || fs.existsSync(targetPath)) {
    return;
  }

  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.cpSync(sourcePath, targetPath, { recursive: true });
}

function normalizeUserDataPath(): void {
  try {
    app.setName(APP_NAME);
    const overrideUserDataDir = process.env.GHOST_WRITER_USER_DATA_DIR?.trim();
    if (overrideUserDataDir) {
      fs.mkdirSync(overrideUserDataDir, { recursive: true });
      app.setPath("userData", overrideUserDataDir);
      return;
    }

    const appDataPath = app.getPath("appData");
    const desiredUserDataPath = path.join(appDataPath, APP_NAME);
    const legacyUserDataPath = path.join(appDataPath, LEGACY_USER_DATA_NAME);

    if (app.getPath("userData") !== desiredUserDataPath) {
      app.setPath("userData", desiredUserDataPath);
    }

    // Check if we've already migrated to avoid expensive fs calls
    const migrationFlag = path.join(desiredUserDataPath, ".migrated");
    if (fs.existsSync(migrationFlag)) {
      return;
    }

    if (!fs.existsSync(legacyUserDataPath) || legacyUserDataPath === desiredUserDataPath) {
      if (!fs.existsSync(desiredUserDataPath)) fs.mkdirSync(desiredUserDataPath, { recursive: true });
      fs.writeFileSync(migrationFlag, "done");
      return;
    }

    const entriesToMigrate = [
      "credentials.enc",
      "calendar_tokens.enc",
      "ghost-writer.db",
      "theme-config.json",
      "install_id.txt",
      "install_ping_sent.txt",
      "context_documents",
      "whisper",
      "ai-runtime",
      "logs"
    ];

    for (const entry of entriesToMigrate) {
      copyIfMissing(
        path.join(legacyUserDataPath, entry),
        path.join(desiredUserDataPath, entry)
      );
    }

    // Mark migration as complete
    if (!fs.existsSync(desiredUserDataPath)) fs.mkdirSync(desiredUserDataPath, { recursive: true });
    fs.writeFileSync(migrationFlag, "done");
  } catch {
    // Path normalization is best-effort and should never block app startup.
  }
}

normalizeUserDataPath();

const gotSingleInstanceLock =
  process.env.GHOST_WRITER_PACKAGED_SMOKE_TEST === '1'
    ? true
    : app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  logger.createChild('Main').info("Another instance is already running. Signals sent to focus it. Exiting.");
  app.quit();
} else {
  app.on('second-instance', () => {
    // Someone tried to run a second instance, we should focus our window.
    const state = AppState.getInstance();
    if (state) {
      const win = state.getMainWindow();
      if (win) {
        if (win.isMinimized()) win.restore();
        win.show(); // Handles both hidden windows and bringing to front
        win.focus();
      }
    }
  });
}

import { autoUpdater } from "electron-updater"
require('dotenv').config({ quiet: true });

// Handle stdout/stderr errors at the process level to prevent EIO crashes
// This is critical for Electron apps that may have their terminal detached
process.stdout?.on?.('error', () => { });
process.stderr?.on?.('error', () => { });

// Structured logging - replaces ad-hoc console overrides
import { logger, installConsoleOverrides } from "./utils/logger";
logger.init();
installConsoleOverrides();

// Global process-level error handlers — catch unhandled errors before they crash the app
const processLog = logger.createChild('Process');

process.on('uncaughtException', (error: Error) => {
  processLog.fatal('Uncaught exception', error);
  // Don't quit — Electron apps should try to recover
});

process.on('unhandledRejection', (reason: unknown) => {
  processLog.error('Unhandled promise rejection', reason instanceof Error ? reason : new Error(String(reason)));
});

import { initializeIpcHandlers } from "./ipcHandlers"
import { WindowHelper } from "./WindowHelper"
import { SettingsWindowHelper } from "./SettingsWindowHelper"
import { ScreenshotHelper } from "./ScreenshotHelper"
import { ShortcutsHelper } from "./shortcuts"
import { ProcessingHelper } from "./ProcessingHelper"

import { IntelligenceManager } from "./IntelligenceManager"
import { SystemAudioCapture } from "./audio/SystemAudioCapture"
import { MicrophoneCapture } from "./audio/MicrophoneCapture"
import { DeepgramStreamingSTT } from "./audio/DeepgramStreamingSTT"
import { ThemeManager } from "./ThemeManager"
import { RAGManager } from "./rag/RAGManager"
import { RemoteServer } from "./services/RemoteServer"
import { DatabaseManager } from "./db/DatabaseManager"
import { CredentialsManager } from "./services/CredentialsManager"
import { ISTT, STTFactory } from "./audio/STTFactory"
import { AudioRingBuffer } from "./audio/AudioRingBuffer"
import { SpeakerIdentityService } from "./audio/SpeakerIdentityService"
import { AudioDevices } from "./audio/AudioDevices"
import { PcmUtteranceSegmenter, PcmUtterance } from "./audio/PcmUtteranceSegmenter"
import { TranscriptSegmentRegistry } from "./audio/TranscriptSegmentRegistry"
import { LocalNativeSTT } from "./audio/LocalNativeSTT"
import { LocalSttModelManager } from "./audio/LocalSttModelManager"
import { DualStreamEchoGuard } from "./audio/DualStreamEchoGuard"
import {
  findRetroactiveEchoUserSegments,
  isLikelyEchoTranscript,
  pruneTranscriptEchoCandidates,
  RetroactiveUserTranscriptCandidate,
  TranscriptEchoCandidate
} from "./audio/echoSuppression";

import { ContextDocumentManager } from "./services/ContextDocumentManager"
import { AnalyticsManager } from "./services/AnalyticsManager"
import { AppSettingsStore } from "./settings/AppSettingsStore"
import type {
  AnswerStreamEvent,
  DiarizationMode,
  MeetingAudioConfiguration,
  MeetingAudioHealth,
  MeetingAudioMode,
  MeetingStartMetadata,
  SpeakerRole,
  TranscriptEvent,
} from "../shared/meetingTypes"
const log = logger.createChild('Main');

let pendingMeetingStartMetadata: MeetingStartMetadata | null = null;

export class AppState {
  private static instance: AppState | null = null

  private windowHelper: WindowHelper
  public settingsWindowHelper: SettingsWindowHelper
  private screenshotHelper: ScreenshotHelper
  public shortcutsHelper: ShortcutsHelper
  public processingHelper: ProcessingHelper

  private intelligenceManager: IntelligenceManager
  private themeManager: ThemeManager
  private ragManager: RAGManager | null = null
  public contextManager: ContextDocumentManager // Added Context Manager
  public credentialsManager: CredentialsManager // Added Credentials Manager
  public settingsStore: AppSettingsStore
  private analyticsManager: AnalyticsManager // Added Analytics Manager
  public remoteServer: RemoteServer // Added Remote Server
  private tray: Tray | null = null
  private updateAvailable: boolean = false
  private updateCheckInterval: NodeJS.Timeout | null = null
  private disguiseMode: 'terminal' | 'settings' | 'activity' | 'none' = 'none'

  // View management
  private view: "queue" | "solutions" = "queue"
  private isUndetectable: boolean = false

  private problemInfo: import("../shared/ipcTypes").ProblemStatementData | null = null // Allow null

  private hasDebugged: boolean = false
  private isMeetingActive: boolean = false; // Guard for session state leaks
  private recentInterviewerTranscripts: TranscriptEchoCandidate[] = [];

  // Processing events
  public readonly PROCESSING_EVENTS = {
    //global states
    UNAUTHORIZED: "procesing-unauthorized",
    NO_SCREENSHOTS: "processing-no-screenshots",

    //states for generating the initial solution
    INITIAL_START: "initial-start",
    PROBLEM_EXTRACTED: "problem-extracted",
    SOLUTION_SUCCESS: "solution-success",
    INITIAL_SOLUTION_ERROR: "solution-error",

    //states for processing the debugging
    DEBUG_START: "debug-start",
    DEBUG_SUCCESS: "debug-success",
    DEBUG_ERROR: "debug-error"
  } as const

  constructor() {
    // Initialize WindowHelper with this
    this.windowHelper = new WindowHelper(this)
    this.settingsWindowHelper = new SettingsWindowHelper()

    // Initialize ScreenshotHelper
    this.screenshotHelper = new ScreenshotHelper(this.view)

    // Initialize ProcessingHelper
    this.processingHelper = new ProcessingHelper(this)

    // Initialize ShortcutsHelper
    this.shortcutsHelper = new ShortcutsHelper(this)


    // Initialize IntelligenceManager with LLMHelper
    this.intelligenceManager = new IntelligenceManager(this.processingHelper.getLLMHelper())

    // Pre-requisites
    this.credentialsManager = CredentialsManager.getInstance();
    this.settingsStore = new AppSettingsStore(this.credentialsManager);
    this.themeManager = ThemeManager.getInstance();
    this.contextManager = ContextDocumentManager.getInstance();
    this.remoteServer = RemoteServer.getInstance();
    if (this.credentialsManager.getRemoteDisplayEnabled()) {
      this.remoteServer.start();
    }

    // Native Detection
    this.isNativeAudioAvailable = SystemAudioCapture.isAvailable() && MicrophoneCapture.isAvailable();
    if (!this.isNativeAudioAvailable) {
      log.warn('[AppState] Native Audio Module not available. Web Audio Fallback enabled.');
    }

    // Initialize RAG
    this.initializeRAGManager();

    this.setupIntelligenceEvents()

    // Cleanup any orphaned local STT server processes from a previous crash
    // Setup Ollama IPC

    // --- NEW SYSTEM AUDIO PIPELINE (SOX + NODE GOOGLE STT) ---
    // LAZY INIT: Do not setup pipeline here to prevent launch volume surge.
    // this.setupSystemAudioPipeline()

    // Initialize Auto-Updater and Remote Access Checks (Deferred)
    setImmediate(() => {
      this.setupAutoUpdater();

      const { LicenseManager } = require('./services/LicenseManager') as typeof import('./services/LicenseManager');
      LicenseManager.getInstance().startPeriodicChecks();

      // Initialize Analytics
      this.analyticsManager = AnalyticsManager.getInstance();
      this.analyticsManager.startTracking();

      // Seed demo meeting if database is empty to provide immediate user value
      try {
        const db = DatabaseManager.getInstance();
        const recent = db.getRecentMeetings(1);
        if (recent.length === 0) {
          processLog.info("No meetings found, seeding demo meeting.");
          db.seedDemoMeeting();
        }
      } catch (e) {
        processLog.error("Failed to seed demo meeting", e);
      }
    });
  }

  private initializeRAGManager(): void {
    try {
      const db = DatabaseManager.getInstance();
      const sqliteDb = db['db'];

      if (sqliteDb) {
        this.ragManager = new RAGManager({ db: sqliteDb });
        this.ragManager.setLLMHelper(this.processingHelper.getLLMHelper());
        this.intelligenceManager.setRAGManager(this.ragManager);
        log.info('[AppState] RAGManager initialized');
        setTimeout(() => {
          this.ragManager?.processUnindexedRecentMeetings(100)
            .then(result => {
              if (result.processed > 0) {
                log.info(`[AppState] RAG backfilled ${result.processed} recent meetings (${result.skipped} already indexed)`);
              }
            })
            .catch(error => log.error('[AppState] Failed to backfill recent meetings for RAG:', error));
        }, 5000);
      }
    } catch (error) {
      log.error('[AppState] Failed to initialize RAGManager:', error);
    }
  }

  private broadcastUpdaterEvent(channel: string, payload?: unknown): void {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        if (payload !== undefined) {
          win.webContents.send(channel, payload)
        } else {
          win.webContents.send(channel)
        }
      }
    }
  }

  private isWindowsStoreBuild(): boolean {
    return Boolean((process as NodeJS.Process & { windowsStore?: boolean }).windowsStore);
  }

  private setupAutoUpdater(): void {
    if (process.env.GHOST_WRITER_PACKAGED_SMOKE_TEST === '1') {
      return;
    }
    if (this.isWindowsStoreBuild()) {
      log.info("[AutoUpdater] Windows Store MSIX build detected; skipping GitHub auto-updater (managed by Microsoft Store)");
      return;
    }
    autoUpdater.autoDownload = false
    autoUpdater.autoInstallOnAppQuit = false  // Manual install only via button

    autoUpdater.on("checking-for-update", () => {
      log.info("[AutoUpdater] Checking for update...")
      this.broadcastUpdaterEvent("update-checking")
    })

    autoUpdater.on("update-available", (info) => {
      log.info("[AutoUpdater] Update available:", info.version)
      this.updateAvailable = true
      // Notify renderer that an update is available (for optional UI signal)
      this.broadcastUpdaterEvent("update-available", info)
    })

    autoUpdater.on("update-not-available", (info) => {
      log.info("[AutoUpdater] Update not available:", info.version)
      this.broadcastUpdaterEvent("update-not-available", info)
    })

    autoUpdater.on("error", (err) => {
      log.error("[AutoUpdater] Error:", err)
      this.broadcastUpdaterEvent("update-error", err.message)
    })

    autoUpdater.on("download-progress", (progressObj) => {
      let log_message = "Download speed: " + progressObj.bytesPerSecond
      log_message = log_message + " - Downloaded " + progressObj.percent + "%"
      log_message = log_message + " (" + progressObj.transferred + "/" + progressObj.total + ")"
      log.info("[AutoUpdater] " + log_message)
      this.broadcastUpdaterEvent("download-progress", progressObj)
    })

    autoUpdater.on("update-downloaded", (info) => {
      log.info("[AutoUpdater] Update downloaded:", info.version)
      // Notify renderer that update is ready to install
      this.broadcastUpdaterEvent("update-downloaded", info)
    })

    // Only skip the automatic check in development
    if (process.env.NODE_ENV === "development") {
      log.info("[AutoUpdater] Skipping automatic update check in development mode")
      return
    }

    // Start checking for updates and re-check every 6 hours while running
    const runUpdateCheck = () => {
      autoUpdater.checkForUpdatesAndNotify().catch(err => {
        log.error("[AutoUpdater] Failed to check for updates:", err)
      })
    }

    runUpdateCheck()
    if (this.updateCheckInterval) {
      clearInterval(this.updateCheckInterval)
    }
    this.updateCheckInterval = setInterval(runUpdateCheck, 6 * 60 * 60 * 1000)
    this.updateCheckInterval.unref()
  }

  public stopAutoUpdater(): void {
    if (this.updateCheckInterval) {
      clearInterval(this.updateCheckInterval)
      this.updateCheckInterval = null
    }
  }


  public async quitAndInstallUpdate(): Promise<void> {
    if (this.isWindowsStoreBuild()) {
      log.info('[AutoUpdater] quitAndInstallUpdate skipped for Windows Store build');
      return;
    }
    log.info('[AutoUpdater] quitAndInstall called - applying update...')

    // Windows: use standard quitAndInstall directly
    setImmediate(() => {
      try {
        autoUpdater.quitAndInstall(false, true)
      } catch (err) {
        log.error('[AutoUpdater] quitAndInstall failed:', err)
        app.exit(0)
      }
    })
  }

  public async checkForUpdates(): Promise<void> {
    if (this.isWindowsStoreBuild()) {
      log.info('[AutoUpdater] checkForUpdates skipped for Windows Store build');
      return;
    }
    await autoUpdater.checkForUpdatesAndNotify()
  }

  public downloadUpdate(): void {
    if (this.isWindowsStoreBuild()) {
      log.info('[AutoUpdater] downloadUpdate skipped for Windows Store build');
      return;
    }
    autoUpdater.downloadUpdate()
  }

  // New Property for System Audio & Microphone
  private systemAudioCapture: SystemAudioCapture | null = null;
  private microphoneCapture: MicrophoneCapture | null = null;
  private audioTestCapture: MicrophoneCapture | null = null; // For audio settings test
  private googleSTT: ISTT | null = null; // Interviewer
  private googleSTT_User: ISTT | null = null; // User
  private sttReconfigureChain: Promise<void> = Promise.resolve();
  private speakerIdentity = new SpeakerIdentityService();
  private roomAudioRing: AudioRingBuffer | null = null;
  private utteranceSegmenters = new Map<'system' | 'microphone', PcmUtteranceSegmenter>();
  private utteranceAudio = new Map<string, Buffer>();
  private dualStreamEchoGuard = new DualStreamEchoGuard();
  private utteranceSystemAudioActive = new Map<string, boolean>();
  private recentUserTranscripts: Array<RetroactiveUserTranscriptCandidate & { payload: TranscriptEvent }> = [];
  private echoSuppressedCount = 0;
  private segmentRegistry = new TranscriptSegmentRegistry();
  private sttReadyRoles = new Set<'interviewer' | 'user' | 'room'>();
  private fallbackSequences = new Map<string, number>();
  private audioStreamStartedAt = 0;
  private meetingAudioConfig: MeetingAudioConfiguration = {
    mode: 'same-device-dual-stream',
    diarizationMode: 'cloud',
  };
  private audioHealth: MeetingAudioHealth = {
    status: 'idle',
    mode: 'same-device-dual-stream',
    diarizationMode: 'cloud',
    microphoneStatus: 'idle',
    systemAudioStatus: 'idle',
    sttStatus: 'idle',
    diarizationStatus: 'idle',
    microphoneFrames: 0,
    lastAudioAt: null,
    lastTranscriptAt: null,
    transcriptionDelayMs: null,
    fallbackActive: false,
    fallbackSources: [],
    microphoneLevel: 0,
    lastSpeakerConfidence: null,
    uncertainSegments: 0,
    echoSuppressedCount: 0,
  };
  private frameWaiters = new Map<'system' | 'microphone', Set<{ resolve: () => void; cancel: () => void }>>();
  private lastAudioFrameAt: Record<'system' | 'microphone', number | null> = {
    system: null,
    microphone: null,
  };
  private lastSpeechAudioAt: number | null = null;
  private lastSttRecoveryAt = 0;
  private audioWatchdog: NodeJS.Timeout | null = null;
  private voiceEnrollmentSamples: Buffer[] = [];

  private isNativeAudioAvailable: boolean = true;
  private fallbackToWebAudio: boolean = false;

  private getBufferVolume(buf: Buffer): number {
    let sum = 0;
    for (let i = 0; i < buf.length; i += 2) {
      if (i + 1 < buf.length) {
        sum += Math.abs(buf.readInt16LE(i));
      }
    }
    return buf.length > 0 ? sum / (buf.length / 2) : 0;
  }

  public getAudioHealth(): MeetingAudioHealth {
    return { ...this.audioHealth };
  }

  public routeRawAudioFrame(frame: {
    source: 'system' | 'microphone';
    pcm: Uint8Array | Buffer;
    sampleRate?: number;
    capturedAt?: number;
    captureId?: string;
    sequence?: number;
  }): { accepted: boolean; reason?: string } {
    if (!this.isMeetingActive && this.audioHealth.status !== 'starting') {
      return { accepted: false, reason: 'No meeting capture is active.' };
    }
    if (!frame || (frame.source !== 'system' && frame.source !== 'microphone')) {
      return { accepted: false, reason: 'Invalid audio source.' };
    }
    if (frame.sampleRate !== 16_000) {
      return { accepted: false, reason: 'Fallback audio must be PCM16 16 kHz mono.' };
    }
    const captureId = String(frame.captureId || '');
    const sequence = Number(frame.sequence);
    if (!captureId || !Number.isSafeInteger(sequence) || sequence < 0) {
      return { accepted: false, reason: 'Fallback audio frame is missing its capture sequence.' };
    }
    const sequenceKey = `${frame.source}:${captureId}`;
    const previousSequence = this.fallbackSequences.get(sequenceKey);
    if (previousSequence !== undefined && sequence <= previousSequence) {
      return { accepted: false, reason: 'Duplicate or out-of-order fallback frame.' };
    }
    this.fallbackSequences.set(sequenceKey, sequence);
    const pcm = Buffer.isBuffer(frame.pcm) ? frame.pcm : Buffer.from(frame.pcm);
    if (!pcm.length || pcm.length % 2 !== 0) return { accepted: false, reason: 'Invalid PCM16 frame.' };
    this.routeMeetingPcm(frame.source, pcm, frame.capturedAt || Date.now());
    return { accepted: true };
  }

  private recordAudioFrame(source: 'system' | 'microphone', pcm: Buffer): void {
    const now = Date.now();
    this.lastAudioFrameAt[source] = now;
    this.audioHealth.lastAudioAt = now;
    const previousSourceStatus = source === 'microphone'
      ? this.audioHealth.microphoneStatus
      : this.audioHealth.systemAudioStatus;
    if (source === 'microphone') {
      this.audioHealth.microphoneFrames += 1;
      this.audioHealth.microphoneStatus = 'ready';
      this.audioHealth.microphoneLevel = Math.min(1, this.getBufferVolume(pcm) / 12_000);
    } else {
      this.audioHealth.systemAudioStatus = 'ready';
    }
    if (this.getBufferVolume(pcm) > 500) this.lastSpeechAudioAt = now;
    const waiters = this.frameWaiters.get(source);
    if (waiters?.size) {
      for (const waiter of waiters) waiter.resolve();
      waiters.clear();
    }
    const captureReady = this.audioHealth.microphoneStatus === 'ready';
    if (captureReady && this.audioHealth.sttStatus === 'ready') {
      this.audioHealth.status = 'ready';
      this.audioHealth.message = this.meetingAudioConfig.mode === 'same-device-dual-stream'
        && this.audioHealth.systemAudioStatus !== 'ready'
        ? 'Waiting for meeting audio.'
        : undefined;
    }
    if (previousSourceStatus !== 'ready' || this.getBufferVolume(pcm) > 0) {
      this.emitAudioHealth();
    }
  }

  private routeMeetingPcm(source: 'system' | 'microphone', pcm: Buffer, capturedAt = Date.now()): void {
    this.recordAudioFrame(source, pcm);
    if (this.meetingAudioConfig.mode === 'same-device-dual-stream') {
      this.dualStreamEchoGuard.recordFrame(source, pcm, capturedAt);
    }
    if (source === 'microphone' && this.meetingAudioConfig.mode === 'room-mic') {
      this.roomAudioRing?.append(pcm);
    }
    const stt = source === 'system' ? this.googleSTT : (
      this.meetingAudioConfig.mode === 'room-mic' ? this.googleSTT : this.googleSTT_User
    );
    if (!stt) return;
    const segmenter = this.utteranceSegmenters.get(source);
    const utterances = segmenter?.push(pcm, capturedAt) || [];
    for (const utterance of utterances) {
      if (source === 'microphone' && this.meetingAudioConfig.mode === 'same-device-dual-stream') {
        const echoCheck = this.dualStreamEchoGuard.evaluateMicrophoneUtterance(utterance.pcm, utterance.capturedAt);
        if (echoCheck.isEcho) {
          this.echoSuppressedCount += 1;
          this.updateAudioHealth({ echoSuppressedCount: this.echoSuppressedCount });
          log.info(
            `[EchoGuard] Suppressed speaker bleed (${echoCheck.reason}, corr=${echoCheck.maxCorrelation.toFixed(2)}, lag=${echoCheck.bestLagMs}ms)`,
          );
          continue;
        }
        this.utteranceSystemAudioActive.set(utterance.segmentId, echoCheck.systemWasActive);
        if (this.utteranceSystemAudioActive.size > 100) {
          const oldest = this.utteranceSystemAudioActive.keys().next().value;
          if (oldest) this.utteranceSystemAudioActive.delete(oldest);
        }
      }
      this.routeFinalizedUtterance(stt, utterance);
    }
    if (!stt.prefersUtteranceInput) stt.write(pcm);
  }

  private routeFinalizedUtterance(stt: ISTT, utterance: PcmUtterance): void {
    if (!stt.writeUtterance) return;
    // The same immutable byte sequence is retained for speaker identity and
    // passed to local STT. This prevents text/identity boundary drift.
    this.utteranceAudio.set(utterance.segmentId, utterance.pcm);
    if (this.utteranceAudio.size > 100) {
      const oldest = this.utteranceAudio.keys().next().value;
      if (oldest) this.utteranceAudio.delete(oldest);
    }
    void stt.writeUtterance(utterance.pcm, {
      segmentId: utterance.segmentId,
      start: utterance.startSeconds,
      end: utterance.endSeconds,
      capturedAt: utterance.capturedAt,
    });
  }

  public reportAudioFallbackIssue(source: 'system' | 'microphone', message: string): void {
    this.updateAudioHealth({
      status: 'degraded',
      microphoneStatus: source === 'microphone' ? 'failed' : this.audioHealth.microphoneStatus,
      systemAudioStatus: source === 'system' ? 'failed' : this.audioHealth.systemAudioStatus,
      message,
    });
  }

  private waitForAudioFrame(source: 'system' | 'microphone', timeoutMs = 5000): Promise<void> {
    return new Promise((resolve, reject) => {
      const waiters = this.frameWaiters.get(source) || new Set<{ resolve: () => void; cancel: () => void }>();
      let timer: NodeJS.Timeout;
      const waiter = {
        resolve: () => {
          clearTimeout(timer);
          waiters.delete(waiter);
          resolve();
        },
        cancel: () => {
          clearTimeout(timer);
          waiters.delete(waiter);
          resolve();
        },
      };
      waiters.add(waiter);
      this.frameWaiters.set(source, waiters);
      timer = setTimeout(() => {
        waiters.delete(waiter);
        reject(new Error(`No ${source} audio frames were received within ${timeoutMs / 1000} seconds.`));
      }, timeoutMs);
    });
  }

  private updateAudioHealth(patch: Partial<MeetingAudioHealth>): void {
    this.audioHealth = { ...this.audioHealth, ...patch };
    this.emitAudioHealth();
  }

  private emitAudioHealth(): void {
    const snapshot = this.getAudioHealth();
    const helper = this.getWindowHelper();
    helper.getLauncherWindow()?.webContents.send('meeting-audio-health', snapshot);
    helper.getOverlayWindow()?.webContents.send('meeting-audio-health', snapshot);
  }

  private startAudioWatchdog(): void {
    if (this.audioWatchdog) clearInterval(this.audioWatchdog);
    this.audioWatchdog = setInterval(() => {
      if (!this.isMeetingActive) return;
      const now = Date.now();
      const microphoneSilenceMs = this.lastAudioFrameAt.microphone
        ? now - this.lastAudioFrameAt.microphone
        : Number.POSITIVE_INFINITY;
      const systemSilenceMs = this.lastAudioFrameAt.system
        ? now - this.lastAudioFrameAt.system
        : Number.POSITIVE_INFINITY;
      const transcriptAt = this.audioHealth.lastTranscriptAt || this.audioStreamStartedAt;
      if (microphoneSilenceMs > 8000) {
        this.updateAudioHealth({
          status: 'degraded',
          microphoneStatus: 'failed',
          message: 'No microphone frames detected. Check the selected device or reconnect it.',
        });
      } else if (
        this.meetingAudioConfig.mode === 'same-device-dual-stream'
        && systemSilenceMs > 8000
      ) {
        this.updateAudioHealth({
          systemAudioStatus: 'starting',
          message: 'Waiting for meeting audio.',
        });
      } else if (
        this.lastSpeechAudioAt
        && now - this.lastSpeechAudioAt < 2_000
        && this.lastSpeechAudioAt - transcriptAt > 15_000
      ) {
        const recoverableProviders = [this.googleSTT, this.googleSTT_User]
          .filter((stt): stt is ISTT => Boolean(stt?.recover));
        if (recoverableProviders.length && now - this.lastSttRecoveryAt > 15_000) {
          this.lastSttRecoveryAt = now;
          for (const stt of recoverableProviders) void stt.recover?.();
        }
        this.updateAudioHealth({
          status: 'degraded',
          sttStatus: recoverableProviders.length ? 'reconnecting' : 'failed',
          message: recoverableProviders.length
            ? 'Speech is arriving but transcription is stalled. Reconnecting; recent cloud audio is buffered.'
            : 'Speech is arriving but local transcription is stalled. End the meeting and run the Local STT benchmark.',
        });
      }
    }, 2000);
  }

  private stopAudioWatchdog(): void {
    if (this.audioWatchdog) {
      clearInterval(this.audioWatchdog);
      this.audioWatchdog = null;
    }
  }

  private rememberInterviewerTranscript(text: string, timestamp: number, final: boolean): void {
    if (!text?.trim()) {
      return;
    }

    this.recentInterviewerTranscripts.push({ text, timestamp, final });
    this.recentInterviewerTranscripts = pruneTranscriptEchoCandidates(
      this.recentInterviewerTranscripts,
      timestamp,
      15_000,
    );
  }

  private shouldSuppressUserEcho(text: string, timestamp: number, activeSystemAudio = false): boolean {
    this.recentInterviewerTranscripts = pruneTranscriptEchoCandidates(
      this.recentInterviewerTranscripts,
      timestamp,
      15_000,
    );

    return isLikelyEchoTranscript(text, this.recentInterviewerTranscripts, timestamp, 15_000, {
      activeSystemAudio,
    });
  }

  private attachSttTranscriptHandlers(stt: ISTT, streamRole: 'interviewer' | 'user' | 'room'): void {
    stt.on('transcript', (segment: {
      text: string;
      isFinal: boolean;
      confidence: number;
      provider?: string;
      start?: number;
      end?: number;
      segmentId?: string;
      capturedAt?: number;
      speakerId?: string | null;
      overlap?: boolean;
    }) => {
      void this.handleSttTranscript(streamRole, segment);
    });

    stt.on('ready', () => {
      this.sttReadyRoles.add(streamRole);
      const expectedReadyCount = this.meetingAudioConfig.mode === 'room-mic' ? 1 : 2;
      this.updateAudioHealth({
        status: this.isMeetingActive && this.audioHealth.microphoneStatus !== 'failed'
          ? 'ready'
          : this.audioHealth.status,
        sttStatus: this.sttReadyRoles.size >= expectedReadyCount ? 'ready' : 'starting',
      });
    });
    stt.on('disconnected', () => {
      this.updateAudioHealth({
        status: 'reconnecting',
        sttStatus: 'reconnecting',
        message: 'Transcription disconnected. Buffered audio will be replayed while reconnecting.',
      });
    });
    stt.on('error', (err: Error) => {
      log.error(`STT (${streamRole}) Error:`, err);
      this.updateAudioHealth({
        status: this.isMeetingActive ? 'degraded' : 'failed',
        sttStatus: 'failed',
        message: err.message,
      });
    });
    stt.on('audio-dropped', () => {
      this.updateAudioHealth({
        status: 'degraded',
        message: 'A transcription interruption exceeded the five-second audio buffer. Some speech may be missing.',
      });
    });
  }

  private async handleSttTranscript(
    streamRole: 'interviewer' | 'user' | 'room',
    segment: {
      text: string;
      isFinal: boolean;
      confidence: number;
      provider?: string;
      start?: number;
      end?: number;
      segmentId?: string;
      capturedAt?: number;
      speakerId?: string | null;
      overlap?: boolean;
    },
  ): Promise<void> {
    if (!this.isMeetingActive || !segment.text?.trim()) return;

    const receivedAt = Date.now();
    const startSeconds = Number.isFinite(segment.start) ? Math.max(0, Number(segment.start)) : null;
    const endSeconds = Number.isFinite(segment.end) ? Math.max(startSeconds || 0, Number(segment.end)) : null;
    const startTimestamp = startSeconds === null
      ? receivedAt
      : this.audioStreamStartedAt + Math.round(startSeconds * 1000);
    const endTimestamp = endSeconds === null
      ? receivedAt
      : this.audioStreamStartedAt + Math.round(endSeconds * 1000);

    let speaker: SpeakerRole = streamRole === 'room' ? 'unknown' : streamRole;
    let speakerConfidence: number | null = streamRole === 'room' ? null : 1;
    let overlap = Boolean(segment.overlap);
    let diarizationProvider: string | null = null;
    let providerSpeakerId = segment.speakerId || null;
    const source = streamRole === 'interviewer' ? 'system' : 'microphone';
    const identity = this.segmentRegistry.resolve({
      segmentId: segment.segmentId,
      source,
      speakerId: providerSpeakerId,
      startTimestamp,
      endTimestamp,
      final: segment.isFinal,
    });
    if (identity.duplicateFinal) return;

    if (streamRole === 'room' && segment.isFinal) {
      const utterancePcm = this.utteranceAudio.get(identity.segmentId)
        || (startSeconds !== null && endSeconds !== null
          ? this.roomAudioRing?.slice(startSeconds, endSeconds)
          : this.roomAudioRing?.getRecent(3));
      if (utterancePcm?.length) {
        if (this.meetingAudioConfig.diarizationMode === 'local') {
          diarizationProvider = 'sherpa-onnx-pyannote';
          try {
            const localSegments = await this.speakerIdentity.diarize(
              utterancePcm,
              this.microphoneCapture?.getSampleRate() || 16000,
            );
            const localSpeakerIds = new Set(localSegments.map((localSegment) => localSegment.speakerId));
            overlap = overlap
              || localSegments.some((localSegment) => localSegment.overlap)
              || localSpeakerIds.size !== 1;
            providerSpeakerId = localSpeakerIds.size === 1
              ? localSegments[0]?.speakerId || null
              : null;
          } catch (error) {
            overlap = true;
            this.updateAudioHealth({
              status: 'degraded',
              diarizationStatus: 'failed',
              message: error instanceof Error ? error.message : String(error),
            });
          }
        } else {
          diarizationProvider = 'deepgram-latest';
        }

        const classification = await this.speakerIdentity.classify(
          utterancePcm,
          this.microphoneCapture?.getSampleRate() || 16000,
          overlap,
        );
        speaker = classification.role;
        speakerConfidence = classification.confidence;
        if (segment.confidence < 0.55 || overlap) {
          speaker = 'unknown';
          speakerConfidence = 0;
        }
        this.utteranceAudio.delete(identity.segmentId);
      }
    }

    const timestamp = endTimestamp || receivedAt;
    const trackedSystemActive = segment.segmentId
      ? this.utteranceSystemAudioActive.get(segment.segmentId)
      : undefined;
    const hadActiveSystemAudio = Boolean(trackedSystemActive) || (
      this.meetingAudioConfig.mode === 'same-device-dual-stream'
      && this.dualStreamEchoGuard.wasSystemAudioActive(
        (startTimestamp || receivedAt) - 1500,
        timestamp,
      )
    );
    if (segment.isFinal && segment.segmentId) {
      this.utteranceSystemAudioActive.delete(segment.segmentId);
    }

    if (streamRole === 'interviewer') {
      this.rememberInterviewerTranscript(segment.text, timestamp, segment.isFinal);
      if (this.recentUserTranscripts.length) {
        this.recentUserTranscripts = this.recentUserTranscripts.filter(
          (candidate) => timestamp - candidate.timestamp <= 15_000,
        );
        const matchedIds = findRetroactiveEchoUserSegments(
          segment.text,
          this.recentUserTranscripts,
          timestamp,
          15_000,
        );
        if (matchedIds.length) {
          const matchedSet = new Set(matchedIds);
          const toRetract = this.recentUserTranscripts.filter((candidate) => matchedSet.has(candidate.segmentId));
          this.recentUserTranscripts = this.recentUserTranscripts.filter(
            (candidate) => !matchedSet.has(candidate.segmentId),
          );
          const helper = this.getWindowHelper();
          for (const retractedItem of toRetract) {
            this.intelligenceManager.removeTranscript(retractedItem.segmentId);
            this.echoSuppressedCount += 1;
            const retractionPayload: TranscriptEvent = {
              ...retractedItem.payload,
              text: '',
              retracted: true,
            };
            helper.getLauncherWindow()?.webContents.send('native-audio-transcript', retractionPayload);
            helper.getOverlayWindow()?.webContents.send('native-audio-transcript', retractionPayload);
          }
          log.info(`[EchoGuard] Retroactively retracted ${toRetract.length} echoed user segment(s).`);
        }
      }
    } else if (streamRole === 'user' && this.shouldSuppressUserEcho(segment.text, timestamp, hadActiveSystemAudio)) {
      this.echoSuppressedCount += 1;
      this.updateAudioHealth({ echoSuppressedCount: this.echoSuppressedCount });
      return;
    }

    const payload: TranscriptEvent = {
      segmentId: identity.segmentId,
      revision: identity.revision,
      speaker,
      text: segment.text.trim(),
      timestamp,
      startTimestamp,
      endTimestamp,
      source,
      sttProvider: segment.provider || this.credentialsManager.getSttProvider(),
      diarizationProvider,
      speakerId: providerSpeakerId,
      speakerConfidence,
      overlap,
      final: segment.isFinal,
      confidence: segment.confidence ?? 0,
    };

    if (streamRole === 'user' && segment.isFinal && this.meetingAudioConfig.mode === 'same-device-dual-stream') {
      this.recentUserTranscripts.push({
        segmentId: payload.segmentId,
        text: payload.text,
        timestamp,
        final: true,
        activeSystemAudio: hadActiveSystemAudio,
        payload,
      });
      if (this.recentUserTranscripts.length > 50) {
        this.recentUserTranscripts = this.recentUserTranscripts.slice(-50);
      }
    }

    this.audioHealth.lastTranscriptAt = receivedAt;
    this.audioHealth.transcriptionDelayMs = Math.max(0, receivedAt - endTimestamp);
    this.updateAudioHealth({
      status: this.audioHealth.status === 'degraded' ? 'degraded' : 'ready',
      sttStatus: 'ready',
      echoSuppressedCount: this.echoSuppressedCount,
      diarizationStatus: streamRole === 'room'
        ? (this.audioHealth.diarizationStatus === 'failed' ? 'failed' : 'ready')
        : 'idle',
      lastSpeakerConfidence: streamRole === 'room' ? speakerConfidence : this.audioHealth.lastSpeakerConfidence,
      uncertainSegments: streamRole === 'room' && segment.isFinal && speaker === 'unknown'
        ? this.audioHealth.uncertainSegments + 1
        : this.audioHealth.uncertainSegments,
    });
    this.intelligenceManager.handleTranscript(payload);

    const helper = this.getWindowHelper();
    helper.getLauncherWindow()?.webContents.send('native-audio-transcript', payload);
    helper.getOverlayWindow()?.webContents.send('native-audio-transcript', payload);
  }

  private async startSttAndWaitReady(stt: ISTT, label: string, timeoutMs = 20_000): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        clearTimeout(timer);
        stt.off('ready', onReady);
        stt.off('error', onError);
      };
      const onReady = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };
      const onError = (error: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error(`${label} transcription failed to become ready: ${error.message}`));
      };
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error(`${label} transcription did not acknowledge readiness within ${timeoutMs / 1_000} seconds.`));
      }, timeoutMs);
      stt.once('ready', onReady);
      stt.once('error', onError);
      try {
        const result = stt.start();
        if (result && typeof (result as Promise<void>).catch === 'function') {
          void (result as Promise<void>).catch(onError);
        }
      } catch (error) {
        onError(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  private syncSttAudioFormat(stt: ISTT | null, sampleRate: number, label: string): void {
    if (!stt) {
      return;
    }

    log.info(`Configuring ${label} STT to ${sampleRate}Hz`);
    stt.setSampleRate?.(sampleRate);
    stt.setAudioChannelCount?.(1);
  }

  private async createConfiguredSttPair(): Promise<{ interviewer: ISTT; user: ISTT }> {
    const interviewer = await STTFactory.createSTT('interviewer');

    try {
      const user = await STTFactory.createSTT('user');
      this.attachSttTranscriptHandlers(interviewer, 'interviewer');
      this.attachSttTranscriptHandlers(user, 'user');
      return { interviewer, user };
    } catch (error) {
      await this.stopAndDetachStt(interviewer);
      throw error;
    }
  }

  private async stopAndDetachStt(stt: ISTT | null): Promise<void> {
    if (!stt) {
      return;
    }

    try {
      await stt.stop();
    } catch (error) {
      log.warn('Failed to stop old STT instance:', error);
    } finally {
      stt.removeAllListeners();
    }
  }

  private async setupSystemAudioPipeline(): Promise<void> {

    if (!this.isNativeAudioAvailable) {
      log.info('Skipping native pipeline setup - Falling back to Web Audio');
      this.fallbackToWebAudio = true;
      // Notify renderer to start Web Audio capture
      this.getMainWindow()?.webContents.send('audio-capture-fallback', { reason: 'Native module missing' });

      if (!this.googleSTT || !this.googleSTT_User) {
        const oldInterviewerStt = this.googleSTT;
        const oldUserStt = this.googleSTT_User;
        const nextStt = await this.createConfiguredSttPair();

        this.googleSTT = nextStt.interviewer;
        this.googleSTT_User = nextStt.user;
        await Promise.all([
          this.stopAndDetachStt(oldInterviewerStt),
          this.stopAndDetachStt(oldUserStt)
        ]);
      }

      this.syncSttAudioFormat(this.googleSTT, 16000, 'Interviewer');
      this.syncSttAudioFormat(this.googleSTT_User, 16000, 'User');
      return;
    }

    try {
      // 1. Initialize Captures if missing
      // If they already exist (e.g. from reconfigureAudio), they are already wired to write to this.googleSTT/User
      if (!this.systemAudioCapture) {
        this.systemAudioCapture = new SystemAudioCapture();
        // Wire Capture -> STT
        this.systemAudioCapture.on('data', (chunk: Buffer) => {
          this.googleSTT?.write(chunk);
        });
        this.systemAudioCapture.on('error', (err: Error) => {
          log.error('SystemAudioCapture Error:', err);
          // Mid-session production hardening: If native capture dies, trigger Web Audio fallback
          if (this.isMeetingActive && !this.fallbackToWebAudio) {
            log.warn('Native System Capture failed mid-meeting. Attempting Web Audio fallback...');
            this.fallbackToWebAudio = true;
            this.getMainWindow()?.webContents.send('audio-capture-fallback', { reason: 'Native capture error: ' + err.message });
          }
        });
      }

      if (!this.microphoneCapture) {
        this.microphoneCapture = new MicrophoneCapture();
        // Wire Capture -> STT
        this.microphoneCapture.on('data', (chunk: Buffer) => {
          this.googleSTT_User?.write(chunk);
        });
        this.microphoneCapture.on('error', (err: Error) => {
          log.error('MicrophoneCapture Error:', err);
        });
      }

      // 2. Initialize STT Services if missing
      if (!this.googleSTT) {
        this.googleSTT = await STTFactory.createSTT('interviewer');
        this.attachSttTranscriptHandlers(this.googleSTT, 'interviewer');
      }

      if (!this.googleSTT_User) {
        this.googleSTT_User = await STTFactory.createSTT('user');
        this.attachSttTranscriptHandlers(this.googleSTT_User, 'user');
      }

      // --- CRITICAL FIX: SYNC SAMPLE RATES ---
      // Always sync rates, even if just initialized, to ensure consistency

      // 1. Sync System Audio Rate
      const sysRate = this.systemAudioCapture?.getSampleRate() || 16000;
      this.syncSttAudioFormat(this.googleSTT, sysRate, 'Interviewer');

      // 2. Sync Mic Rate
      const micRate = this.microphoneCapture?.getSampleRate() || 16000;
      this.syncSttAudioFormat(this.googleSTT_User, micRate, 'User');

      log.info('Full Audio Pipeline (System + Mic) Initialized (Ready)');

    } catch (err) {
      log.error('Failed to setup System Audio Pipeline:', err);
    }
  }
  private async reconfigureAudio(inputDeviceId?: string, outputDeviceId?: string): Promise<void> {
    log.info(`Reconfiguring Audio: Input=${inputDeviceId}, Output=${outputDeviceId}`);

    // 1. System Audio (Output Capture)
    if (this.systemAudioCapture) {
      this.systemAudioCapture.stop();
      this.systemAudioCapture = null;
    }

    try {
      log.info('Initializing SystemAudioCapture...');
      this.systemAudioCapture = new SystemAudioCapture(outputDeviceId || undefined);
      const rate = this.systemAudioCapture.getSampleRate();
      log.info(`SystemAudioCapture rate: ${rate}Hz`);
      this.googleSTT?.setSampleRate(rate);

      this.systemAudioCapture.on('data', (chunk: Buffer) => {
        this.googleSTT?.write(chunk);
      });
      this.systemAudioCapture.on('error', (err: Error) => {
        log.error('SystemAudioCapture Error:', err);
        // Auto-retry with default device if a specific device was requested
        if (outputDeviceId && outputDeviceId !== 'default') {
          log.info('Retrying SystemAudioCapture with default device...');
          try {
            this.systemAudioCapture?.stop();
            this.systemAudioCapture = new SystemAudioCapture();
            this.systemAudioCapture.on('data', (chunk: Buffer) => {
              this.googleSTT?.write(chunk);
            });
            this.systemAudioCapture.on('error', (err2: Error) => {
              log.error('SystemAudioCapture (Default) Error:', err2);
            });
            this.systemAudioCapture.start();
            log.info('SystemAudioCapture restarted with default device');
          } catch (retryErr) {
            log.error('SystemAudioCapture default device retry also failed:', retryErr);
          }
        }
      });
      log.info('SystemAudioCapture initialized.');
    } catch (err) {
      log.warn('Failed to initialize SystemAudioCapture with preferred ID. Falling back to default.', err);
      try {
        this.systemAudioCapture = new SystemAudioCapture(); // Default
        const rate = this.systemAudioCapture.getSampleRate();
        log.info(`SystemAudioCapture (Default) rate: ${rate}Hz`);
        this.googleSTT?.setSampleRate(rate);

        this.systemAudioCapture.on('data', (chunk: Buffer) => {
          this.googleSTT?.write(chunk);
        });
        this.systemAudioCapture.on('error', (err: Error) => {
          log.error('SystemAudioCapture (Default) Error:', err);
        });
      } catch (err2) {
        log.error('Failed to initialize SystemAudioCapture (Default):', err2);
      }
    }

    // 2. Microphone (Input Capture)
    if (this.microphoneCapture) {
      this.microphoneCapture.stop();
      this.microphoneCapture = null;
    }

    try {
      log.info('Initializing MicrophoneCapture...');
      this.microphoneCapture = new MicrophoneCapture(inputDeviceId || undefined);
      const rate = this.microphoneCapture.getSampleRate();
      log.info(`MicrophoneCapture rate: ${rate}Hz`);
      this.googleSTT_User?.setSampleRate(rate);

      this.microphoneCapture.on('data', (chunk: Buffer) => {
        this.googleSTT_User?.write(chunk);
      });
      this.microphoneCapture.on('error', (err: Error) => {
        log.error('MicrophoneCapture Error:', err);
        // Mid-session production hardening: If native capture dies, trigger Web Audio fallback
        if (this.isMeetingActive && !this.fallbackToWebAudio) {
          log.warn('Native Mic Capture failed mid-meeting. Attempting Web Audio fallback...');
          this.fallbackToWebAudio = true;
          this.getMainWindow()?.webContents.send('audio-capture-fallback', { reason: 'Native mic error: ' + err.message });
        }
      });
      log.info('MicrophoneCapture initialized.');
    } catch (err) {
      log.warn('Failed to initialize MicrophoneCapture with preferred ID. Falling back to default.', err);
      try {
        this.microphoneCapture = new MicrophoneCapture(); // Default
        const rate = this.microphoneCapture.getSampleRate();
        log.info(`MicrophoneCapture (Default) rate: ${rate}Hz`);
        this.googleSTT_User?.setSampleRate(rate);

        this.microphoneCapture.on('data', (chunk: Buffer) => {
          this.googleSTT_User?.write(chunk);
        });
        this.microphoneCapture.on('error', (err: Error) => {
          log.error('MicrophoneCapture (Default) Error:', err);
        });
      } catch (err2) {
        log.error('Failed to initialize MicrophoneCapture (Default):', err2);
      }
    }
  }

  /**
   * Reconfigure STT provider mid-session (called from IPC when user changes provider)
   * Creates and starts the replacement before detaching the active recognizers.
   */
  public async reconfigureSttProvider(): Promise<void> {
    if (this.isMeetingActive && this.meetingAudioConfig.mode === 'room-mic') {
      throw new Error('End the active room-microphone meeting before changing the STT provider.');
    }
    const operation = this.sttReconfigureChain.then(() => this.reconfigureSttProviderNow());
    this.sttReconfigureChain = operation.catch(() => { });
    return operation;
  }

  private async reconfigureSttProviderNow(): Promise<void> {
    log.info('Reconfiguring STT Provider...');

    const nextStt = await this.createConfiguredSttPair();
    const interviewerRate = this.systemAudioCapture?.getSampleRate() || 16000;
    const userRate = this.microphoneCapture?.getSampleRate() || 16000;
    this.syncSttAudioFormat(nextStt.interviewer, interviewerRate, 'Interviewer');
    this.syncSttAudioFormat(nextStt.user, userRate, 'User');

    try {
      if (this.isMeetingActive) {
        await Promise.all([
          Promise.resolve(nextStt.interviewer.start()),
          Promise.resolve(nextStt.user.start())
        ]);
      }
    } catch (error) {
      await Promise.all([
        this.stopAndDetachStt(nextStt.interviewer),
        this.stopAndDetachStt(nextStt.user)
      ]);
      throw error;
    }

    const oldInterviewerStt = this.googleSTT;
    const oldUserStt = this.googleSTT_User;
    this.googleSTT = nextStt.interviewer;
    this.googleSTT_User = nextStt.user;

    await Promise.all([
      this.stopAndDetachStt(oldInterviewerStt),
      this.stopAndDetachStt(oldUserStt)
    ]);

    if (!this.isNativeAudioAvailable) {
      this.fallbackToWebAudio = true;
      this.getMainWindow()?.webContents.send('audio-capture-fallback', { reason: 'Native module missing' });
    }

    log.info('STT Provider reconfigured');
  }


  public startAudioTest(deviceId?: string): void {
    log.info(`Starting Audio Test on device: ${deviceId || 'default'}`);
    this.stopAudioTest(); // Stop any existing test

    try {
      this.audioTestCapture = new MicrophoneCapture(deviceId || undefined);
      this.audioTestCapture.start();

      // Send to settings window if open, else main window
      const win = this.settingsWindowHelper.getSettingsWindow() || this.getMainWindow();

      this.audioTestCapture.on('data', (chunk: Buffer) => {
        // Calculate basic RMS for level meter
        if (!win || win.isDestroyed()) return;

        let sum = 0;
        const step = 10;
        const len = chunk.length;

        for (let i = 0; i < len; i += 2 * step) {
          const val = chunk.readInt16LE(i);
          sum += val * val;
        }

        const count = len / (2 * step);
        if (count > 0) {
          const rms = Math.sqrt(sum / count);
          // Normalize 0-1 (heuristic scaling, max comfortable mic input is around 10000-20000)
          const level = Math.min(rms / 10000, 1.0);
          win.webContents.send('audio-level', level);
        }
      });

      this.audioTestCapture.on('error', (err: Error) => {
        log.error('AudioTest Error:', err);
      });

    } catch (err) {
      log.error('Failed to start audio test:', err);
    }
  }

  public stopAudioTest(): void {
    if (this.audioTestCapture) {
      log.info('Stopping Audio Test');
      this.audioTestCapture.stop();
      this.audioTestCapture = null;
    }
  }

  public async captureVoiceEnrollmentSample(deviceId?: string, durationMs = 8_000): Promise<{
    sampleCount: number;
    durationMs: number;
    quality: {
      durationMs: number;
      speechDurationMs: number;
      rms: number;
      clippingRatio: number;
      snrDb: number;
      silencePercentage: number;
    };
  }> {
    if (this.isMeetingActive) {
      throw new Error('End the active meeting before recording voice enrollment samples.');
    }
    const boundedDuration = Math.max(6_000, Math.min(12_000, Math.round(durationMs)));
    const capture = this.createMicrophoneCapture(deviceId);
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    const frameReady = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('No microphone audio was received for voice enrollment.')), 4_000);
      capture.once('data', () => {
        clearTimeout(timer);
        resolve();
      });
      capture.once('error', (error: Error) => {
        clearTimeout(timer);
        reject(error);
      });
    });
    capture.on('data', (chunk: Buffer) => {
      chunks.push(Buffer.from(chunk));
      totalBytes += chunk.length;
    });

    try {
      capture.start();
      await frameReady;
      await new Promise<void>((resolve) => setTimeout(resolve, boundedDuration));
    } finally {
      capture.stop();
      capture.removeAllListeners();
    }

    const sample = Buffer.concat(chunks, totalBytes);
    if (!sample.length) throw new Error('The voice enrollment sample was empty.');
    const sampleNumber = Math.min(3, this.voiceEnrollmentSamples.length + 1);
    const quality = await this.speakerIdentity.validateEnrollmentSample(sample, sampleNumber, 16000);
    await this.speakerIdentity.validateEnrollmentConsistency(
      this.voiceEnrollmentSamples,
      sample,
      sampleNumber,
      16000,
    );
    this.voiceEnrollmentSamples.push(sample);
    if (this.voiceEnrollmentSamples.length > 3) {
      this.voiceEnrollmentSamples = this.voiceEnrollmentSamples.slice(-3);
    }
    return {
      sampleCount: this.voiceEnrollmentSamples.length,
      durationMs: Math.round(sample.length / (16000 * 2) * 1000),
      quality,
    };
  }

  public async completeVoiceEnrollment(name?: string) {
    const profile = await this.speakerIdentity.enroll(
      name || 'My voice',
      this.voiceEnrollmentSamples,
      16000,
    );
    this.voiceEnrollmentSamples = [];
    return profile;
  }

  public resetVoiceEnrollmentSamples(): void {
    this.voiceEnrollmentSamples = [];
  }

  private resolveMeetingAudioConfiguration(metadata?: MeetingStartMetadata): MeetingAudioConfiguration {
    const requested = metadata?.audio || {};
    const savedSettings = this.settingsStore.get();
    const mode: MeetingAudioMode = requested.mode || savedSettings.meetingAudioMode;
    const diarizationMode: DiarizationMode = requested.diarizationMode || savedSettings.diarizationMode;
    if (mode !== 'same-device-dual-stream' && mode !== 'room-mic') {
      throw new Error(`Unsupported meeting audio mode: ${mode}`);
    }
    if (diarizationMode !== 'cloud' && diarizationMode !== 'local') {
      throw new Error(`Unsupported diarization mode: ${diarizationMode}`);
    }
    const config: MeetingAudioConfiguration = {
      mode,
      diarizationMode,
      inputDeviceId: requested.inputDeviceId || undefined,
      outputDeviceId: requested.outputDeviceId || undefined,
      enrolledProfileId: requested.enrolledProfileId || undefined,
    };
    this.settingsStore.update({ meetingAudioMode: mode, diarizationMode });
    return config;
  }

  public prewarmMeetingPipeline(): void {
    try {
      if (this.credentialsManager.getSttProvider() === 'local-native' && LocalSttModelManager.getInstance().isReady()) {
        void LocalNativeSTT.prewarm();
      }
      this.processingHelper.getLLMHelper().prewarmSelectedModel();
    } catch (error) {
      log.warn('Background pipeline prewarm skipped:', error);
    }
  }

  private needsBluetoothSettleDelay(inputDeviceId?: string): boolean {
    const pattern = /airpods|bluetooth|hands-free|headset/i;
    if (inputDeviceId && inputDeviceId !== 'default') {
      return pattern.test(inputDeviceId);
    }
    try {
      return AudioDevices.getInputDevices().some((device) => pattern.test(device.name));
    } catch {
      return false;
    }
  }

  private async prepareRoomMicrophonePipeline(config: MeetingAudioConfiguration): Promise<void> {
    this.updateAudioHealth({ status: 'starting', message: 'Loading speech engine...' });
    const profile = this.speakerIdentity.getProfile();
    if (!profile) {
      throw new Error('Room microphone mode requires a completed voice enrollment profile.');
    }
    if (config.enrolledProfileId && profile.id !== config.enrolledProfileId) {
      throw new Error('The selected voice enrollment profile is unavailable.');
    }
    await this.speakerIdentity.initialize(config.diarizationMode === 'local');

    let stt: ISTT;
    if (config.diarizationMode === 'cloud') {
      const apiKey = this.credentialsManager.getDeepgramApiKey();
      if (!apiKey) {
        throw new Error('Cloud room-microphone mode requires a Deepgram API key.');
      }
      stt = new DeepgramStreamingSTT(apiKey);
    } else {
      const localStt = new LocalNativeSTT();
      const health = await localStt.checkHealth();
      if (!health.success) {
        throw new Error(`Local room-microphone mode is not ready: ${health.error}`);
      }
      stt = localStt;
    }

    this.attachSttTranscriptHandlers(stt, 'room');
    this.googleSTT = stt;
    this.googleSTT_User = null;
    const sampleRate = 16000;
    this.syncSttAudioFormat(stt, sampleRate, 'Room microphone');
    this.roomAudioRing = new AudioRingBuffer(sampleRate, 1, 120);
    this.utteranceSegmenters.set('microphone', new PcmUtteranceSegmenter({ sampleRate }));
    this.audioStreamStartedAt = Date.now();

    this.updateAudioHealth({ status: 'starting', message: 'Loading speech engine...' });
    await this.startSttAndWaitReady(stt, 'Room microphone');

    let frameReady: Promise<void>;
    if (MicrophoneCapture.isAvailable()) {
      this.microphoneCapture = this.createMicrophoneCapture(config.inputDeviceId);
      this.microphoneCapture.on('data', (chunk: Buffer) => {
        this.routeMeetingPcm('microphone', chunk);
      });
      this.microphoneCapture.on('error', (error: Error) => {
        this.updateAudioHealth({
          status: 'degraded',
          microphoneStatus: 'failed',
          message: `Microphone disconnected: ${error.message}`,
        });
        this.microphoneCapture?.stop();
        this.fallbackToWebAudio = true;
        this.broadcastAudioFallback('microphone', `Native microphone failed: ${error.message}`);
      });
      this.updateAudioHealth({ status: 'starting', message: 'Starting microphone & waiting for signal...' });
      frameReady = this.waitForAudioFrame('microphone');
      this.microphoneCapture.start();
    } else {
      this.fallbackToWebAudio = true;
      this.updateAudioHealth({
        status: 'starting',
        microphoneStatus: 'starting',
        message: 'Starting browser microphone fallback.',
      });
      frameReady = this.waitForAudioFrame('microphone');
      this.broadcastAudioFallback('microphone', 'Native microphone capture is unavailable.');
    }

    await frameReady;
  }

  private async prepareDualStreamPipeline(config: MeetingAudioConfiguration): Promise<void> {
    this.updateAudioHealth({ status: 'starting', message: 'Loading speech engine...' });
    const nextStt = await this.createConfiguredSttPair();
    this.googleSTT = nextStt.interviewer;
    this.googleSTT_User = nextStt.user;
    this.audioStreamStartedAt = Date.now();
    this.utteranceSegmenters.set('system', new PcmUtteranceSegmenter({ sampleRate: 16_000 }));
    this.utteranceSegmenters.set('microphone', new PcmUtteranceSegmenter({ sampleRate: 16_000 }));

    let microphoneFramesReady: Promise<void>;
    if (this.isNativeAudioAvailable) {
      this.systemAudioCapture = this.createSystemAudioCapture(config.outputDeviceId);
      this.microphoneCapture = this.createMicrophoneCapture(config.inputDeviceId);

      this.syncSttAudioFormat(this.googleSTT, this.systemAudioCapture.getSampleRate(), 'Interviewer');
      this.syncSttAudioFormat(this.googleSTT_User, this.microphoneCapture.getSampleRate(), 'User');
      this.systemAudioCapture.on('data', (chunk: Buffer) => {
        this.routeMeetingPcm('system', chunk);
      });
      this.microphoneCapture.on('data', (chunk: Buffer) => {
        this.routeMeetingPcm('microphone', chunk);
      });
      this.systemAudioCapture.on('error', (error: Error) => {
        this.updateAudioHealth({
          status: 'degraded',
          systemAudioStatus: 'failed',
          message: `System audio disconnected: ${error.message}`,
        });
        this.systemAudioCapture?.stop();
        this.fallbackToWebAudio = true;
        this.broadcastAudioFallback('system', `Native system audio failed: ${error.message}`);
      });
      this.microphoneCapture.on('error', (error: Error) => {
        this.updateAudioHealth({
          status: 'degraded',
          microphoneStatus: 'failed',
          message: `Microphone disconnected: ${error.message}`,
        });
        this.microphoneCapture?.stop();
        this.fallbackToWebAudio = true;
        this.broadcastAudioFallback('microphone', `Native microphone failed: ${error.message}`);
      });

      await Promise.all([
        this.startSttAndWaitReady(this.googleSTT, 'Meeting audio'),
        this.startSttAndWaitReady(this.googleSTT_User, 'Microphone'),
      ]);

      this.updateAudioHealth({ status: 'starting', message: 'Starting microphone & system audio...' });
      microphoneFramesReady = this.waitForAudioFrame('microphone');
      // Start microphone before loopback so Bluetooth/AirPods finish any A2DP -> HFP profile transition first.
      this.microphoneCapture.start();
      if (this.needsBluetoothSettleDelay(config.inputDeviceId)) {
        await new Promise<void>((resolve) => setTimeout(resolve, 150));
      }
      this.systemAudioCapture.start();
    } else {
      this.syncSttAudioFormat(this.googleSTT, 16000, 'Interviewer');
      this.syncSttAudioFormat(this.googleSTT_User, 16000, 'User');
      await Promise.all([
        this.startSttAndWaitReady(this.googleSTT, 'Meeting audio'),
        this.startSttAndWaitReady(this.googleSTT_User, 'Microphone'),
      ]);
      this.updateAudioHealth({ status: 'starting', message: 'Starting browser audio fallback...' });
      microphoneFramesReady = this.waitForAudioFrame('microphone');
      this.fallbackToWebAudio = true;
      this.broadcastAudioFallback('both', 'Native audio capture is unavailable.');
    }

    // A loopback stream only emits data while the meeting produces sound.
    // Microphone readiness is mandatory; silent system audio is an idle state.
    this.updateAudioHealth({ status: 'starting', message: 'Waiting for microphone signal...' });
    await microphoneFramesReady;
    if (!this.lastAudioFrameAt.system) {
      this.updateAudioHealth({
        systemAudioStatus: 'starting',
        message: 'Waiting for meeting audio.',
      });
    }
  }

  private createMicrophoneCapture(deviceId?: string): MicrophoneCapture {
    try {
      return new MicrophoneCapture(deviceId && deviceId !== 'default' ? deviceId : undefined);
    } catch (error) {
      if (!deviceId || deviceId === 'default') throw error;
      return new MicrophoneCapture();
    }
  }

  private createSystemAudioCapture(deviceId?: string): SystemAudioCapture {
    try {
      return new SystemAudioCapture(deviceId && deviceId !== 'default' ? deviceId : undefined);
    } catch (error) {
      if (!deviceId || deviceId === 'default') throw error;
      return new SystemAudioCapture();
    }
  }

  private broadcastAudioFallback(source: 'microphone' | 'system' | 'both', reason: string): void {
    const data = {
      source,
      reason,
      mode: this.meetingAudioConfig.mode,
      inputDeviceId: this.meetingAudioConfig.inputDeviceId,
      inputDeviceName: AudioDevices.getInputDevices().find(
        (device) => device.id === this.meetingAudioConfig.inputDeviceId,
      )?.name,
    };
    const sources = new Set(this.audioHealth.fallbackSources);
    if (source === 'both') {
      sources.add('microphone');
      sources.add('system');
    } else {
      sources.add(source);
    }
    this.updateAudioHealth({
      fallbackActive: true,
      fallbackSources: [...sources],
    });
    const helper = this.getWindowHelper();
    const launcher = helper.getLauncherWindow();
    const overlay = helper.getOverlayWindow();
    const target = launcher?.isVisible() ? launcher : overlay;
    target?.webContents.send('audio-capture-fallback', data);
  }

  private async stopMeetingAudio(): Promise<void> {
    this.stopAudioWatchdog();
    for (const [source, segmenter] of this.utteranceSegmenters) {
      const utterance = segmenter.flush();
      const stt = source === 'system' ? this.googleSTT : (
        this.meetingAudioConfig.mode === 'room-mic' ? this.googleSTT : this.googleSTT_User
      );
      if (utterance && stt) this.routeFinalizedUtterance(stt, utterance);
    }
    this.systemAudioCapture?.stop();
    this.microphoneCapture?.stop();
    this.systemAudioCapture?.removeAllListeners();
    this.microphoneCapture?.removeAllListeners();
    this.systemAudioCapture = null;
    this.microphoneCapture = null;
    await Promise.all([
      this.stopAndDetachStt(this.googleSTT),
      this.stopAndDetachStt(this.googleSTT_User),
    ]);
    this.googleSTT = null;
    this.googleSTT_User = null;
    this.roomAudioRing?.reset();
    this.roomAudioRing = null;
    this.utteranceSegmenters.clear();
    this.utteranceAudio.clear();
    this.segmentRegistry.reset();
    this.sttReadyRoles.clear();
    this.fallbackSequences.clear();
    this.lastAudioFrameAt = { system: null, microphone: null };
    this.lastSpeechAudioAt = null;
    this.lastSttRecoveryAt = 0;
    for (const waiters of this.frameWaiters.values()) {
      for (const waiter of waiters) waiter.cancel();
      waiters.clear();
    }
    this.frameWaiters.clear();
    this.dualStreamEchoGuard.reset();
    this.utteranceSystemAudioActive.clear();
    this.recentUserTranscripts = [];
    this.recentInterviewerTranscripts = [];
    this.echoSuppressedCount = 0;
    if (this.fallbackToWebAudio) {
      const helper = this.getWindowHelper();
      helper.getLauncherWindow()?.webContents.send('stop-audio-capture-fallback');
      helper.getOverlayWindow()?.webContents.send('stop-audio-capture-fallback');
    }
    this.fallbackToWebAudio = false;
  }

  public async startMeeting(metadata?: MeetingStartMetadata): Promise<void> {
    if (this.isMeetingActive) {
      log.info('Meeting is already active. Ignoring duplicate start request.');
      return;
    }
    this.meetingAudioConfig = this.resolveMeetingAudioConfiguration(metadata);
    this.audioHealth = {
      status: 'starting',
      mode: this.meetingAudioConfig.mode,
      diarizationMode: this.meetingAudioConfig.diarizationMode,
      microphoneStatus: 'starting',
      systemAudioStatus: this.meetingAudioConfig.mode === 'room-mic' ? 'stopped' : 'starting',
      sttStatus: 'starting',
      diarizationStatus: this.meetingAudioConfig.mode === 'room-mic' ? 'starting' : 'idle',
      microphoneFrames: 0,
      lastAudioAt: null,
      lastTranscriptAt: null,
      transcriptionDelayMs: null,
      fallbackActive: false,
      fallbackSources: [],
      microphoneLevel: 0,
      lastSpeakerConfidence: null,
      uncertainSegments: 0,
      echoSuppressedCount: 0,
      message: 'Checking AI model & loading speech engine...',
    };
    this.emitAudioHealth();

    try {
      await this.stopMeetingAudio();
      const configuredStt = this.credentialsManager.getSttProvider();
      if (
        this.meetingAudioConfig.mode === 'same-device-dual-stream'
        && configuredStt !== 'deepgram'
        && configuredStt !== 'local-native'
      ) {
        throw new Error('Private beta meetings support Deepgram streaming STT or Local Native STT only. Select one in Settings.');
      }
      const capabilityPromise = this.processingHelper.getLLMHelper().testAnswerCapability();
      const pipelinePromise = this.meetingAudioConfig.mode === 'room-mic'
        ? this.prepareRoomMicrophonePipeline(this.meetingAudioConfig)
        : this.prepareDualStreamPipeline(this.meetingAudioConfig);
      const [modelCapability] = await Promise.all([capabilityPromise, pipelinePromise]);
      if (!modelCapability.success) {
        throw new Error(modelCapability.error || 'The answer model failed its capability check.');
      }

      // Meeting state changes only after capture frames, STT, diarization, and the
      // answer model have all passed their preflight checks.
      this.intelligenceManager.reset();
      this.isMeetingActive = true;
      this.recentInterviewerTranscripts = [];
      this.recentUserTranscripts = [];
      this.echoSuppressedCount = 0;
      this.intelligenceManager.setMeetingMetadata({
        ...(metadata || {}),
        audio: this.meetingAudioConfig,
      });
      const mode = this.credentialsManager.getIsMeetingMode() ? 'meeting' : 'interview';
      this.analyticsManager.onMeetingStarted(mode);
      this.processingHelper.getLLMHelper().clearSessionContext();
      this.getWindowHelper().getOverlayWindow()?.webContents.send('session-reset');
      this.getWindowHelper().getLauncherWindow()?.webContents.send('session-reset');
      this.updateAudioHealth({
        status: 'ready',
        microphoneStatus: this.audioHealth.microphoneStatus,
        systemAudioStatus: this.meetingAudioConfig.mode === 'room-mic'
          ? 'stopped'
          : this.audioHealth.systemAudioStatus,
        sttStatus: this.audioHealth.sttStatus,
        diarizationStatus: this.meetingAudioConfig.mode === 'room-mic' ? 'ready' : 'idle',
        message: this.meetingAudioConfig.mode === 'same-device-dual-stream'
          && this.audioHealth.systemAudioStatus !== 'ready'
          ? 'Waiting for meeting audio.'
          : undefined,
      });
      this.startAudioWatchdog();
    } catch (error) {
      await this.stopMeetingAudio();
      this.isMeetingActive = false;
      this.updateAudioHealth({
        status: 'failed',
        microphoneStatus: 'failed',
        sttStatus: 'failed',
        diarizationStatus: this.meetingAudioConfig.mode === 'room-mic' ? 'failed' : 'idle',
        message: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  }

  public async endMeeting(): Promise<void> {
    if (!this.isMeetingActive) {
      log.info('Meeting is already ended or not active. Ignoring duplicate end request.');
      return;
    }
    log.info('Ending Meeting...');
    this.isMeetingActive = false; // Block new data immediately
    this.recentInterviewerTranscripts = [];
    this.recentUserTranscripts = [];

    // Track meeting end
    this.analyticsManager.onMeetingEnded();

    await this.stopMeetingAudio();
    this.updateAudioHealth({
      status: 'stopped',
      microphoneStatus: 'stopped',
      systemAudioStatus: 'stopped',
      sttStatus: 'stopped',
      diarizationStatus: 'stopped',
    });

    // 4. Reset Intelligence Context & Save
    await this.intelligenceManager.stopMeeting();

    // 5. Process meeting for RAG (embeddings)
    await this.processCompletedMeetingForRAG();
  }

  private async processCompletedMeetingForRAG(): Promise<void> {
    if (!this.ragManager) return;

    try {
      // Get the most recent meeting from database
      const meetings = DatabaseManager.getInstance().getRecentMeetings(1);
      if (meetings.length === 0) return;

      const meeting = DatabaseManager.getInstance().getMeetingDetails(meetings[0].id);
      if (!meeting || !meeting.transcript || meeting.transcript.length === 0) return;

      // Convert transcript to RAG format
      const segments = meeting.transcript.map(t => ({
        speaker: t.speaker,
        text: t.text,
        timestamp: t.timestamp
      }));

      // Generate summary from detailedSummary if available
      let summary: string | undefined;
      if (meeting.detailedSummary) {
        summary = [
          ...(meeting.detailedSummary.keyPoints || []),
          ...(meeting.detailedSummary.actionItems || []).map(a => `Action: ${a}`)
        ].join('. ');
      }

      // Process meeting for RAG
      const result = await this.ragManager.processMeeting(meeting.id, segments, summary);
      log.info(`[AppState] RAG processed meeting ${meeting.id}: ${result.chunkCount} chunks`);

    } catch (error) {
      log.error('[AppState] Failed to process meeting for RAG:', error);
    }
  }

  private setupIntelligenceEvents(): void {
    const mainWindow = this.getMainWindow.bind(this)

    // Forward intelligence events to renderer
    this.intelligenceManager.on('assist_update', (insight: string) => {
      // Send to both if both exist, though mostly overlay needs it
      const helper = this.getWindowHelper();
      helper.getLauncherWindow()?.webContents.send('intelligence-assist-update', { insight });
      helper.getOverlayWindow()?.webContents.send('intelligence-assist-update', { insight });
    })

    this.intelligenceManager.on('suggested_answer', (event: AnswerStreamEvent) => {
      const win = mainWindow()
      if (win) {
        win.webContents.send('intelligence-suggested-answer', event)
      }

      if (event.status === 'completed' && event.answer) {
        this.remoteServer.pushAnswer(event.answer, event.inferredQuestion || 'inferred');
      }
    })

    this.intelligenceManager.on('suggested_answer_token', (event: AnswerStreamEvent) => {
      const win = mainWindow()
      if (win) {
        win.webContents.send('intelligence-suggested-answer-token', event)
      }

      if (event.token) {
        this.remoteServer.pushToken(event.token, 'what_to_answer');
      }
    })

    this.intelligenceManager.on('refined_answer_token', (token: string, intent: string) => {
      const win = mainWindow()
      if (win) {
        win.webContents.send('intelligence-refined-answer-token', { token, intent })
      }

      // Push to mobile
      this.remoteServer.pushToken(token, intent);
    })

    this.intelligenceManager.on('refined_answer', (answer: string, intent: string) => {
      const win = mainWindow()
      if (win) {
        win.webContents.send('intelligence-refined-answer', { answer, intent })
      }

      // Push to mobile
      this.remoteServer.pushAnswer(answer, intent);
    })

    this.intelligenceManager.on('recap', (summary: string) => {
      const win = mainWindow()
      if (win) {
        win.webContents.send('intelligence-recap', { summary })
      }
    })

    this.intelligenceManager.on('recap_token', (token: string) => {
      const win = mainWindow()
      if (win) {
        win.webContents.send('intelligence-recap-token', { token })
      }

      // Push to mobile
      this.remoteServer.pushToken(token, 'recap');
    })

    this.intelligenceManager.on('follow_up_questions_update', (questions: string) => {
      const win = mainWindow()
      if (win) {
        win.webContents.send('intelligence-follow-up-questions-update', { questions })
      }
    })

    this.intelligenceManager.on('follow_up_questions_token', (token: string) => {
      const win = mainWindow()
      if (win) {
        win.webContents.send('intelligence-follow-up-questions-token', { token })
      }

      // Push to mobile
      this.remoteServer.pushToken(token, 'follow_up_questions');
    })

    this.intelligenceManager.on('manual_answer_started', () => {
      const win = mainWindow()
      if (win) {
        win.webContents.send('intelligence-manual-started')
      }
    })

    this.intelligenceManager.on('manual_answer_result', (answer: string, question: string) => {
      const win = mainWindow()
      if (win) {
        win.webContents.send('intelligence-manual-result', { answer, question })
      }

      // Push to mobile
      this.remoteServer.pushAnswer(answer, question);
    })

    this.intelligenceManager.on('mode_changed', (mode: string) => {
      const win = mainWindow()
      if (win) {
        win.webContents.send('intelligence-mode-changed', { mode })
      }
    })

    this.intelligenceManager.on('error', (error: Error, mode: string) => {
      log.error(`[IntelligenceManager] Error in ${mode}:`, error)
      const win = mainWindow()
      if (win) {
        win.webContents.send('intelligence-error', { error: error.message, mode })
      }
    })

    this.intelligenceManager.on('meeting_processed', (meetingId: string) => {
      if (!this.ragManager) return;
      this.ragManager.reprocessMeeting(meetingId)
        .then(() => log.info(`[AppState] RAG refreshed processed meeting ${meetingId}`))
        .catch(error => log.error(`[AppState] Failed to refresh RAG for processed meeting ${meetingId}:`, error));
    })

    this.intelligenceManager.on('model-status', (info) => {
      const win = mainWindow()
      if (win) {
        win.webContents.send('model-status', info)
      }
    })

    this.intelligenceManager.on('active-model', (info) => {
      const win = mainWindow()
      if (win) {
        win.webContents.send('active-model', info)
      }
    })
  }





  public updateGoogleCredentials(keyPath: string): void {
    log.info(`[AppState] Updating Google Credentials to: ${keyPath}`);
    // Set global environment variable so new instances pick it up
    process.env.GOOGLE_APPLICATION_CREDENTIALS = keyPath;

    if (this.googleSTT) {
      this.googleSTT.setCredentials(keyPath);
    }

    if (this.googleSTT_User) {
      this.googleSTT_User.setCredentials(keyPath);
    }
  }

  public setRecognitionLanguage(key: string): void {
    log.info(`[AppState] Setting recognition language to: ${key}`);
    this.googleSTT?.setRecognitionLanguage(key);
    this.googleSTT_User?.setRecognitionLanguage(key);
  }

  public static getInstance(): AppState {
    if (!AppState.instance) {
      AppState.instance = new AppState()
    }
    return AppState.instance
  }

  // Getters and Setters
  public getMainWindow(): BrowserWindow | null {
    return this.windowHelper.getMainWindow()
  }

  public getWindowHelper(): WindowHelper {
    return this.windowHelper
  }

  public getIntelligenceManager(): IntelligenceManager {
    return this.intelligenceManager
  }

  public getThemeManager(): ThemeManager {
    return this.themeManager
  }

  public getRAGManager(): RAGManager | null {
    return this.ragManager;
  }

  public getView(): "queue" | "solutions" {
    return this.view
  }

  public setView(view: "queue" | "solutions"): void {
    this.view = view
    this.screenshotHelper.setView(view)
  }

  public isVisible(): boolean {
    return this.windowHelper.isVisible()
  }

  public getScreenshotHelper(): ScreenshotHelper {
    return this.screenshotHelper
  }

  public getIsMeetingActive(): boolean {
    return this.isMeetingActive;
  }

  public getProblemInfo(): AppState['problemInfo'] {
    return this.problemInfo
  }

  public setProblemInfo(problemInfo: AppState['problemInfo']): void {
    this.problemInfo = problemInfo
  }

  public getGoogleSTT() {
    return this.googleSTT;
  }

  public getGoogleSTTUser() {
    return this.googleSTT_User;
  }

  public getScreenshotQueue(): string[] {
    return this.screenshotHelper.getScreenshotQueue()
  }

  public getExtraScreenshotQueue(): string[] {
    return this.screenshotHelper.getExtraScreenshotQueue()
  }

  // Window management methods
  public setupOllamaIpcHandlers(): void {
    ipcMain.handle('get-ollama-models', async () => {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 2000); // 2s timeout for detection

        const response = await fetch('http://localhost:11434/api/tags', {
          signal: controller.signal
        });
        clearTimeout(timeoutId);

        if (response.ok) {
          const data = await response.json();
          // data.models is an array of objects: { name: "llama3:latest", ... }
          return data.models.map((m: { name: string }) => m.name);
        }
        return [];
      } catch {
        // console.warn("Ollama detection failed");
        return [];
      }
    });
  }

  public createWindow(): void {
    this.windowHelper.createWindow()
  }

  public hideMainWindow(): void {
    this.windowHelper.hideMainWindow()
  }

  public showMainWindow(): void {
    this.windowHelper.showMainWindow()
  }

  public toggleMainWindow(): void {
    log.info(
      "Screenshots: ",
      this.screenshotHelper.getScreenshotQueue().length,
      "Extra screenshots: ",
      this.screenshotHelper.getExtraScreenshotQueue().length
    )
    this.windowHelper.toggleMainWindow()
  }

  public setWindowDimensions(width: number, height: number): void {
    this.windowHelper.setWindowDimensions(width, height)
  }

  public clearQueues(): void {
    this.screenshotHelper.clearQueues()

    // Clear problem info
    this.problemInfo = null

    // Reset view to initial state
    this.setView("queue")
  }

  // Screenshot management methods
  public async takeScreenshot(): Promise<string> {
    if (!this.getMainWindow()) throw new Error("No main window available")

    // Notify renderer to show a brief shutter flash effect for visual feedback
    this.windowHelper.getMainWindow()?.webContents.send("screenshot-taking")

    // Exclude Ghost Writer windows from the capture without hiding them
    this.windowHelper.setContentProtection(true)

    try {
      // Capture the screen smoothly (no hide/show callbacks)
      const screenshotPath = await this.screenshotHelper.takeScreenshot()

      if (this.isMeetingActive) {
        this.intelligenceManager.addMeetingScreenshot(screenshotPath);
      }

      return screenshotPath
    } finally {
      // Restore capture visibility — respect ghost mode state
      this.windowHelper.setContentProtection(this.isUndetectable)
    }
  }

  public async takeSelectiveScreenshot(): Promise<string> {
    if (!this.getMainWindow()) throw new Error("No main window available")

    // Notify renderer to show a brief shutter flash effect for visual feedback
    this.windowHelper.getMainWindow()?.webContents.send("screenshot-taking")

    // Exclude Ghost Writer windows from the capture without hiding them
    this.windowHelper.setContentProtection(true)

    try {
      const screenshotPath = await this.screenshotHelper.takeSelectiveScreenshot(
        () => this.hideMainWindow(),
        () => {
          const wasOverlayVisible = this.windowHelper.getOverlayWindow()?.isVisible() ?? false
          if (wasOverlayVisible) {
            this.windowHelper.switchToOverlay()
          } else {
            this.showMainWindow()
          }
        }
      )

      if (this.isMeetingActive) {
        this.intelligenceManager.addMeetingScreenshot(screenshotPath);
      }

      return screenshotPath
    } finally {
      // Restore capture visibility — respect ghost mode state
      this.windowHelper.setContentProtection(this.isUndetectable)
    }
  }

  public async getImagePreview(filepath: string): Promise<string> {
    return this.screenshotHelper.getImagePreview(filepath)
  }

  public async deleteScreenshot(
    path: string
  ): Promise<{ success: boolean; error?: string }> {
    return this.screenshotHelper.deleteScreenshot(path)
  }

  // New methods to move the window
  public moveWindowLeft(): void {
    this.windowHelper.moveWindowLeft()
  }

  public moveWindowRight(): void {
    this.windowHelper.moveWindowRight()
  }
  public moveWindowDown(): void {
    this.windowHelper.moveWindowDown()
  }
  public moveWindowUp(): void {
    this.windowHelper.moveWindowUp()
  }

  public centerAndShowWindow(): void {
    this.windowHelper.centerAndShowWindow()
  }

  public createTray(): void {
    this.showTray();
  }

  public showTray(): void {
    if (this.tray) return;

    const resourcesPath = app.isPackaged ? process.resourcesPath : path.join(__dirname, '..');
    const defaultIconPath = app.isPackaged
      ? path.join(resourcesPath, 'assets/icons/win/icon.ico')
      : path.join(__dirname, '../assets/icons/win/icon.ico');

    let iconToUse = defaultIconPath;

    // macOS tray icons prefer template images; Windows should use the .ico directly.
    if (process.platform === 'darwin') {
      const templatePath = path.join(resourcesPath, 'assets', 'iconTemplate.png');

      try {
        if (require('fs').existsSync(templatePath)) {
          iconToUse = templatePath;
          log.info('[Tray] Using template icon:', templatePath);
        } else {
          const devTemplatePath = path.join(__dirname, '../src/components/iconTemplate.png');
          if (require('fs').existsSync(devTemplatePath)) {
            iconToUse = devTemplatePath;
            log.info('[Tray] Using dev template icon:', devTemplatePath);
          }
        }
      } catch (e) {
        log.error('[Tray] Error checking for icon:', e);
      }
    }

    const trayIcon = nativeImage.createFromPath(iconToUse).resize({ width: 16, height: 16 });
    // IMPORTANT: specific template settings for macOS if needed, but 'Template' in name usually suffices
    trayIcon.setTemplateImage(iconToUse.endsWith('Template.png'));

    this.tray = new Tray(trayIcon)

    const contextMenu = Menu.buildFromTemplate([
      {
        label: 'Show Ghost Writer',
        click: () => {
          this.centerAndShowWindow()
        }
      },
      {
        label: 'Toggle Window',
        click: () => {
          this.toggleMainWindow()
        }
      },
      {
        type: 'separator'
      },
      {
        label: 'Take Screenshot (Cmd+H)',
        click: async () => {
          try {
            const screenshotPath = await this.takeScreenshot()
            const preview = await this.getImagePreview(screenshotPath)
            const mainWindow = this.getMainWindow()
            if (mainWindow) {
              mainWindow.webContents.send("screenshot-taken", {
                path: screenshotPath,
                preview
              })
            }
          } catch (error) {
            log.error("Error taking screenshot from tray:", error)
          }
        }
      },
      {
        type: 'separator'
      },
      {
        label: 'Quit',
        accelerator: 'Command+Q',
        click: () => {
          app.quit()
        }
      }
    ])

    this.tray.setToolTip('Ghost Writer - Press Cmd+Shift+Space to show')
    this.tray.setContextMenu(contextMenu)

    // Double-click to show window
    this.tray.on('double-click', () => {
      this.centerAndShowWindow()
    })
  }

  public hideTray(): void {
    if (this.tray) {
      this.tray.destroy();
      this.tray = null;
    }
  }

  public setHasDebugged(value: boolean): void {
    this.hasDebugged = value
  }

  public getHasDebugged(): boolean {
    return this.hasDebugged
  }

  public setUndetectable(state: boolean): void {
    this.isUndetectable = state
    this.credentialsManager.setIsUndetectable(state)
    this.windowHelper.setContentProtection(state)
    this.settingsWindowHelper.setContentProtection(state)

    // Broadcast change to all relevant windows
    const mainWindow = this.windowHelper.getMainWindow();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('undetectable-changed', state);
    }

    // Also broadcast to launcher explicitly if it exists and isn't the main window
    const launcher = this.windowHelper.getLauncherWindow();
    if (launcher && !launcher.isDestroyed() && launcher !== mainWindow) {
      launcher.webContents.send('undetectable-changed', state);
    }

    const settingsWin = this.settingsWindowHelper.getSettingsWindow();
    if (settingsWin && !settingsWin.isDestroyed()) {
      settingsWin.webContents.send('undetectable-changed', state);
    }

    // --- STEALTH MODE LOGIC ---
    // If True (Stealth Mode): Hide Dock, Hide Tray (or standard 'stealth' behavior)
    // If False (Visible Mode): Show Dock, Show Tray

    // Windows/macOS stealth mode
    if (state) {
      if (process.platform === 'darwin') {
        app.dock?.hide();
      }
      this.hideTray();
      this._applyDisguise(this.disguiseMode);
    } else {
      if (process.platform === 'darwin') {
        app.dock?.show();
        if (!app.isPackaged) {
          app.dock?.setIcon(path.resolve(__dirname, '../assets/icons/mac/icon.png'));
        }
      }
      this.showTray();
      this._applyDisguise('none');
    }
  }

  public getUndetectable(): boolean {
    return this.isUndetectable
  }

  public setDisguise(mode: 'terminal' | 'settings' | 'activity' | 'none'): void {
    this.disguiseMode = mode;
    this.credentialsManager.setDisguiseMode(mode);

    // Only apply the disguise if we are currently in undetectable mode
    // Otherwise, just save the preference for later
    if (this.isUndetectable) {
      this._applyDisguise(mode);
    }
  }

  private _applyDisguise(mode: 'terminal' | 'settings' | 'activity' | 'none'): void {
    let appName = "Ghost Writer";
    let iconPath = "";
    const defaultIconPath = process.platform === 'win32'
      ? (app.isPackaged
        ? path.join(process.resourcesPath, "assets/icons/win/icon.ico")
        : path.resolve(__dirname, "../../assets/icons/win/icon.ico"))
      : (app.isPackaged
        ? path.join(process.resourcesPath, "assets/icons/mac/icon.png")
        : path.resolve(__dirname, "../../assets/icons/mac/icon.png"));

    switch (mode) {
      case 'terminal':
        appName = "Terminal ";
        iconPath = app.isPackaged
          ? path.join(process.resourcesPath, "assets/fakeicon/terminal.png")
          : path.resolve(__dirname, "../../assets/fakeicon/terminal.png");
        break;
      case 'settings':
        appName = "System Settings ";
        iconPath = app.isPackaged
          ? path.join(process.resourcesPath, "assets/fakeicon/settings.png")
          : path.resolve(__dirname, "../../assets/fakeicon/settings.png");
        break;
      case 'activity':
        appName = "Activity Monitor ";
        iconPath = app.isPackaged
          ? path.join(process.resourcesPath, "assets/fakeicon/activity.png")
          : path.resolve(__dirname, "../../assets/fakeicon/activity.png");
        break;
      case 'none':
        appName = "Ghost Writer";
        iconPath = defaultIconPath;
        break;
    }

    log.info(`[AppState] Applying disguise: ${mode} (${appName})`);

    // 1. Update process title and App Name (affects Task Manager / Taskbar)
    // DANGER: Changing process identity at runtime on macOS causes phantom dock icons!
    if (process.platform === 'win32') {
      process.title = appName;
      app.setName(appName);
      // 3. Update App User Model ID (Windows Taskbar grouping)
      app.setAppUserModelId(`${appName.trim()}-${mode}`);
    }

    // 4. Update Icons
    if (fs.existsSync(iconPath)) {
      const image = nativeImage.createFromPath(iconPath);

      // Windows: Update all window icons
      this.windowHelper.getLauncherWindow()?.setIcon(image);
      this.windowHelper.getOverlayWindow()?.setIcon(image);
      this.settingsWindowHelper.getSettingsWindow()?.setIcon(image);
    } else {
      log.warn(`[AppState] Disguise icon not found: ${iconPath}`);
    }

    // 5. Update Window Titles
    const launcher = this.windowHelper.getLauncherWindow();
    if (launcher && !launcher.isDestroyed()) {
      launcher.setTitle(appName.trim());
      launcher.webContents.send('disguise-changed', mode);
    }

    const overlay = this.windowHelper.getOverlayWindow();
    if (overlay && !overlay.isDestroyed()) {
      overlay.setTitle(appName.trim());
      overlay.webContents.send('disguise-changed', mode);
    }

    const settingsWin = this.settingsWindowHelper.getSettingsWindow();
    if (settingsWin && !settingsWin.isDestroyed()) {
      settingsWin.setTitle(appName.trim());
      settingsWin.webContents.send('disguise-changed', mode);
    }

    // Force periodic updates as seen in reference to ensure it sticks
    const forceUpdate = () => {
      if (process.platform === 'win32') {
        process.title = appName;
        app.setName(appName);
      }
    };

    setTimeout(forceUpdate, 200);
    setTimeout(forceUpdate, 1000);
    setTimeout(forceUpdate, 5000);
  }

  public getDisguise(): string {
    return this.disguiseMode;
  }
}

// Application initialization


let appInitialized = false;

async function initializeApp() {
  if (appInitialized) {
    log.info('App already initialized, skipping');
    return;
  }
  appInitialized = true;

  // CRITICAL: Set app name BEFORE any paths are resolved or services initialized
  app.setName(APP_NAME);
  log.info('App Name set to:', app.getName());

  log.info('initializeApp called at', new Date().toISOString());
  await app.whenReady()
  
  if (process.platform === 'darwin' && !app.isPackaged) {
    // Force the Dock icon in dev mode to show our new icon instead of Electron's
    // macOS dock.setIcon in dev mode prefers PNG over ICNS
    app.dock.setIcon(path.resolve(__dirname, '../assets/icons/mac/icon.png'));
  }

  // 1. Initialize Core Services (Singleton init)
  const { CredentialsManager } = require('./services/CredentialsManager');
  CredentialsManager.getInstance().init();

  const appState = AppState.getInstance()

  // 2. Load stored credentials into helpers early
  await appState.processingHelper.loadStoredCredentials();

  // 3. Initialize IPC handlers 
  initializeIpcHandlers(appState)
  ipcMain.handle('take-pending-meeting-start-request', () => {
    const pending = pendingMeetingStartMetadata;
    pendingMeetingStartMetadata = null;
    return pending;
  });

  // 4. Setup App Environment

  // Anonymous install ping - one-time, non-blocking
  const { sendAnonymousInstallPing } = require('./services/InstallPingManager');
  sendAnonymousInstallPing();

  // Load stored Google Service Account path (for Speech-to-Text)
  const storedServiceAccountPath = CredentialsManager.getInstance().getGoogleServiceAccountPath();
  if (storedServiceAccountPath) {
    log.info("[Init] Loading stored Google Service Account path");
    appState.updateGoogleCredentials(storedServiceAccountPath);
  }

  log.info("App is ready")

  // 5. UI and System Integration
  appState.createWindow()

  if (process.env.GHOST_WRITER_PACKAGED_SMOKE_TEST === '1') {
    setTimeout(() => {
      process.stdout.write('[SmokeTest] Packaged app reached ready state.\n');
      logger.createChild('SmokeTest').info('Packaged app reached ready state.');
      app.exit(0);
    }, 3000);
  } else {
    setTimeout(() => appState.prewarmMeetingPipeline(), 1500);
  }

  // Apply initial stealth state based on stored credentials
  const persistedUndetectable = CredentialsManager.getInstance().getIsUndetectable();
  const persistedDisguise = CredentialsManager.getInstance().getDisguiseMode() as 'terminal' | 'settings' | 'activity' | 'none';

  if (persistedDisguise) {
    appState.setDisguise(persistedDisguise);
  }

  if (persistedUndetectable) {
    log.info('[Init] Restoring Undetectable Mode');
    appState.setUndetectable(true);
  } else {
    appState.showTray();
  }

  // Register global shortcuts
  appState.shortcutsHelper.registerGlobalShortcuts()

  // Pre-create settings window in background 
  appState.settingsWindowHelper.preloadWindow()

  // Initialize CalendarManager
  try {
    const { CalendarManager, isGoogleCalendarConfigured } = require('./services/CalendarManager');
    if (isGoogleCalendarConfigured()) {
      const calMgr = CalendarManager.getInstance();
      calMgr.init();

      calMgr.on('start-meeting-requested', (event: { id: string; title: string }) => {
        log.info('Start meeting requested from calendar notification', event);
        appState.centerAndShowWindow();
        const metadata: MeetingStartMetadata = {
          title: event.title,
          calendarEventId: event.id,
          source: 'calendar'
        };
        pendingMeetingStartMetadata = metadata;
        const launcher = appState.getWindowHelper().getLauncherWindow();
        if (!launcher || launcher.isDestroyed()) return;
        const requestMeetingSetup = () => {
          if (!launcher.isDestroyed()) {
            launcher.webContents.send('meeting-start-requested', metadata);
          }
        };
        if (launcher.webContents.isLoading()) {
          launcher.webContents.once('did-finish-load', requestMeetingSetup);
        } else {
          requestMeetingSetup();
        }
      });

      calMgr.on('open-requested', () => {
        appState.centerAndShowWindow();
      });

      log.info('CalendarManager initialized');
    } else {
      log.info('Calendar integration disabled (no Google OAuth credentials configured)');
    }
  } catch (e) {
    log.error('Failed to initialize CalendarManager:', e);
  }

  // Recover unprocessed meetings (persistence check)
  appState.getIntelligenceManager().recoverUnprocessedMeetings().catch(err => {
    log.error('Failed to recover unprocessed meetings:', err);
  });


  app.on("activate", () => {
    log.info("App activated")
    if (appState.getMainWindow() === null) {
      appState.createWindow()
    }
  })

  // Quit when all windows are closed
  app.on("window-all-closed", () => {
    app.quit()
  })



  app.commandLine.appendSwitch("disable-background-timer-throttling")
}

if (gotSingleInstanceLock) {
  app.on('second-instance', () => {
    try {
      const appState = AppState.getInstance();
      appState.centerAndShowWindow();
    } catch {
      // Ignore until the first instance is fully initialized.
    }
  });

  // Start the application
  initializeApp().catch((err: unknown) => log.error('Failed to initialize application:', err));
}

// Ensure meeting is ended and saved when app is quitting
app.on('will-quit', async () => {
  const appState = AppState.getInstance();
  appState.stopAutoUpdater();
  try {
    const { LicenseManager } = require('./services/LicenseManager') as typeof import('./services/LicenseManager');
    LicenseManager.getInstance().stopPeriodicChecks();
  } catch {
    // Ignore if LicenseManager was never initialized
  }
  if (appState.getIsMeetingActive()) {
    log.info('App quitting during active meeting. Triggering save...');
    // We don't preventDefault here because endMeeting should be fast enough 
    // to snapshot data. However, for full reliability of generated summaries,
    // we might want to ensure processAndSaveMeeting finishes.
    // For now, at least snapshot the transcript.
    await appState.endMeeting();
  }
});
