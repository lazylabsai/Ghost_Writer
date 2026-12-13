import { contextBridge, ipcRenderer } from "electron"
import type {
  AnswerRequest,
  AnswerStreamEvent,
  MeetingAudioHealth,
  MeetingStartMetadata,
  RawAudioFrame,
  RawAudioFrameAcknowledgement,
  TranscriptEvent,
  VoiceEnrollmentProfile,
} from "../shared/meetingTypes"
import type { AppSettings, AppSettingsPatch } from "../shared/appSettings"
import type { MeetingSummaryTemplateId } from "../shared/meetingTemplates"
import type {
  AppAccessState,
  AppDownloadProgress,
  AppUpdateInfo,
  AuthActionResult,
  AuthState,
  AvailableLocalSttAccelerators,
  DebugSuccessPayload,
  DiarizationModelStatus,
  EmailAuthStatus,
  FullPrivacyStatus,
  GpuHardwareInfo,
  IpcActionResult,
  LocalSttBenchmarkResult,
  LocalSttModelStatus,
  LocalSttStatus,
  MeetingRecord,
  MeetingSummaryUpdates,
  OllamaModelCatalogEntry,
  OllamaStatusResult,
  OpenRouterModelEntry,
  ProblemStatementData,
  PromptSettingsPatch,
  PromptSettingsRecord,
  PromptTemplateMap,
  RecognitionLanguageOption,
  RegenerateMeetingSummaryOptions,
  SolutionSuccessPayload,
  StoredCredentialsSummary,
  UserProfileRecord,
  UserProfileSaveResponse,
} from "../shared/ipcTypes"

// Types for the exposed Electron API
export interface ElectronAPI {
  getAppSettings: () => Promise<AppSettings>
  updateAppSettings: (patch: AppSettingsPatch) => Promise<AppSettings>
  migrateRendererSettings: (patch: AppSettingsPatch) => Promise<AppSettings>
  onAppSettingsChanged: (callback: (settings: AppSettings) => void) => () => void
  updateContentDimensions: (dimensions: {
    width: number
    height: number
  }) => Promise<void>
  getRecognitionLanguages: () => Promise<Record<string, RecognitionLanguageOption>>
  getScreenshots: () => Promise<Array<{ path: string; preview: string }>>
  getImagePreview: (path: string) => Promise<string>
  deleteScreenshot: (
    path: string
  ) => Promise<IpcActionResult>
  getActiveShortcut: () => Promise<string>
  onScreenshotTaking: (callback: () => void) => () => void
  onScreenshotTaken: (
    callback: (data: { path: string; preview: string }) => void
  ) => () => void
  onScreenshotAttached: (
    callback: (data: { path: string; preview: string }) => void
  ) => () => void
  onSolutionsReady: (callback: (solutions: string) => void) => () => void
  onResetView: (callback: () => void) => () => void
  onSolutionStart: (callback: () => void) => () => void
  onDebugStart: (callback: () => void) => () => void
  onDebugSuccess: (callback: (data: DebugSuccessPayload) => void) => () => void
  onSolutionError: (callback: (error: string) => void) => () => void
  onProcessingNoScreenshots: (callback: () => void) => () => void
  onProblemExtracted: (callback: (data: ProblemStatementData) => void) => () => void
  onSolutionSuccess: (callback: (data: SolutionSuccessPayload) => void) => () => void

  onUnauthorized: (callback: () => void) => () => void
  onDebugError: (callback: (error: string) => void) => () => void
  takeScreenshot: () => Promise<void>
  moveWindowLeft: () => Promise<void>
  moveWindowRight: () => Promise<void>
  moveWindowUp: () => Promise<void>
  moveWindowDown: () => Promise<void>

  analyzeImageFile: (path: string) => Promise<void>
  quitApp: () => Promise<void>

  // LLM Model Management
  getCurrentLlmConfig: () => Promise<{ provider: string; model: string; isOllama: boolean }>
  getAvailableOllamaModels: () => Promise<string[]>
  switchToOllama: (model?: string, url?: string) => Promise<IpcActionResult>
  switchToGemini: (apiKey?: string, modelId?: string) => Promise<IpcActionResult>
  testLlmConnection: (provider?: string, apiKey?: string) => Promise<IpcActionResult>
  selectServiceAccount: () => Promise<{ success: boolean; path?: string; cancelled?: boolean; error?: string }>
  getGpuInfo: () => Promise<{ success: boolean; info?: GpuHardwareInfo; error?: string }>
  checkOllamaStatus: () => Promise<OllamaStatusResult>

  // API Key Management
  setGeminiApiKey: (apiKey: string) => Promise<IpcActionResult>
  setGroqApiKey: (apiKey: string) => Promise<IpcActionResult>
  setOpenaiApiKey: (apiKey: string) => Promise<IpcActionResult>
  setClaudeApiKey: (apiKey: string) => Promise<IpcActionResult>
  setNvidiaApiKey: (apiKey: string) => Promise<IpcActionResult>
  setDeepseekApiKey: (apiKey: string) => Promise<IpcActionResult>
  getStoredCredentials: () => Promise<StoredCredentialsSummary>

  // Security
  setAirGapMode: (enabled: boolean) => Promise<{ success: boolean; error?: string; status?: FullPrivacyStatus }>
  getAirGapMode: () => Promise<boolean>
  getFullPrivacyStatus: () => Promise<FullPrivacyStatus>
  getLiveCrossMeetingMemory: () => Promise<boolean>
  setLiveCrossMeetingMemory: (enabled: boolean) => Promise<{ success: boolean; enabled?: boolean; error?: string }>

  // STT Provider Management
  setSttProvider: (provider: 'groq' | 'openai' | 'deepgram' | 'elevenlabs' | 'azure' | 'ibmwatson' | 'local-native') => Promise<IpcActionResult>
  getSttProvider: () => Promise<string>
  listLocalSttModels: () => Promise<LocalSttModelStatus[]>
  downloadLocalSttModel: (modelId: string, source?: { url?: string; mirrorBaseUrl?: string }) => Promise<{ success: boolean; status?: LocalSttModelStatus; error?: string }>
  cancelLocalSttModelDownload: (modelId: string) => Promise<{ success: boolean; status?: LocalSttModelStatus; error?: string }>
  deleteLocalSttModel: (modelId: string) => Promise<{ success: boolean; status?: LocalSttModelStatus; error?: string }>
  getLocalSttModelStatus: () => Promise<LocalSttStatus>
  setLocalSttModel: (modelId: string) => Promise<{ success: boolean; status?: LocalSttModelStatus; error?: string }>
  getAvailableSttAccelerators: () => Promise<AvailableLocalSttAccelerators>
  setSttAccelerator: (settings: { whisper?: string; ort?: string; gpuDevice?: number }) => Promise<IpcActionResult>
  benchmarkLocalSttModels: (modelIds?: string[]) => Promise<{ success: boolean; results?: Record<string, LocalSttBenchmarkResult>; error?: string }>
  setGroqSttApiKey: (apiKey: string) => Promise<IpcActionResult>
  onLocalSttModelStatus: (callback: (status: LocalSttStatus) => void) => () => void

  // Customizable Prompts
  getCustomPrompts: () => Promise<{ interviewPrompt: string | null; meetingPrompt: string | null }>
  setCustomPrompt: (type: 'interview' | 'meeting', prompt: string) => Promise<IpcActionResult>
  getDefaultPrompts: () => Promise<{ interviewPrompt: string; meetingPrompt: string }>
  getMeetingMode: () => Promise<boolean>
  setMeetingMode: (isMeeting: boolean) => Promise<IpcActionResult>

  setOpenAiSttApiKey: (apiKey: string) => Promise<IpcActionResult>
  setDeepgramApiKey: (apiKey: string) => Promise<IpcActionResult>
  setElevenLabsApiKey: (apiKey: string) => Promise<IpcActionResult>
  setAzureApiKey: (apiKey: string) => Promise<IpcActionResult>
  setAzureRegion: (region: string) => Promise<IpcActionResult>
  setIbmWatsonApiKey: (apiKey: string) => Promise<IpcActionResult>
  setGroqSttModel: (model: string) => Promise<IpcActionResult>
  getLocalSttChunkInterval: () => Promise<{ intervalMs: number; minMs: number; maxMs: number; defaultMs: number }>
  setLocalSttChunkInterval: (intervalMs: number) => Promise<{ success: boolean; intervalMs: number; error?: string }>
  getEmailAuthStatus: () => Promise<EmailAuthStatus>
  sendEmailVerificationOtp: (email: string) => Promise<IpcActionResult>
  verifyEmailVerificationOtp: (email: string, token: string) => Promise<{ success: boolean; error?: string; status?: EmailAuthStatus }>
  clearEmailAuthSession: () => Promise<IpcActionResult>
  getAuthState: () => Promise<AuthState>
  authSignUp: (email: string, password: string, fullName: string) => Promise<AuthActionResult>
  authSignIn: (email: string, password: string) => Promise<AuthActionResult>
  authResendConfirmation: (email: string) => Promise<AuthActionResult>
  authSendOtp: (email: string) => Promise<IpcActionResult>
  authVerifyOtp: (email: string, token: string, type?: 'email' | 'signup') => Promise<{ success: boolean; error?: string; status?: EmailAuthStatus; authState?: AuthState }>
  authSignOut: () => Promise<AuthActionResult>
  onAuthStateChanged: (callback: (state: AuthState) => void) => () => void
  getAccessState: () => Promise<AppAccessState>
  refreshAccessState: () => Promise<AppAccessState>
  openCheckoutUrl: () => Promise<IpcActionResult>
  redeemLicenseCode: (code: string) => Promise<{ success: boolean; error?: string; accessState?: AppAccessState }>
  onAccessStateChanged: (callback: (state: AppAccessState) => void) => () => void
  testSttConnection: (provider: 'groq' | 'openai' | 'deepgram' | 'elevenlabs' | 'azure' | 'ibmwatson', apiKey: string, region?: string) => Promise<IpcActionResult>

  // Native Audio Service Events
  onNativeAudioTranscript: (callback: (transcript: TranscriptEvent) => void) => () => void
  onNativeAudioSuggestion: (callback: (suggestion: { context: string; lastQuestion: string; confidence: number }) => void) => () => void
  onNativeAudioConnected: (callback: () => void) => () => void
  onNativeAudioDisconnected: (callback: () => void) => () => void
  onSuggestionGenerated: (callback: (data: { question: string; suggestion: string; confidence: number }) => void) => () => void
  onSuggestionProcessingStart: (callback: () => void) => () => void
  onSuggestionError: (callback: (error: { error: string }) => void) => () => void
  generateSuggestion: (context: string, lastQuestion: string) => Promise<{ suggestion: string }>
  getInputDevices: () => Promise<Array<{ id: string; name: string }>>
  getOutputDevices: () => Promise<Array<{ id: string; name: string }>>
  startAudioTest: (deviceId?: string) => Promise<{ success: boolean }>
  stopAudioTest: () => Promise<{ success: boolean }>
  onAudioLevel: (callback: (level: number) => void) => () => void
  setRecognitionLanguage: (key: string) => Promise<IpcActionResult>
  getDiarizationModelStatus: () => Promise<DiarizationModelStatus>
  downloadDiarizationModel: () => Promise<{ success: boolean; status?: DiarizationModelStatus; error?: string }>
  cancelDiarizationModelDownload: () => Promise<{ success: boolean; status?: DiarizationModelStatus; error?: string }>
  deleteDiarizationModel: () => Promise<{ success: boolean; status?: DiarizationModelStatus; error?: string }>
  getVoiceEnrollmentProfile: () => Promise<VoiceEnrollmentProfile | null>
  captureVoiceEnrollmentSample: (deviceId?: string, durationMs?: number) => Promise<{
    success: boolean
    sampleCount?: number
    durationMs?: number
    quality?: { durationMs: number; speechDurationMs: number; rms: number; clippingRatio: number; snrDb: number; silencePercentage: number }
    error?: string
  }>
  completeVoiceEnrollment: (name?: string) => Promise<{ success: boolean; profile?: VoiceEnrollmentProfile; error?: string }>
  resetVoiceEnrollment: () => Promise<IpcActionResult>
  getMeetingAudioHealth: () => Promise<MeetingAudioHealth>
  prewarmMeetingPipeline: () => Promise<void>
  onSessionReset: (callback: () => void) => () => void
  onAudioCaptureFallback: (callback: (data: { reason: string; source?: 'microphone' | 'system' | 'both'; mode?: string; inputDeviceId?: string; inputDeviceName?: string }) => void) => () => void
  onStopAudioCaptureFallback: (callback: () => void) => () => void
  onMeetingAudioHealth: (callback: (health: MeetingAudioHealth) => void) => () => void
  sendRawAudio: (frame: RawAudioFrame) => Promise<RawAudioFrameAcknowledgement>
  reportAudioFallbackIssue: (source: 'microphone' | 'system', message: string) => Promise<void>

  saveProjectText: (text: string) => Promise<IpcActionResult>
  saveAgendaText: (text: string) => Promise<IpcActionResult>
  uploadProject: (filePath: string) => Promise<{ success: boolean; text?: string; error?: string }>
  uploadAgenda: (filePath: string) => Promise<{ success: boolean; text?: string; error?: string }>
  clearProject: () => Promise<IpcActionResult>
  clearAgenda: () => Promise<IpcActionResult>

  getContextDocuments: () => Promise<{ resumeText: string; jdText: string; projectText: string; agendaText: string; isMeetingMode: boolean }>
  getUserProfile: () => Promise<UserProfileRecord | null>
  saveUserProfile: (profile: UserProfileRecord) => Promise<UserProfileSaveResponse>

  // Intelligence Mode IPC

  getOllamaModelCatalog: () => Promise<OllamaModelCatalogEntry[]>
  getAvailableOpenrouterModels: () => Promise<OpenRouterModelEntry[]>
  generateAssist: () => Promise<{ insight: string | null }>
  generateWhatToSay: (request: AnswerRequest) => Promise<AnswerStreamEvent>
  generateFollowUp: (intent: string, userRequest?: string, imagePaths?: string | string[]) => Promise<{ refined: string | null; intent: string }>
  generateFollowUpQuestions: (imagePath?: string) => Promise<{ questions: string | null }>
  generateRecap: () => Promise<{ summary: string | null }>
  submitManualQuestion: (question: string) => Promise<{ answer: string | null; question: string }>
  getIntelligenceContext: () => Promise<{ context: string; lastAssistantMessage: string | null; activeMode: string }>
  resetIntelligence: () => Promise<IpcActionResult>

  // Meeting Lifecycle
  startMeeting: (metadata?: MeetingStartMetadata) => Promise<IpcActionResult>
  endMeeting: () => Promise<IpcActionResult>
  getRecentMeetings: () => Promise<MeetingRecord[]>
  getMeetingDetails: (id: string) => Promise<MeetingRecord | null>
  regenerateMeetingSummary: (id: string, options?: RegenerateMeetingSummaryOptions) => Promise<MeetingRecord | null>
  updateMeetingTitle: (id: string, title: string) => Promise<boolean>
  updateMeetingSummary: (id: string, updates: MeetingSummaryUpdates) => Promise<boolean>
  updateMeetingUserNotes: (id: string, userNotes: string) => Promise<boolean>
  setActiveSessionNotes: (notes: string) => Promise<IpcActionResult>
  getActiveSessionNotes: () => Promise<string>
  setActiveSessionTemplate: (templateId: MeetingSummaryTemplateId | null) => Promise<IpcActionResult>
  getActiveSessionTemplate: () => Promise<MeetingSummaryTemplateId | null>
  exportMeetingMarkdown: (filename: string, content: string) => Promise<{ success: boolean; filePath?: string; cancelled?: boolean; error?: string }>
  onMeetingsUpdated: (callback: () => void) => () => void
  onMeetingStartRequested: (callback: (metadata: MeetingStartMetadata) => void) => () => void
  takePendingMeetingStartRequest: () => Promise<MeetingStartMetadata | null>
  getGlobalStats: () => Promise<{ totalMeetings: number; totalTokens: number }>
  deleteMeeting: (id: string) => Promise<boolean>
  setWindowMode: (mode: 'launcher' | 'overlay') => Promise<void>

  // Intelligence Mode Events
  onIntelligenceAssistUpdate: (callback: (data: { insight: string }) => void) => () => void
  onIntelligenceSuggestedAnswer: (callback: (data: AnswerStreamEvent) => void) => () => void
  onIntelligenceRefinedAnswer: (callback: (data: { answer: string; intent: string }) => void) => () => void
  onIntelligenceRecap: (callback: (data: { summary: string }) => void) => () => void
  onIntelligenceManualStarted: (callback: () => void) => () => void
  onIntelligenceManualResult: (callback: (data: { answer: string; question: string }) => void) => () => void
  onIntelligenceModeChanged: (callback: (data: { mode: string }) => void) => () => void
  onIntelligenceError: (callback: (data: { error: string; mode: string }) => void) => () => void

  invoke: <TResult = unknown>(channel: string, ...args: unknown[]) => Promise<TResult>
  showWindow: () => Promise<void>
  hideWindow: () => Promise<void>
  minimizeCurrentWindow: () => Promise<void>
  onToggleExpand: (callback: () => void) => () => void
  onQuickAnswer: (callback: () => void) => () => void
  toggleAdvancedSettings: () => Promise<void>

  // Streaming listeners
  streamGeminiChat: (message: string, imagePath?: string, context?: string, options?: { skipSystemPrompt?: boolean }, imagePaths?: string[]) => Promise<void>
  onGeminiStreamToken: (callback: (token: string) => void) => () => void
  onGeminiStreamDone: (callback: () => void) => () => void
  onGeminiStreamError: (callback: (error: string) => void) => () => void
  on: <TArgs extends unknown[] = unknown[]>(channel: string, callback: (...args: TArgs) => void) => () => void

  onUndetectableChanged: (callback: (state: boolean) => void) => () => void
  onAirGapChanged: (callback: (enabled: boolean) => void) => () => void
  onClickThroughChanged: (callback: (isClickThrough: boolean) => void) => () => void

  // Theme API
  getThemeMode: () => Promise<{ mode: 'system' | 'light' | 'dark', resolved: 'light' | 'dark' }>
  setThemeMode: (mode: 'system' | 'light' | 'dark') => Promise<void>
  onThemeChanged: (callback: (data: { mode: 'system' | 'light' | 'dark', resolved: 'light' | 'dark' }) => void) => () => void

  // Calendar
  calendarConnect: () => Promise<IpcActionResult>
  calendarDisconnect: () => Promise<IpcActionResult>
  getCalendarStatus: () => Promise<{ connected: boolean; email?: string }>
  getUpcomingEvents: () => Promise<Array<{ id: string; title: string; startTime: string; endTime: string; link?: string; source: 'google' }>>
  calendarRefresh: () => Promise<IpcActionResult>

  // Auto-Update
  onUpdateAvailable: (callback: (info: AppUpdateInfo) => void) => () => void
  onUpdateDownloaded: (callback: (info: AppUpdateInfo) => void) => () => void
  onUpdateChecking: (callback: () => void) => () => void
  onUpdateNotAvailable: (callback: (info: AppUpdateInfo) => void) => () => void
  onUpdateError: (callback: (err: string) => void) => () => void
  onDownloadProgress: (callback: (progressObj: AppDownloadProgress) => void) => () => void
  restartAndInstall: () => Promise<void>
  checkForUpdates: () => Promise<void>
  downloadUpdate: () => Promise<void>

  // RAG (Retrieval-Augmented Generation) API
  ragQueryMeeting: (meetingId: string, query: string) => Promise<{ success?: boolean; fallback?: boolean; error?: string }>
  ragQueryGlobal: (query: string) => Promise<{ success?: boolean; fallback?: boolean; error?: string }>
  ragCancelQuery: (options: { meetingId?: string; global?: boolean }) => Promise<{ success: boolean }>
  ragIsMeetingProcessed: (meetingId: string) => Promise<boolean>
  ragGetQueueStatus: () => Promise<{ pending: number; processing: number; completed: number; failed: number }>
  ragRetryEmbeddings: () => Promise<{ success: boolean }>
  onRAGStreamChunk: (callback: (data: { meetingId?: string; global?: boolean; chunk: string }) => void) => () => void
  onRAGStreamComplete: (callback: (data: { meetingId?: string; global?: boolean }) => void) => () => void
  onRAGStreamError: (callback: (data: { meetingId?: string; global?: boolean; error: string }) => void) => () => void

  // Remote Display
  getRemoteDisplayUrl: () => Promise<{ url: string; port: number; isActive: boolean }>
  restartRemoteServer: () => Promise<{ success: boolean; url: string }>
  getRemoteDisplayPin: () => Promise<string>
  setRemoteDisplayPin: (pin: string) => Promise<IpcActionResult>
  getRemoteDisplayPort: () => Promise<number>
  setRemoteDisplayPort: (port: number) => Promise<IpcActionResult>
  getRemoteDisplayEnabled: () => Promise<boolean>
  setRemoteDisplayEnabled: (enabled: boolean) => Promise<{ success: boolean; enabled?: boolean; error?: string }>

  // Telemetry
  getTelemetrySettings: () => Promise<{ enabled: boolean }>
  setTelemetrySettings: (enabled: boolean) => Promise<IpcActionResult>
  setTelemetryEnabled: (enabled: boolean) => Promise<IpcActionResult>
  onTelemetrySettingsChanged: (callback: (settings: { enabled: boolean }) => void) => () => void
  getPromptSettings: () => Promise<PromptSettingsRecord>
  updatePromptSettings: (mode: string, patch: PromptSettingsPatch) => Promise<IpcActionResult>
  getDefaultPromptTemplates: () => Promise<PromptTemplateMap>
  updateGlobalInstructions: (sessionMode: 'interview' | 'meeting', instructions: string) => Promise<IpcActionResult>
}

export const PROCESSING_EVENTS = {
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

// Expose the Electron API to the renderer process
contextBridge.exposeInMainWorld("electronAPI", {
  getAppSettings: () => ipcRenderer.invoke("get-app-settings"),
  updateAppSettings: (patch: AppSettingsPatch) => ipcRenderer.invoke("update-app-settings", patch),
  migrateRendererSettings: (patch: AppSettingsPatch) => ipcRenderer.invoke("migrate-renderer-settings", patch),
  onAppSettingsChanged: (callback: (settings: AppSettings) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, settings: AppSettings) => callback(settings)
    ipcRenderer.on("app-settings-changed", handler)
    return () => ipcRenderer.removeListener("app-settings-changed", handler)
  },
  updateContentDimensions: (dimensions: { width: number; height: number }) =>
    ipcRenderer.invoke("update-content-dimensions", dimensions),
  getRecognitionLanguages: () => ipcRenderer.invoke("get-recognition-languages"),
  takeScreenshot: () => ipcRenderer.invoke("take-screenshot"),
  getScreenshots: () => ipcRenderer.invoke("get-screenshots"),
  getImagePreview: (path: string) => ipcRenderer.invoke("get-image-preview", path),
  getActiveShortcut: () => ipcRenderer.invoke("get-active-shortcut"),
  deleteScreenshot: (path: string) =>
    ipcRenderer.invoke("delete-screenshot", path),

  // Event listeners
  onScreenshotTaking: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on("screenshot-taking", subscription)
    return () => {
      ipcRenderer.removeListener("screenshot-taking", subscription)
    }
  },
  onScreenshotTaken: (
    callback: (data: { path: string; preview: string }) => void
  ) => {
    const subscription = (_: Electron.IpcRendererEvent, data: { path: string; preview: string }) =>
      callback(data)
    ipcRenderer.on("screenshot-taken", subscription)
    return () => {
      ipcRenderer.removeListener("screenshot-taken", subscription)
    }
  },
  onScreenshotAttached: (
    callback: (data: { path: string; preview: string }) => void
  ) => {
    const subscription = (_: Electron.IpcRendererEvent, data: { path: string; preview: string }) =>
      callback(data)
    ipcRenderer.on("screenshot-attached", subscription)
    return () => {
      ipcRenderer.removeListener("screenshot-attached", subscription)
    }
  },
  onSolutionsReady: (callback: (solutions: string) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, solutions: string) => callback(solutions)
    ipcRenderer.on("solutions-ready", subscription)
    return () => {
      ipcRenderer.removeListener("solutions-ready", subscription)
    }
  },
  onResetView: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on("reset-view", subscription)
    return () => {
      ipcRenderer.removeListener("reset-view", subscription)
    }
  },
  onSolutionStart: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on(PROCESSING_EVENTS.INITIAL_START, subscription)
    return () => {
      ipcRenderer.removeListener(PROCESSING_EVENTS.INITIAL_START, subscription)
    }
  },
  onDebugStart: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on(PROCESSING_EVENTS.DEBUG_START, subscription)
    return () => {
      ipcRenderer.removeListener(PROCESSING_EVENTS.DEBUG_START, subscription)
    }
  },

  onDebugSuccess: (callback: (data: DebugSuccessPayload) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: DebugSuccessPayload) => callback(data);
    ipcRenderer.on('debug-success', handler);
    return () => {
      ipcRenderer.removeListener('debug-success', handler);
    };
  },
  onDebugError: (callback: (error: string) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, error: string) => callback(error)
    ipcRenderer.on(PROCESSING_EVENTS.DEBUG_ERROR, subscription)
    return () => {
      ipcRenderer.removeListener(PROCESSING_EVENTS.DEBUG_ERROR, subscription)
    }
  },
  onSolutionError: (callback: (error: string) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, error: string) => callback(error)
    ipcRenderer.on(PROCESSING_EVENTS.INITIAL_SOLUTION_ERROR, subscription)
    return () => {
      ipcRenderer.removeListener(
        PROCESSING_EVENTS.INITIAL_SOLUTION_ERROR,
        subscription
      )
    }
  },
  onProcessingNoScreenshots: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on(PROCESSING_EVENTS.NO_SCREENSHOTS, subscription)
    return () => {
      ipcRenderer.removeListener(PROCESSING_EVENTS.NO_SCREENSHOTS, subscription)
    }
  },

  onProblemExtracted: (callback: (data: ProblemStatementData) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, data: ProblemStatementData) => callback(data)
    ipcRenderer.on(PROCESSING_EVENTS.PROBLEM_EXTRACTED, subscription)
    return () => {
      ipcRenderer.removeListener(
        PROCESSING_EVENTS.PROBLEM_EXTRACTED,
        subscription
      )
    }
  },
  onSolutionSuccess: (callback: (data: SolutionSuccessPayload) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, data: SolutionSuccessPayload) => callback(data)
    ipcRenderer.on(PROCESSING_EVENTS.SOLUTION_SUCCESS, subscription)
    return () => {
      ipcRenderer.removeListener(
        PROCESSING_EVENTS.SOLUTION_SUCCESS,
        subscription
      )
    }
  },
  onUnauthorized: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on(PROCESSING_EVENTS.UNAUTHORIZED, subscription)
    return () => {
      ipcRenderer.removeListener(PROCESSING_EVENTS.UNAUTHORIZED, subscription)
    }
  },
  moveWindowLeft: () => ipcRenderer.invoke("move-window-left"),
  moveWindowRight: () => ipcRenderer.invoke("move-window-right"),
  moveWindowUp: () => ipcRenderer.invoke("move-window-up"),
  moveWindowDown: () => ipcRenderer.invoke("move-window-down"),

  analyzeImageFile: (path: string) => ipcRenderer.invoke("analyze-image-file", path),
  quitApp: () => ipcRenderer.invoke("quit-app"),
  toggleWindow: () => ipcRenderer.invoke("toggle-window"),
  openExternal: (url: string) => ipcRenderer.invoke("open-external", url),
  setUndetectable: (state: boolean) => ipcRenderer.invoke("set-undetectable", state),
  getUndetectable: () => ipcRenderer.invoke("get-undetectable"),
  setOpenAtLogin: (open: boolean) => ipcRenderer.invoke("set-open-at-login", open),
  getOpenAtLogin: () => ipcRenderer.invoke("get-open-at-login"),
  setDisguise: (mode: 'terminal' | 'settings' | 'activity' | 'none') => ipcRenderer.invoke("set-disguise", mode),
  onDisguiseChanged: (callback: (mode: 'terminal' | 'settings' | 'activity' | 'none') => void) => {
    const subscription = (_: Electron.IpcRendererEvent, mode: 'terminal' | 'settings' | 'activity' | 'none') => callback(mode)
    ipcRenderer.on('disguise-changed', subscription)
    return () => {
      ipcRenderer.removeListener('disguise-changed', subscription)
    }
  },

  onSettingsVisibilityChange: (callback: (isVisible: boolean) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, isVisible: boolean) => callback(isVisible)
    ipcRenderer.on("settings-visibility-changed", subscription)
    return () => {
      ipcRenderer.removeListener("settings-visibility-changed", subscription)
    }
  },

  // LLM Model Management
  getCurrentLlmConfig: () => ipcRenderer.invoke("get-current-llm-config"),
  getAvailableOllamaModels: () => ipcRenderer.invoke("get-available-ollama-models"),
  switchToOllama: (model?: string, url?: string) => ipcRenderer.invoke("switch-to-ollama", model, url),
  switchToGemini: (apiKey?: string, modelId?: string) => ipcRenderer.invoke("switch-to-gemini", apiKey, modelId),
  testLlmConnection: (provider?: string, apiKey?: string) => ipcRenderer.invoke("test-llm-connection", provider, apiKey),
  selectServiceAccount: () => ipcRenderer.invoke("select-service-account"),
  getGpuInfo: () => ipcRenderer.invoke("get-gpu-info"),
  checkOllamaStatus: () => ipcRenderer.invoke("check-ollama-status"),

  // API Key Management
  setGeminiApiKey: (apiKey: string) => ipcRenderer.invoke("set-gemini-api-key", apiKey),
  setGroqApiKey: (apiKey: string) => ipcRenderer.invoke("set-groq-api-key", apiKey),
  setOpenaiApiKey: (apiKey: string) => ipcRenderer.invoke("set-openai-api-key", apiKey),
  setClaudeApiKey: (apiKey: string) => ipcRenderer.invoke("set-claude-api-key", apiKey),
  setNvidiaApiKey: (apiKey: string) => ipcRenderer.invoke("set-nvidia-api-key", apiKey),
  setDeepseekApiKey: (apiKey: string) => ipcRenderer.invoke("set-deepseek-api-key", apiKey),
  getStoredCredentials: () => ipcRenderer.invoke("get-stored-credentials"),
  getOllamaModelCatalog: () => ipcRenderer.invoke("get-ollama-model-catalog"),
  getAvailableOpenrouterModels: () => ipcRenderer.invoke("get-available-openrouter-models"),

  // Context Management
  saveResumeText: (text: string) => ipcRenderer.invoke('save-resume-text', text),
  saveJDText: (text: string) => ipcRenderer.invoke('save-jd-text', text),
  uploadResume: (filePath: string) => ipcRenderer.invoke('upload-resume', filePath),
  uploadJD: (filePath: string) => ipcRenderer.invoke('upload-jd', filePath),
  getContextDocuments: () => ipcRenderer.invoke('get-context-documents'),
  clearResume: () => ipcRenderer.invoke('clear-resume'),
  clearJD: () => ipcRenderer.invoke('clear-jd'),
  getUserProfile: () => ipcRenderer.invoke('get-user-profile'),
  saveUserProfile: (profile: UserProfileRecord) => ipcRenderer.invoke('save-user-profile', profile),

  // STT Provider Management
  setSttProvider: (provider: 'groq' | 'openai' | 'deepgram' | 'elevenlabs' | 'azure' | 'ibmwatson' | 'local-native') => ipcRenderer.invoke("set-stt-provider", provider),
  getSttProvider: () => ipcRenderer.invoke("get-stt-provider"),

  // Security
  getAirGapMode: () => ipcRenderer.invoke("get-air-gap-mode"),
  setAirGapMode: (enabled: boolean) => ipcRenderer.invoke("set-air-gap-mode", enabled),
  getFullPrivacyStatus: () => ipcRenderer.invoke("get-full-privacy-status"),
  getLiveCrossMeetingMemory: () => ipcRenderer.invoke("get-live-cross-meeting-memory"),
  setLiveCrossMeetingMemory: (enabled: boolean) => ipcRenderer.invoke("set-live-cross-meeting-memory", enabled),

  // Local Native STT setup
  listLocalSttModels: () => ipcRenderer.invoke("list-local-stt-models"),
  downloadLocalSttModel: (modelId: string, source?: { url?: string; mirrorBaseUrl?: string }) => ipcRenderer.invoke("download-local-stt-model", modelId, source),
  cancelLocalSttModelDownload: (modelId: string) => ipcRenderer.invoke("cancel-local-stt-model-download", modelId),
  deleteLocalSttModel: (modelId: string) => ipcRenderer.invoke("delete-local-stt-model", modelId),
  getLocalSttModelStatus: () => ipcRenderer.invoke("get-local-stt-model-status"),
  setLocalSttModel: (modelId: string) => ipcRenderer.invoke("set-local-stt-model", modelId),
  getAvailableSttAccelerators: () => ipcRenderer.invoke("get-available-stt-accelerators"),
  setSttAccelerator: (settings: { whisper?: string; ort?: string; gpuDevice?: number }) => ipcRenderer.invoke("set-stt-accelerator", settings),
  benchmarkLocalSttModels: (modelIds?: string[]) => ipcRenderer.invoke("benchmark-local-stt-models", modelIds),
  setGroqSttApiKey: (apiKey: string) => ipcRenderer.invoke("set-groq-stt-api-key", apiKey),
  onLocalSttModelStatus: (callback: (status: LocalSttStatus) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, status: LocalSttStatus) => callback(status);
    ipcRenderer.on('local-stt-model-status', handler);
    return () => { ipcRenderer.removeListener('local-stt-model-status', handler); };
  },

  // Customizable Prompts
  getCustomPrompts: () => ipcRenderer.invoke("get-custom-prompts"),
  setCustomPrompt: (type: 'interview' | 'meeting', prompt: string) => ipcRenderer.invoke("set-custom-prompt", type, prompt),
  getDefaultPrompts: () => ipcRenderer.invoke("get-default-prompts"),
  getMeetingMode: () => ipcRenderer.invoke("get-meeting-mode"),
  setMeetingMode: (isMeeting: boolean) => ipcRenderer.invoke("set-meeting-mode", isMeeting),

  saveProjectText: (text: string) => ipcRenderer.invoke('save-project-text', text),
  saveAgendaText: (text: string) => ipcRenderer.invoke('save-agenda-text', text),
  uploadProject: (filePath: string) => ipcRenderer.invoke('upload-project', filePath),
  uploadAgenda: (filePath: string) => ipcRenderer.invoke('upload-agenda', filePath),
  clearProject: () => ipcRenderer.invoke('clear-project'),
  clearAgenda: () => ipcRenderer.invoke('clear-agenda'),

  setOpenAiSttApiKey: (apiKey: string) => ipcRenderer.invoke("set-openai-stt-api-key", apiKey),
  setDeepgramApiKey: (apiKey: string) => ipcRenderer.invoke("set-deepgram-api-key", apiKey),
  setElevenLabsApiKey: (apiKey: string) => ipcRenderer.invoke("set-elevenlabs-api-key", apiKey),
  setAzureApiKey: (apiKey: string) => ipcRenderer.invoke("set-azure-api-key", apiKey),
  setAzureRegion: (region: string) => ipcRenderer.invoke("set-azure-region", region),
  setIbmWatsonApiKey: (apiKey: string) => ipcRenderer.invoke("set-ibmwatson-api-key", apiKey),
  setGroqSttModel: (model: string) => ipcRenderer.invoke("set-groq-stt-model", model),
  getLocalSttChunkInterval: () => ipcRenderer.invoke("get-local-stt-chunk-interval"),
  setLocalSttChunkInterval: (intervalMs: number) => ipcRenderer.invoke("set-local-stt-chunk-interval", intervalMs),
  getEmailAuthStatus: () => ipcRenderer.invoke("get-email-auth-status"),
  sendEmailVerificationOtp: (email: string) => ipcRenderer.invoke("send-email-verification-otp", email),
  verifyEmailVerificationOtp: (email: string, token: string) => ipcRenderer.invoke("verify-email-verification-otp", email, token),
  clearEmailAuthSession: () => ipcRenderer.invoke("clear-email-auth-session"),
  getAuthState: () => ipcRenderer.invoke("auth-get-state"),
  authSignUp: (email: string, password: string, fullName: string) => ipcRenderer.invoke("auth-sign-up", email, password, fullName),
  authSignIn: (email: string, password: string) => ipcRenderer.invoke("auth-sign-in", email, password),
  authResendConfirmation: (email: string) => ipcRenderer.invoke("auth-resend-confirmation", email),
  authSendOtp: (email: string) => ipcRenderer.invoke("auth-send-otp", email),
  authVerifyOtp: (email: string, token: string, type: 'email' | 'signup' = 'email') => ipcRenderer.invoke("auth-verify-otp", email, token, type),
  authSignOut: () => ipcRenderer.invoke("auth-sign-out"),
  onAuthStateChanged: (callback: (state: AuthState) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, state: AuthState) => callback(state)
    ipcRenderer.on("auth-state-changed", subscription)
    return () => {
      ipcRenderer.removeListener("auth-state-changed", subscription)
    }
  },
  getAccessState: () => ipcRenderer.invoke("get-license-status"),
  refreshAccessState: () => ipcRenderer.invoke("refresh-license"),
  openCheckoutUrl: () => ipcRenderer.invoke("open-checkout-url"),
  redeemLicenseCode: (code: string) => ipcRenderer.invoke("redeem-license-code", code),
  onAccessStateChanged: (callback: (state: AppAccessState) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, state: AppAccessState) => callback(state)
    ipcRenderer.on("access-state-changed", subscription)
    return () => {
      ipcRenderer.removeListener("access-state-changed", subscription)
    }
  },
  testSttConnection: (provider: 'groq' | 'openai' | 'deepgram' | 'elevenlabs' | 'azure' | 'ibmwatson', apiKey: string, region?: string) => ipcRenderer.invoke("test-stt-connection", provider, apiKey, region),

  // Native Audio Status
  getNativeAudioStatus: () => ipcRenderer.invoke("native-audio-status"),

  // Session Reset
  onSessionReset: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on("session-reset", subscription)
    return () => {
      ipcRenderer.removeListener("session-reset", subscription)
    }
  },

  // Audio Capture Fallback
  onAudioCaptureFallback: (callback: (data: { reason: string; source?: 'microphone' | 'system' | 'both'; mode?: string }) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, data: { reason: string; source?: 'microphone' | 'system' | 'both'; mode?: string }) => callback(data)
    ipcRenderer.on("audio-capture-fallback", subscription)
    return () => {
      ipcRenderer.removeListener("audio-capture-fallback", subscription)
    }
  },
  onStopAudioCaptureFallback: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on("stop-audio-capture-fallback", subscription)
    return () => {
      ipcRenderer.removeListener("stop-audio-capture-fallback", subscription)
    }
  },
  onMeetingAudioHealth: (callback: (health: MeetingAudioHealth) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, health: MeetingAudioHealth) => callback(health)
    ipcRenderer.on("meeting-audio-health", subscription)
    return () => {
      ipcRenderer.removeListener("meeting-audio-health", subscription)
    }
  },

  // Raw Audio for WebAudio fallback
  sendRawAudio: (frame: RawAudioFrame) => {
    return ipcRenderer.invoke("raw-audio-frame", frame)
  },
  reportAudioFallbackIssue: (source: 'microphone' | 'system', message: string) =>
    ipcRenderer.invoke("report-audio-fallback-issue", source, message),

  // Intelligence Streaming Token Events
  onIntelligenceSuggestedAnswerToken: (callback: (data: AnswerStreamEvent) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, data: AnswerStreamEvent) => callback(data)
    ipcRenderer.on("intelligence-suggested-answer-token", subscription)
    return () => {
      ipcRenderer.removeListener("intelligence-suggested-answer-token", subscription)
    }
  },
  onIntelligenceRefinedAnswerToken: (callback: (data: { token: string; intent: string }) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, data: { token: string; intent: string }) => callback(data)
    ipcRenderer.on("intelligence-refined-answer-token", subscription)
    return () => {
      ipcRenderer.removeListener("intelligence-refined-answer-token", subscription)
    }
  },
  onIntelligenceRecapToken: (callback: (data: { token: string }) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, data: { token: string }) => callback(data)
    ipcRenderer.on("intelligence-recap-token", subscription)
    return () => {
      ipcRenderer.removeListener("intelligence-recap-token", subscription)
    }
  },
  onIntelligenceFollowUpQuestionsToken: (callback: (data: { token: string }) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, data: { token: string }) => callback(data)
    ipcRenderer.on("intelligence-follow-up-questions-token", subscription)
    return () => {
      ipcRenderer.removeListener("intelligence-follow-up-questions-token", subscription)
    }
  },
  onIntelligenceFollowUpQuestionsUpdate: (callback: (data: { questions: string }) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, data: { questions: string }) => callback(data)
    ipcRenderer.on("intelligence-follow-up-questions-update", subscription)
    return () => {
      ipcRenderer.removeListener("intelligence-follow-up-questions-update", subscription)
    }
  },

  // Native Audio Service Events
  onNativeAudioTranscript: (callback: (transcript: TranscriptEvent) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, data: TranscriptEvent) => callback(data)
    ipcRenderer.on("native-audio-transcript", subscription)
    return () => {
      ipcRenderer.removeListener("native-audio-transcript", subscription)
    }
  },
  onNativeAudioSuggestion: (callback: (suggestion: { context: string; lastQuestion: string; confidence: number }) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, data: { context: string; lastQuestion: string; confidence: number }) => callback(data)
    ipcRenderer.on("native-audio-suggestion", subscription)
    return () => {
      ipcRenderer.removeListener("native-audio-suggestion", subscription)
    }
  },
  onNativeAudioConnected: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on("native-audio-connected", subscription)
    return () => {
      ipcRenderer.removeListener("native-audio-connected", subscription)
    }
  },
  onNativeAudioDisconnected: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on("native-audio-disconnected", subscription)
    return () => {
      ipcRenderer.removeListener("native-audio-disconnected", subscription)
    }
  },
  onSuggestionGenerated: (callback: (data: { question: string; suggestion: string; confidence: number }) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, data: { question: string; suggestion: string; confidence: number }) => callback(data)
    ipcRenderer.on("suggestion-generated", subscription)
    return () => {
      ipcRenderer.removeListener("suggestion-generated", subscription)
    }
  },
  onSuggestionProcessingStart: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on("suggestion-processing-start", subscription)
    return () => {
      ipcRenderer.removeListener("suggestion-processing-start", subscription)
    }
  },
  onSuggestionError: (callback: (error: { error: string }) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, data: { error: string }) => callback(data)
    ipcRenderer.on("suggestion-error", subscription)
    return () => {
      ipcRenderer.removeListener("suggestion-error", subscription)
    }
  },
  generateSuggestion: (context: string, lastQuestion: string) =>
    ipcRenderer.invoke("generate-suggestion", context, lastQuestion),

  getInputDevices: () => ipcRenderer.invoke("get-input-devices"),
  getOutputDevices: () => ipcRenderer.invoke("get-output-devices"),
  startAudioTest: (deviceId?: string) => ipcRenderer.invoke("start-audio-test", deviceId),
  stopAudioTest: () => ipcRenderer.invoke("stop-audio-test"),
  onAudioLevel: (callback: (level: number) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, level: number) => callback(level);
    ipcRenderer.on('audio-level', handler);
    return () => { ipcRenderer.removeListener('audio-level', handler); };
  },
  setRecognitionLanguage: (key: string) => ipcRenderer.invoke("set-recognition-language", key),
  getDiarizationModelStatus: () => ipcRenderer.invoke("get-diarization-model-status"),
  downloadDiarizationModel: () => ipcRenderer.invoke("download-diarization-model"),
  cancelDiarizationModelDownload: () => ipcRenderer.invoke("cancel-diarization-model-download"),
  deleteDiarizationModel: () => ipcRenderer.invoke("delete-diarization-model"),
  getVoiceEnrollmentProfile: () => ipcRenderer.invoke("get-voice-enrollment-profile"),
  captureVoiceEnrollmentSample: (deviceId?: string, durationMs?: number) =>
    ipcRenderer.invoke("capture-voice-enrollment-sample", deviceId, durationMs),
  completeVoiceEnrollment: (name?: string) => ipcRenderer.invoke("complete-voice-enrollment", name),
  resetVoiceEnrollment: () => ipcRenderer.invoke("reset-voice-enrollment"),
  getMeetingAudioHealth: () => ipcRenderer.invoke("get-meeting-audio-health"),
  prewarmMeetingPipeline: () => ipcRenderer.invoke("prewarm-meeting-pipeline"),

  // Intelligence Mode IPC
  generateAssist: () => ipcRenderer.invoke("generate-assist"),
  generateWhatToSay: (request: AnswerRequest) => ipcRenderer.invoke("generate-what-to-say", request),
  generateFollowUp: (intent: string, userRequest?: string, imagePath?: string) => ipcRenderer.invoke("generate-follow-up", intent, userRequest, imagePath),
  generateFollowUpQuestions: (imagePath?: string) => ipcRenderer.invoke("generate-follow-up-questions", imagePath),
  generateRecap: () => ipcRenderer.invoke("generate-recap"),
  submitManualQuestion: (question: string) => ipcRenderer.invoke("submit-manual-question", question),
  getIntelligenceContext: () => ipcRenderer.invoke("get-intelligence-context"),
  resetIntelligence: () => ipcRenderer.invoke("reset-intelligence"),

  // Meeting Lifecycle
  startMeeting: (metadata?: MeetingStartMetadata) => ipcRenderer.invoke("start-meeting", metadata),
  endMeeting: () => ipcRenderer.invoke("end-meeting"),
  getRecentMeetings: () => ipcRenderer.invoke("get-recent-meetings"),
  getMeetingDetails: (id: string) => ipcRenderer.invoke("get-meeting-details", id),
  regenerateMeetingSummary: (id: string, options?: RegenerateMeetingSummaryOptions) => ipcRenderer.invoke("regenerate-meeting-summary", id, options),
  updateMeetingTitle: (id: string, title: string) => ipcRenderer.invoke("update-meeting-title", { id, title }),
  updateMeetingSummary: (id: string, updates: MeetingSummaryUpdates) => ipcRenderer.invoke("update-meeting-summary", { id, updates }),
  updateMeetingUserNotes: (id: string, userNotes: string) => ipcRenderer.invoke("update-meeting-user-notes", { id, userNotes }),
  setActiveSessionNotes: (notes: string) => ipcRenderer.invoke("set-active-session-notes", notes),
  getActiveSessionNotes: () => ipcRenderer.invoke("get-active-session-notes"),
  setActiveSessionTemplate: (templateId: MeetingSummaryTemplateId | null) => ipcRenderer.invoke("set-active-session-template", templateId),
  getActiveSessionTemplate: () => ipcRenderer.invoke("get-active-session-template"),
  exportMeetingMarkdown: (filename: string, content: string) => ipcRenderer.invoke("export-meeting-markdown", { filename, content }),
  onMeetingsUpdated: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on("meetings-updated", subscription)
    return () => {
      ipcRenderer.removeListener("meetings-updated", subscription)
    }
  },
  onMeetingStartRequested: (callback: (metadata: MeetingStartMetadata) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, metadata: MeetingStartMetadata) => callback(metadata)
    ipcRenderer.on("meeting-start-requested", subscription)
    return () => {
      ipcRenderer.removeListener("meeting-start-requested", subscription)
    }
  },
  takePendingMeetingStartRequest: () => ipcRenderer.invoke("take-pending-meeting-start-request"),
  getGlobalStats: () => ipcRenderer.invoke("get-global-stats"),
  deleteMeeting: (id: string) => ipcRenderer.invoke("delete-meeting", id),
  setWindowMode: (mode: 'launcher' | 'overlay') => ipcRenderer.invoke("set-window-mode", mode),

  // Intelligence Mode Events
  onIntelligenceAssistUpdate: (callback: (data: { insight: string }) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, data: { insight: string }) => callback(data)
    ipcRenderer.on("intelligence-assist-update", subscription)
    return () => {
      ipcRenderer.removeListener("intelligence-assist-update", subscription)
    }
  },
  onIntelligenceSuggestedAnswer: (callback: (data: AnswerStreamEvent) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, data: AnswerStreamEvent) => callback(data)
    ipcRenderer.on("intelligence-suggested-answer", subscription)
    return () => {
      ipcRenderer.removeListener("intelligence-suggested-answer", subscription)
    }
  },
  onIntelligenceRefinedAnswer: (callback: (data: { answer: string; intent: string }) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, data: { answer: string; intent: string }) => callback(data)
    ipcRenderer.on("intelligence-refined-answer", subscription)
    return () => {
      ipcRenderer.removeListener("intelligence-refined-answer", subscription)
    }
  },
  onIntelligenceRecap: (callback: (data: { summary: string }) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, data: { summary: string }) => callback(data)
    ipcRenderer.on("intelligence-recap", subscription)
    return () => {
      ipcRenderer.removeListener("intelligence-recap", subscription)
    }
  },
  onIntelligenceManualStarted: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on("intelligence-manual-started", subscription)
    return () => {
      ipcRenderer.removeListener("intelligence-manual-started", subscription)
    }
  },
  onIntelligenceManualResult: (callback: (data: { answer: string; question: string }) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, data: { answer: string; question: string }) => callback(data)
    ipcRenderer.on("intelligence-manual-result", subscription)
    return () => {
      ipcRenderer.removeListener("intelligence-manual-result", subscription)
    }
  },
  onIntelligenceModeChanged: (callback: (data: { mode: string }) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, data: { mode: string }) => callback(data)
    ipcRenderer.on("intelligence-mode-changed", subscription)
    return () => {
      ipcRenderer.removeListener("intelligence-mode-changed", subscription)
    }
  },
  onIntelligenceError: (callback: (data: { error: string; mode: string }) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, data: { error: string; mode: string }) => callback(data)
    ipcRenderer.on("intelligence-error", subscription)
    return () => {
      ipcRenderer.removeListener("intelligence-error", subscription)
    }
  },

  invoke: <TResult = unknown>(channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args) as Promise<TResult>,
  showWindow: () => ipcRenderer.invoke("show-window"),
  hideWindow: () => ipcRenderer.invoke("hide-window"),
  minimizeCurrentWindow: () => ipcRenderer.invoke("minimize-current-window"),
  onToggleExpand: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on("toggle-expand", subscription)
    return () => {
      ipcRenderer.removeListener("toggle-expand", subscription)
    }
  },
  onQuickAnswer: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on("quick-answer", subscription)
    return () => {
      ipcRenderer.removeListener("quick-answer", subscription)
    }
  },
  toggleAdvancedSettings: () => ipcRenderer.invoke("toggle-advanced-settings"),

  // Streaming listeners
  streamGeminiChat: (message: string, imagePath?: string, context?: string, options?: { skipSystemPrompt?: boolean }, imagePaths?: string[]) => ipcRenderer.invoke("gemini-chat-stream", message, imagePath, context, options, imagePaths),
  onGeminiStreamToken: (callback: (token: string) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, token: string) => callback(token)
    ipcRenderer.on("gemini-stream-token", subscription)
    return () => {
      ipcRenderer.removeListener("gemini-stream-token", subscription)
    }
  },
  onGeminiStreamDone: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on("gemini-stream-done", subscription)
    return () => {
      ipcRenderer.removeListener("gemini-stream-done", subscription)
    }
  },
  onGeminiStreamError: (callback: (error: string) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, error: string) => callback(error)
    ipcRenderer.on("gemini-stream-error", subscription)
    return () => {
      ipcRenderer.removeListener("gemini-stream-error", subscription)
    }
  },
  on: <TArgs extends unknown[] = unknown[]>(channel: string, callback: (...args: TArgs) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, ...args: unknown[]) => callback(...(args as TArgs))
    ipcRenderer.on(channel, subscription)
    return () => {
      ipcRenderer.removeListener(channel, subscription)
    }
  },

  onUndetectableChanged: (callback: (state: boolean) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, state: boolean) => callback(state)
    ipcRenderer.on('undetectable-changed', subscription)
    return () => {
      ipcRenderer.removeListener('undetectable-changed', subscription)
    }
  },
  onAirGapChanged: (callback: (enabled: boolean) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, enabled: boolean) => callback(enabled)
    ipcRenderer.on('air-gap-changed', subscription)
    return () => {
      ipcRenderer.removeListener('air-gap-changed', subscription)
    }
  },
  onClickThroughChanged: (callback: (isClickThrough: boolean) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, isClickThrough: boolean) => callback(isClickThrough)
    ipcRenderer.on('click-through-changed', subscription)
    return () => {
      ipcRenderer.removeListener('click-through-changed', subscription)
    }
  },

  // Theme API
  getThemeMode: () => ipcRenderer.invoke('theme:get-mode'),
  setThemeMode: (mode: 'system' | 'light' | 'dark') => ipcRenderer.invoke('theme:set-mode', mode),
  onThemeChanged: (callback: (data: { mode: 'system' | 'light' | 'dark', resolved: 'light' | 'dark' }) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, data: { mode: 'system' | 'light' | 'dark', resolved: 'light' | 'dark' }) => callback(data)
    ipcRenderer.on('theme:changed', subscription)
    return () => {
      ipcRenderer.removeListener('theme:changed', subscription)
    }
  },

  // Calendar
  calendarConnect: () => ipcRenderer.invoke('calendar-connect'),
  calendarDisconnect: () => ipcRenderer.invoke('calendar-disconnect'),
  getCalendarStatus: () => ipcRenderer.invoke('get-calendar-status'),
  getUpcomingEvents: () => ipcRenderer.invoke('get-upcoming-events'),
  calendarRefresh: () => ipcRenderer.invoke('calendar-refresh'),

  // Auto-Update
  onUpdateAvailable: (callback: (info: AppUpdateInfo) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, info: AppUpdateInfo) => callback(info)
    ipcRenderer.on("update-available", subscription)
    return () => {
      ipcRenderer.removeListener("update-available", subscription)
    }
  },
  onUpdateDownloaded: (callback: (info: AppUpdateInfo) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, info: AppUpdateInfo) => callback(info)
    ipcRenderer.on("update-downloaded", subscription)
    return () => {
      ipcRenderer.removeListener("update-downloaded", subscription)
    }
  },
  onUpdateChecking: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on("update-checking", subscription)
    return () => {
      ipcRenderer.removeListener("update-checking", subscription)
    }
  },
  onUpdateNotAvailable: (callback: (info: AppUpdateInfo) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, info: AppUpdateInfo) => callback(info)
    ipcRenderer.on("update-not-available", subscription)
    return () => {
      ipcRenderer.removeListener("update-not-available", subscription)
    }
  },
  onUpdateError: (callback: (err: string) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, err: string) => callback(err)
    ipcRenderer.on("update-error", subscription)
    return () => {
      ipcRenderer.removeListener("update-error", subscription)
    }
  },
  onDownloadProgress: (callback: (progressObj: AppDownloadProgress) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, progressObj: AppDownloadProgress) => callback(progressObj)
    ipcRenderer.on("download-progress", subscription)
    return () => {
      ipcRenderer.removeListener("download-progress", subscription)
    }
  },
  restartAndInstall: () => ipcRenderer.invoke("quit-and-install-update"),
  checkForUpdates: () => ipcRenderer.invoke("check-for-updates"),
  downloadUpdate: () => ipcRenderer.invoke("download-update"),

  // RAG API
  ragQueryMeeting: (meetingId: string, query: string) => ipcRenderer.invoke('rag:query-meeting', { meetingId, query }),
  ragQueryGlobal: (query: string) => ipcRenderer.invoke('rag:query-global', { query }),
  ragCancelQuery: (options: { meetingId?: string; global?: boolean }) => ipcRenderer.invoke('rag:cancel-query', options),
  ragIsMeetingProcessed: (meetingId: string) => ipcRenderer.invoke('rag:is-meeting-processed', meetingId),
  ragGetQueueStatus: () => ipcRenderer.invoke('rag:get-queue-status'),
  ragRetryEmbeddings: () => ipcRenderer.invoke('rag:retry-embeddings'),
  onRAGStreamChunk: (callback: (data: { meetingId?: string; global?: boolean; chunk: string }) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, data: { meetingId?: string; global?: boolean; chunk: string }) => callback(data)
    ipcRenderer.on('rag:stream-chunk', subscription)
    return () => {
      ipcRenderer.removeListener('rag:stream-chunk', subscription)
    }
  },
  onRAGStreamComplete: (callback: (data: { meetingId?: string; global?: boolean }) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, data: { meetingId?: string; global?: boolean }) => callback(data)
    ipcRenderer.on('rag:stream-complete', subscription)
    return () => {
      ipcRenderer.removeListener('rag:stream-complete', subscription)
    }
  },
  onRAGStreamError: (callback: (data: { meetingId?: string; global?: boolean; error: string }) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: { meetingId?: string; global?: boolean; error: string }) => callback(data)
    ipcRenderer.on('rag:stream-error', handler)
    return () => {
      ipcRenderer.removeListener('rag:stream-error', handler)
    }
  },

  // Remote Display
  getRemoteDisplayUrl: () => ipcRenderer.invoke("get-remote-display-url"),
  restartRemoteServer: () => ipcRenderer.invoke("restart-remote-server"),
  getRemoteDisplayPin: () => ipcRenderer.invoke("get-remote-display-pin"),
  setRemoteDisplayPin: (pin: string) => ipcRenderer.invoke("set-remote-display-pin", pin),
  getRemoteDisplayPort: () => ipcRenderer.invoke("get-remote-display-port"),
  setRemoteDisplayPort: (port: number) => ipcRenderer.invoke("set-remote-display-port", port),
  getRemoteDisplayEnabled: () => ipcRenderer.invoke("get-remote-display-enabled"),
  setRemoteDisplayEnabled: (enabled: boolean) => ipcRenderer.invoke("set-remote-display-enabled", enabled),

  // Telemetry
  getTelemetrySettings: () => ipcRenderer.invoke("get-telemetry-settings"),
  setTelemetrySettings: (enabled: boolean) => ipcRenderer.invoke("set-telemetry-settings", enabled),
  setTelemetryEnabled: (enabled: boolean) => ipcRenderer.invoke("set-telemetry-settings", enabled),
  onTelemetrySettingsChanged: (callback: (settings: { enabled: boolean }) => void) => {
    const subscription = (_: Electron.IpcRendererEvent, settings: { enabled: boolean }) => callback(settings)
    ipcRenderer.on("telemetry-settings-changed", subscription)
    return () => {
      ipcRenderer.removeListener("telemetry-settings-changed", subscription)
    }
  },
  getPromptSettings: () => ipcRenderer.invoke("get-prompt-settings"),
  updatePromptSettings: (mode: string, patch: PromptSettingsPatch) => ipcRenderer.invoke("update-prompt-settings", mode, patch),
  getDefaultPromptTemplates: () => ipcRenderer.invoke("get-default-prompt-templates"),
  updateGlobalInstructions: (sessionMode: 'interview' | 'meeting', instructions: string) => ipcRenderer.invoke("update-global-instructions", sessionMode, instructions),
  getGlobalInstructions: () => ipcRenderer.invoke("get-global-instructions"),
  getDefaultGlobalInstructions: () => ipcRenderer.invoke("get-default-global-instructions"),
})
