import { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, shell } from "electron"
import path from "path"
import fs from "fs"
import crypto from "crypto"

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

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  console.log("[Main] Another instance is already running. Signals sent to focus it. Exiting.");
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

const isDev = process.env.NODE_ENV === "development";

import { initializeIpcHandlers } from "./ipcHandlers"
import { WindowHelper } from "./WindowHelper"
import { SettingsWindowHelper } from "./SettingsWindowHelper"
import { ScreenshotHelper } from "./ScreenshotHelper"
import { ShortcutsHelper } from "./shortcuts"
import { ProcessingHelper } from "./ProcessingHelper"

import { IntelligenceManager } from "./IntelligenceManager"
import { SystemAudioCapture } from "./audio/SystemAudioCapture"
import { MicrophoneCapture } from "./audio/MicrophoneCapture"
import { RestSTT } from "./audio/RestSTT"
import { DeepgramStreamingSTT } from "./audio/DeepgramStreamingSTT"
import { ThemeManager } from "./ThemeManager"
import { RAGManager } from "./rag/RAGManager"
import { RemoteServer } from "./services/RemoteServer"
import { DatabaseManager } from "./db/DatabaseManager"
import { CredentialsManager } from "./services/CredentialsManager"
import { ISTT, STTFactory } from "./audio/STTFactory"
import { AudioRingBuffer } from "./audio/AudioRingBuffer"
import { SpeakerIdentityService } from "./audio/SpeakerIdentityService"
import { LocalNativeSTT } from "./audio/LocalNativeSTT"
import {
  isLikelyEchoTranscript,
  pruneTranscriptEchoCandidates,
  TranscriptEchoCandidate
} from "./audio/echoSuppression";

import { ContextDocumentManager } from "./services/ContextDocumentManager"
import { AnalyticsManager } from "./services/AnalyticsManager"
import type {
  AnswerStreamEvent,
  DiarizationMode,
  MeetingAudioConfiguration,
  MeetingAudioHealth,
  MeetingAudioMode,
  SpeakerRole,
  TranscriptEvent,
} from "../shared/meetingTypes"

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
  private analyticsManager: AnalyticsManager // Added Analytics Manager
  public remoteServer: RemoteServer // Added Remote Server
  private tray: Tray | null = null
  private updateAvailable: boolean = false
  private disguiseMode: 'terminal' | 'settings' | 'activity' | 'none' = 'none'

  // View management
  private view: "queue" | "solutions" = "queue"
  private isUndetectable: boolean = false

  private problemInfo: {
    problem_statement: string
    input_format: Record<string, any>
    output_format: Record<string, any>
    constraints: Array<Record<string, any>>
    test_cases: Array<Record<string, any>>
  } | null = null // Allow null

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
    this.themeManager = ThemeManager.getInstance();
    this.contextManager = ContextDocumentManager.getInstance();
    this.remoteServer = RemoteServer.getInstance();
    if (this.credentialsManager.getRemoteDisplayEnabled()) {
      this.remoteServer.start();
    }

    // Native Detection
    this.isNativeAudioAvailable = SystemAudioCapture.isAvailable() && MicrophoneCapture.isAvailable();
    if (!this.isNativeAudioAvailable) {
      console.warn('[AppState] Native Audio Module not available. Web Audio Fallback enabled.');
    }

    // Initialize RAG
    this.initializeRAGManager();

    this.setupIntelligenceEvents()

    // Cleanup any orphaned local STT server processes from a previous crash
    // Setup Ollama IPC

    // --- NEW SYSTEM AUDIO PIPELINE (SOX + NODE GOOGLE STT) ---
    // LAZY INIT: Do not setup pipeline here to prevent launch volume surge.
    // this.setupSystemAudioPipeline()

    // Initialize Auto-Updater (Deferred)
    setImmediate(() => {
      this.setupAutoUpdater();
      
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
      // @ts-ignore - accessing private db for RAGManager
      const sqliteDb = db['db'];

      if (sqliteDb) {
        this.ragManager = new RAGManager({ db: sqliteDb });
        this.ragManager.setLLMHelper(this.processingHelper.getLLMHelper());
        console.log('[AppState] RAGManager initialized');
        setTimeout(() => {
          this.ragManager?.processUnindexedRecentMeetings(100)
            .then(result => {
              if (result.processed > 0) {
                console.log(`[AppState] RAG backfilled ${result.processed} recent meetings (${result.skipped} already indexed)`);
              }
            })
            .catch(error => console.error('[AppState] Failed to backfill recent meetings for RAG:', error));
        }, 5000);
      }
    } catch (error) {
      console.error('[AppState] Failed to initialize RAGManager:', error);
    }
  }

  private setupAutoUpdater(): void {
    if (process.env.GHOST_WRITER_PACKAGED_SMOKE_TEST === '1') {
      return;
    }
    autoUpdater.autoDownload = false
    autoUpdater.autoInstallOnAppQuit = false  // Manual install only via button

    autoUpdater.on("checking-for-update", () => {
      console.log("[AutoUpdater] Checking for update...")
      this.getMainWindow()?.webContents.send("update-checking")
    })

    autoUpdater.on("update-available", (info) => {
      console.log("[AutoUpdater] Update available:", info.version)
      this.updateAvailable = true
      // Notify renderer that an update is available (for optional UI signal)
      this.getMainWindow()?.webContents.send("update-available", info)
    })

    autoUpdater.on("update-not-available", (info) => {
      console.log("[AutoUpdater] Update not available:", info.version)
      this.getMainWindow()?.webContents.send("update-not-available", info)
    })

    autoUpdater.on("error", (err) => {
      console.error("[AutoUpdater] Error:", err)
      this.getMainWindow()?.webContents.send("update-error", err.message)
    })

    autoUpdater.on("download-progress", (progressObj) => {
      let log_message = "Download speed: " + progressObj.bytesPerSecond
      log_message = log_message + " - Downloaded " + progressObj.percent + "%"
      log_message = log_message + " (" + progressObj.transferred + "/" + progressObj.total + ")"
      console.log("[AutoUpdater] " + log_message)
      this.getMainWindow()?.webContents.send("download-progress", progressObj)
    })

    autoUpdater.on("update-downloaded", (info) => {
      console.log("[AutoUpdater] Update downloaded:", info.version)
      // Notify renderer that update is ready to install
      this.getMainWindow()?.webContents.send("update-downloaded", info)
    })

    // Only skip the automatic check in development
    if (process.env.NODE_ENV === "development") {
      console.log("[AutoUpdater] Skipping automatic update check in development mode")
      return
    }

    // Start checking for updates
    autoUpdater.checkForUpdatesAndNotify().catch(err => {
      console.error("[AutoUpdater] Failed to check for updates:", err)
    })
  }


  public async quitAndInstallUpdate(): Promise<void> {
    console.log('[AutoUpdater] quitAndInstall called - applying update...')

    // Windows: use standard quitAndInstall directly
    setImmediate(() => {
      try {
        autoUpdater.quitAndInstall(false, true)
      } catch (err) {
        console.error('[AutoUpdater] quitAndInstall failed:', err)
        app.exit(0)
      }
    })
  }

  public async checkForUpdates(): Promise<void> {
    await autoUpdater.checkForUpdatesAndNotify()
  }

  public downloadUpdate(): void {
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
  };
  private frameWaiters = new Map<'system' | 'microphone', Set<() => void>>();
  private lastAudioFrameAt: Record<'system' | 'microphone', number | null> = {
    system: null,
    microphone: null,
  };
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
  }): void {
    if (!frame || (frame.source !== 'system' && frame.source !== 'microphone')) return;
    const pcm = Buffer.isBuffer(frame.pcm) ? frame.pcm : Buffer.from(frame.pcm);
    if (!pcm.length) return;

    this.recordAudioFrame(frame.source, pcm);
    if (frame.source === 'microphone') {
      if (this.meetingAudioConfig.mode === 'room-mic') {
        this.roomAudioRing?.append(pcm);
        this.googleSTT?.write(pcm);
      } else {
        this.googleSTT_User?.write(pcm);
      }
    } else if (this.meetingAudioConfig.mode === 'same-device-dual-stream') {
      this.googleSTT?.write(pcm);
    }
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
    } else {
      this.audioHealth.systemAudioStatus = 'ready';
    }
    const waiters = this.frameWaiters.get(source);
    if (waiters?.size) {
      for (const resolve of waiters) resolve();
      waiters.clear();
    }
    const captureReady = this.audioHealth.microphoneStatus === 'ready'
      && (
        this.meetingAudioConfig.mode === 'room-mic'
        || this.audioHealth.systemAudioStatus === 'ready'
      );
    if (captureReady && this.audioHealth.sttStatus === 'ready') {
      this.audioHealth.status = 'ready';
      this.audioHealth.message = undefined;
    }
    if (previousSourceStatus !== 'ready' || this.getBufferVolume(pcm) > 0) {
      this.emitAudioHealth();
    }
  }

  private waitForAudioFrame(source: 'system' | 'microphone', timeoutMs = 5000): Promise<void> {
    return new Promise((resolve, reject) => {
      const waiters = this.frameWaiters.get(source) || new Set<() => void>();
      let timer: NodeJS.Timeout;
      const done = () => {
        clearTimeout(timer);
        waiters.delete(done);
        resolve();
      };
      waiters.add(done);
      this.frameWaiters.set(source, waiters);
      timer = setTimeout(() => {
        waiters.delete(done);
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
          status: 'degraded',
          systemAudioStatus: 'failed',
          message: 'No system-audio frames detected. Check the selected output device.',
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
      timestamp
    );
  }

  private shouldSuppressUserEcho(text: string, timestamp: number): boolean {
    this.recentInterviewerTranscripts = pruneTranscriptEchoCandidates(
      this.recentInterviewerTranscripts,
      timestamp
    );

    return isLikelyEchoTranscript(text, this.recentInterviewerTranscripts, timestamp);
  }

  private attachSttTranscriptHandlers(stt: ISTT, streamRole: 'interviewer' | 'user' | 'room'): void {
    stt.on('transcript', (segment: {
      text: string;
      isFinal: boolean;
      confidence: number;
      provider?: string;
      start?: number;
      end?: number;
      speakerId?: string | null;
      overlap?: boolean;
    }) => {
      void this.handleSttTranscript(streamRole, segment);
    });

    stt.on('ready', () => {
      this.updateAudioHealth({
        status: this.isMeetingActive
          && this.audioHealth.microphoneStatus !== 'failed'
          && this.audioHealth.systemAudioStatus !== 'failed'
          ? 'ready'
          : this.audioHealth.status,
        sttStatus: 'ready',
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
      console.error(`[Main] STT (${streamRole}) Error:`, err);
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

    if (streamRole === 'room' && segment.isFinal) {
      const utterancePcm = startSeconds !== null && endSeconds !== null
        ? this.roomAudioRing?.slice(startSeconds, endSeconds)
        : this.roomAudioRing?.getRecent(3);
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
      }
    }

    const timestamp = endTimestamp || receivedAt;
    if (streamRole === 'interviewer') {
      this.rememberInterviewerTranscript(segment.text, timestamp, segment.isFinal);
    } else if (streamRole === 'user' && this.shouldSuppressUserEcho(segment.text, timestamp)) {
      return;
    }

    const payload: TranscriptEvent = {
      segmentId: crypto.randomUUID(),
      speaker,
      text: segment.text.trim(),
      timestamp,
      startTimestamp,
      endTimestamp,
      source: streamRole === 'interviewer' ? 'system' : 'microphone',
      sttProvider: segment.provider || this.credentialsManager.getSttProvider(),
      diarizationProvider,
      speakerId: providerSpeakerId,
      speakerConfidence,
      overlap,
      final: segment.isFinal,
      confidence: segment.confidence ?? 0,
    };

    this.audioHealth.lastTranscriptAt = receivedAt;
    this.audioHealth.transcriptionDelayMs = Math.max(0, receivedAt - endTimestamp);
    this.updateAudioHealth({
      status: this.audioHealth.status === 'degraded' ? 'degraded' : 'ready',
      sttStatus: 'ready',
      diarizationStatus: streamRole === 'room'
        ? (this.audioHealth.diarizationStatus === 'failed' ? 'failed' : 'ready')
        : 'idle',
    });
    this.intelligenceManager.handleTranscript(payload);

    const helper = this.getWindowHelper();
    helper.getLauncherWindow()?.webContents.send('native-audio-transcript', payload);
    helper.getOverlayWindow()?.webContents.send('native-audio-transcript', payload);
  }

  private syncSttAudioFormat(stt: ISTT | null, sampleRate: number, label: string): void {
    if (!stt) {
      return;
    }

    console.log(`[Main] Configuring ${label} STT to ${sampleRate}Hz`);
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
      console.warn('[Main] Failed to stop old STT instance:', error);
    } finally {
      stt.removeAllListeners();
    }
  }

  private async setupSystemAudioPipeline(): Promise<void> {

    if (!this.isNativeAudioAvailable) {
      console.log('[Main] Skipping native pipeline setup - Falling back to Web Audio');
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
          console.error('[Main] SystemAudioCapture Error:', err);
          // Mid-session production hardening: If native capture dies, trigger Web Audio fallback
          if (this.isMeetingActive && !this.fallbackToWebAudio) {
            console.warn('[Main] Native System Capture failed mid-meeting. Attempting Web Audio fallback...');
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
          console.error('[Main] MicrophoneCapture Error:', err);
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

      console.log('[Main] Full Audio Pipeline (System + Mic) Initialized (Ready)');

    } catch (err) {
      console.error('[Main] Failed to setup System Audio Pipeline:', err);
    }
  }
  private async reconfigureAudio(inputDeviceId?: string, outputDeviceId?: string): Promise<void> {
    console.log(`[Main] Reconfiguring Audio: Input=${inputDeviceId}, Output=${outputDeviceId}`);

    // 1. System Audio (Output Capture)
    if (this.systemAudioCapture) {
      this.systemAudioCapture.stop();
      this.systemAudioCapture = null;
    }

    try {
      console.log('[Main] Initializing SystemAudioCapture...');
      this.systemAudioCapture = new SystemAudioCapture(outputDeviceId || undefined);
      const rate = this.systemAudioCapture.getSampleRate();
      console.log(`[Main] SystemAudioCapture rate: ${rate}Hz`);
      this.googleSTT?.setSampleRate(rate);

      this.systemAudioCapture.on('data', (chunk: Buffer) => {
        this.googleSTT?.write(chunk);
      });
      this.systemAudioCapture.on('error', (err: Error) => {
        console.error('[Main] SystemAudioCapture Error:', err);
        // Auto-retry with default device if a specific device was requested
        if (outputDeviceId && outputDeviceId !== 'default') {
          console.log('[Main] Retrying SystemAudioCapture with default device...');
          try {
            this.systemAudioCapture?.stop();
            this.systemAudioCapture = new SystemAudioCapture();
            this.systemAudioCapture.on('data', (chunk: Buffer) => {
              this.googleSTT?.write(chunk);
            });
            this.systemAudioCapture.on('error', (err2: Error) => {
              console.error('[Main] SystemAudioCapture (Default) Error:', err2);
            });
            this.systemAudioCapture.start();
            console.log('[Main] SystemAudioCapture restarted with default device');
          } catch (retryErr) {
            console.error('[Main] SystemAudioCapture default device retry also failed:', retryErr);
          }
        }
      });
      console.log('[Main] SystemAudioCapture initialized.');
    } catch (err) {
      console.warn('[Main] Failed to initialize SystemAudioCapture with preferred ID. Falling back to default.', err);
      try {
        this.systemAudioCapture = new SystemAudioCapture(); // Default
        const rate = this.systemAudioCapture.getSampleRate();
        console.log(`[Main] SystemAudioCapture (Default) rate: ${rate}Hz`);
        this.googleSTT?.setSampleRate(rate);

        this.systemAudioCapture.on('data', (chunk: Buffer) => {
          this.googleSTT?.write(chunk);
        });
        this.systemAudioCapture.on('error', (err: Error) => {
          console.error('[Main] SystemAudioCapture (Default) Error:', err);
        });
      } catch (err2) {
        console.error('[Main] Failed to initialize SystemAudioCapture (Default):', err2);
      }
    }

    // 2. Microphone (Input Capture)
    if (this.microphoneCapture) {
      this.microphoneCapture.stop();
      this.microphoneCapture = null;
    }

    try {
      console.log('[Main] Initializing MicrophoneCapture...');
      this.microphoneCapture = new MicrophoneCapture(inputDeviceId || undefined);
      const rate = this.microphoneCapture.getSampleRate();
      console.log(`[Main] MicrophoneCapture rate: ${rate}Hz`);
      this.googleSTT_User?.setSampleRate(rate);

      this.microphoneCapture.on('data', (chunk: Buffer) => {
        this.googleSTT_User?.write(chunk);
      });
      this.microphoneCapture.on('error', (err: Error) => {
        console.error('[Main] MicrophoneCapture Error:', err);
        // Mid-session production hardening: If native capture dies, trigger Web Audio fallback
        if (this.isMeetingActive && !this.fallbackToWebAudio) {
          console.warn('[Main] Native Mic Capture failed mid-meeting. Attempting Web Audio fallback...');
          this.fallbackToWebAudio = true;
          this.getMainWindow()?.webContents.send('audio-capture-fallback', { reason: 'Native mic error: ' + err.message });
        }
      });
      console.log('[Main] MicrophoneCapture initialized.');
    } catch (err) {
      console.warn('[Main] Failed to initialize MicrophoneCapture with preferred ID. Falling back to default.', err);
      try {
        this.microphoneCapture = new MicrophoneCapture(); // Default
        const rate = this.microphoneCapture.getSampleRate();
        console.log(`[Main] MicrophoneCapture (Default) rate: ${rate}Hz`);
        this.googleSTT_User?.setSampleRate(rate);

        this.microphoneCapture.on('data', (chunk: Buffer) => {
          this.googleSTT_User?.write(chunk);
        });
        this.microphoneCapture.on('error', (err: Error) => {
          console.error('[Main] MicrophoneCapture (Default) Error:', err);
        });
      } catch (err2) {
        console.error('[Main] Failed to initialize MicrophoneCapture (Default):', err2);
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
    console.log('[Main] Reconfiguring STT Provider...');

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

    console.log('[Main] STT Provider reconfigured');
  }


  public startAudioTest(deviceId?: string): void {
    console.log(`[Main] Starting Audio Test on device: ${deviceId || 'default'}`);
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
        console.error('[Main] AudioTest Error:', err);
      });

    } catch (err) {
      console.error('[Main] Failed to start audio test:', err);
    }
  }

  public stopAudioTest(): void {
    if (this.audioTestCapture) {
      console.log('[Main] Stopping Audio Test');
      this.audioTestCapture.stop();
      this.audioTestCapture = null;
    }
  }

  public async captureVoiceEnrollmentSample(deviceId?: string, durationMs = 8_000): Promise<{
    sampleCount: number;
    durationMs: number;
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
    this.voiceEnrollmentSamples.push(sample);
    if (this.voiceEnrollmentSamples.length > 3) {
      this.voiceEnrollmentSamples = this.voiceEnrollmentSamples.slice(-3);
    }
    return {
      sampleCount: this.voiceEnrollmentSamples.length,
      durationMs: Math.round(sample.length / (16000 * 2) * 1000),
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

  private resolveMeetingAudioConfiguration(metadata?: any): MeetingAudioConfiguration {
    const requested = metadata?.audio || {};
    const mode: MeetingAudioMode = requested.mode || this.credentialsManager.getMeetingAudioMode();
    const diarizationMode: DiarizationMode = requested.diarizationMode || this.credentialsManager.getDiarizationMode();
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
    this.credentialsManager.setMeetingAudioMode(mode);
    this.credentialsManager.setDiarizationMode(diarizationMode);
    return config;
  }

  private async prepareRoomMicrophonePipeline(config: MeetingAudioConfiguration): Promise<void> {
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
    this.audioStreamStartedAt = Date.now();

    await Promise.resolve(stt.start());
    this.updateAudioHealth({ sttStatus: 'ready' });
    const frameReady = this.waitForAudioFrame('microphone');

    if (MicrophoneCapture.isAvailable()) {
      this.microphoneCapture = this.createMicrophoneCapture(config.inputDeviceId);
      this.microphoneCapture.on('data', (chunk: Buffer) => {
        this.recordAudioFrame('microphone', chunk);
        this.roomAudioRing?.append(chunk);
        this.googleSTT?.write(chunk);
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
      this.microphoneCapture.start();
    } else {
      this.fallbackToWebAudio = true;
      this.updateAudioHealth({
        status: 'starting',
        microphoneStatus: 'starting',
        message: 'Starting browser microphone fallback.',
      });
      this.broadcastAudioFallback('microphone', 'Native microphone capture is unavailable.');
    }

    await frameReady;
  }

  private async prepareDualStreamPipeline(config: MeetingAudioConfiguration): Promise<void> {
    const nextStt = await this.createConfiguredSttPair();
    this.googleSTT = nextStt.interviewer;
    this.googleSTT_User = nextStt.user;
    this.audioStreamStartedAt = Date.now();

    const systemFramesReady = this.waitForAudioFrame('system');
    const microphoneFramesReady = this.waitForAudioFrame('microphone');
    if (this.isNativeAudioAvailable) {
      this.systemAudioCapture = this.createSystemAudioCapture(config.outputDeviceId);
      this.microphoneCapture = this.createMicrophoneCapture(config.inputDeviceId);

      this.syncSttAudioFormat(this.googleSTT, this.systemAudioCapture.getSampleRate(), 'Interviewer');
      this.syncSttAudioFormat(this.googleSTT_User, this.microphoneCapture.getSampleRate(), 'User');
      this.systemAudioCapture.on('data', (chunk: Buffer) => {
        this.recordAudioFrame('system', chunk);
        this.googleSTT?.write(chunk);
      });
      this.microphoneCapture.on('data', (chunk: Buffer) => {
        this.recordAudioFrame('microphone', chunk);
        this.googleSTT_User?.write(chunk);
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
        Promise.resolve(this.googleSTT.start()),
        Promise.resolve(this.googleSTT_User.start()),
      ]);
      this.systemAudioCapture.start();
      this.microphoneCapture.start();
    } else {
      this.syncSttAudioFormat(this.googleSTT, 16000, 'Interviewer');
      this.syncSttAudioFormat(this.googleSTT_User, 16000, 'User');
      await Promise.all([
        Promise.resolve(this.googleSTT.start()),
        Promise.resolve(this.googleSTT_User.start()),
      ]);
      this.fallbackToWebAudio = true;
      this.broadcastAudioFallback('both', 'Native audio capture is unavailable.');
    }

    await Promise.all([systemFramesReady, microphoneFramesReady]);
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
    const data = { source, reason, mode: this.meetingAudioConfig.mode };
    const helper = this.getWindowHelper();
    const launcher = helper.getLauncherWindow();
    const overlay = helper.getOverlayWindow();
    const target = launcher?.isVisible() ? launcher : overlay;
    target?.webContents.send('audio-capture-fallback', data);
  }

  private async stopMeetingAudio(): Promise<void> {
    this.stopAudioWatchdog();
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
    this.lastAudioFrameAt = { system: null, microphone: null };
    this.frameWaiters.clear();
    if (this.fallbackToWebAudio) {
      const helper = this.getWindowHelper();
      helper.getLauncherWindow()?.webContents.send('stop-audio-capture-fallback');
      helper.getOverlayWindow()?.webContents.send('stop-audio-capture-fallback');
    }
    this.fallbackToWebAudio = false;
  }

  public async startMeeting(metadata?: any): Promise<void> {
    if (this.isMeetingActive) {
      console.log('[Main] Meeting is already active. Ignoring duplicate start request.');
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
    };
    this.emitAudioHealth();

    try {
      await this.stopMeetingAudio();
      const modelCapability = await this.processingHelper.getLLMHelper().testAnswerCapability();
      if (!modelCapability.success) {
        throw new Error(modelCapability.error || 'The answer model failed its capability check.');
      }

      if (this.meetingAudioConfig.mode === 'room-mic') {
        await this.prepareRoomMicrophonePipeline(this.meetingAudioConfig);
      } else {
        await this.prepareDualStreamPipeline(this.meetingAudioConfig);
      }

      // Meeting state changes only after capture frames, STT, diarization, and the
      // answer model have all passed their preflight checks.
      this.isMeetingActive = true;
      this.recentInterviewerTranscripts = [];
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
        microphoneStatus: 'ready',
        systemAudioStatus: this.meetingAudioConfig.mode === 'room-mic' ? 'stopped' : 'ready',
        sttStatus: 'ready',
        diarizationStatus: this.meetingAudioConfig.mode === 'room-mic' ? 'ready' : 'idle',
        message: undefined,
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
      console.log('[Main] Meeting is already ended or not active. Ignoring duplicate end request.');
      return;
    }
    console.log('[Main] Ending Meeting...');
    this.isMeetingActive = false; // Block new data immediately
    this.recentInterviewerTranscripts = [];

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
      console.log(`[AppState] RAG processed meeting ${meeting.id}: ${result.chunkCount} chunks`);

    } catch (error) {
      console.error('[AppState] Failed to process meeting for RAG:', error);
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
      console.error(`[IntelligenceManager] Error in ${mode}:`, error)
      const win = mainWindow()
      if (win) {
        win.webContents.send('intelligence-error', { error: error.message, mode })
      }
    })

    this.intelligenceManager.on('meeting_processed', (meetingId: string) => {
      if (!this.ragManager) return;
      this.ragManager.reprocessMeeting(meetingId)
        .then(() => console.log(`[AppState] RAG refreshed processed meeting ${meetingId}`))
        .catch(error => console.error(`[AppState] Failed to refresh RAG for processed meeting ${meetingId}:`, error));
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
    console.log(`[AppState] Updating Google Credentials to: ${keyPath}`);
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
    console.log(`[AppState] Setting recognition language to: ${key}`);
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

  public getProblemInfo(): any {
    return this.problemInfo
  }

  public setProblemInfo(problemInfo: any): void {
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
          return data.models.map((m: any) => m.name);
        }
        return [];
      } catch (error) {
        // console.warn("Ollama detection failed:", error);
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
    console.log(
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
          console.log('[Tray] Using template icon:', templatePath);
        } else {
          const devTemplatePath = path.join(__dirname, '../src/components/iconTemplate.png');
          if (require('fs').existsSync(devTemplatePath)) {
            iconToUse = devTemplatePath;
            console.log('[Tray] Using dev template icon:', devTemplatePath);
          }
        }
      } catch (e) {
        console.error('[Tray] Error checking for icon:', e);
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
            console.error("Error taking screenshot from tray:", error)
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

    console.log(`[AppState] Applying disguise: ${mode} (${appName})`);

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
      console.warn(`[AppState] Disguise icon not found: ${iconPath}`);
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
    console.log('[Main] App already initialized, skipping');
    return;
  }
  appInitialized = true;

  // CRITICAL: Set app name BEFORE any paths are resolved or services initialized
  app.setName(APP_NAME);
  console.log('[Main] App Name set to:', app.getName());

  console.log('[Main] initializeApp called at', new Date().toISOString());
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

  // 4. Setup App Environment

  // Anonymous install ping - one-time, non-blocking
  const { sendAnonymousInstallPing } = require('./services/InstallPingManager');
  sendAnonymousInstallPing();

  // Load stored Google Service Account path (for Speech-to-Text)
  const storedServiceAccountPath = CredentialsManager.getInstance().getGoogleServiceAccountPath();
  if (storedServiceAccountPath) {
    console.log("[Init] Loading stored Google Service Account path");
    appState.updateGoogleCredentials(storedServiceAccountPath);
  }

  console.log("App is ready")

  // 5. UI and System Integration
  appState.createWindow()

  if (process.env.GHOST_WRITER_PACKAGED_SMOKE_TEST === '1') {
    setTimeout(() => {
      console.log('[SmokeTest] Packaged app reached ready state.');
      app.exit(0);
    }, 3000);
  }

  // Apply initial stealth state based on stored credentials
  const persistedUndetectable = CredentialsManager.getInstance().getIsUndetectable();
  const persistedDisguise = CredentialsManager.getInstance().getDisguiseMode() as any;

  if (persistedDisguise) {
    appState.setDisguise(persistedDisguise);
  }

  if (persistedUndetectable) {
    console.log('[Init] Restoring Undetectable Mode');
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

      calMgr.on('start-meeting-requested', (event: any) => {
        console.log('[Main] Start meeting requested from calendar notification', event);
        appState.centerAndShowWindow();
        appState.startMeeting({
          title: event.title,
          calendarEventId: event.id,
          source: 'calendar'
        });
      });

      calMgr.on('open-requested', () => {
        appState.centerAndShowWindow();
      });

      console.log('[Main] CalendarManager initialized');
    } else {
      console.log('[Main] Calendar integration disabled (no Google OAuth credentials configured)');
    }
  } catch (e) {
    console.error('[Main] Failed to initialize CalendarManager:', e);
  }

  // Recover unprocessed meetings (persistence check)
  appState.getIntelligenceManager().recoverUnprocessedMeetings().catch(err => {
    console.error('[Main] Failed to recover unprocessed meetings:', err);
  });


  app.on("activate", () => {
    console.log("App activated")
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
  initializeApp().catch(console.error);
}

// Ensure meeting is ended and saved when app is quitting
app.on('will-quit', async (event) => {
  const appState = AppState.getInstance();
  if (appState.getIsMeetingActive()) {
    console.log('[Main] App quitting during active meeting. Triggering save...');
    // We don't preventDefault here because endMeeting should be fast enough 
    // to snapshot data. However, for full reliability of generated summaries,
    // we might want to ensure processAndSaveMeeting finishes.
    // For now, at least snapshot the transcript.
    await appState.endMeeting();
  }
});
