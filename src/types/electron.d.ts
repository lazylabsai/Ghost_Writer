import type {
  AnswerRequest,
  AnswerStreamEvent,
  MeetingAudioHealth,
  MeetingStartMetadata,
  RawAudioFrame,
  RawAudioFrameAcknowledgement,
  TranscriptEvent,
  VoiceEnrollmentProfile,
} from '../../shared/meetingTypes';
import type { AppSettings, AppSettingsPatch } from '../../shared/appSettings';
import type { MeetingSummaryTemplateId } from '../../shared/meetingTemplates';
import type {
  AppAccessState,
  AppDownloadProgress,
  AppUpdateInfo,
  AuthActionResult,
  AuthState,
  AvailableLocalSttAccelerators,
  CustomProviderConfig,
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
} from '../../shared/ipcTypes';

export type { OllamaModelCatalogEntry };

export interface ElectronAPI {
  getAppSettings: () => Promise<AppSettings>;
  updateAppSettings: (patch: AppSettingsPatch) => Promise<AppSettings>;
  migrateRendererSettings: (patch: AppSettingsPatch) => Promise<AppSettings>;
  onAppSettingsChanged: (callback: (settings: AppSettings) => void) => () => void;
  updateContentDimensions: (dimensions: {
    width: number;
    height: number;
  }) => Promise<void>;
  onToggleExpand: (callback: () => void) => () => void;
  onQuickAnswer: (callback: () => void) => () => void;
  getScreenshots: () => Promise<Array<{ path: string; preview: string }>>;
  getImagePreview: (path: string) => Promise<string>;
  deleteScreenshot: (path: string) => Promise<IpcActionResult>;
  onScreenshotTaking: (callback: () => void) => () => void;
  onScreenshotTaken: (callback: (data: { path: string; preview: string }) => void) => () => void;
  onScreenshotAttached: (callback: (data: { path: string; preview: string }) => void) => () => void;
  onSolutionsReady: (callback: (solutions: string) => void) => () => void;
  onResetView: (callback: () => void) => () => void;
  onSolutionStart: (callback: () => void) => () => void;
  onDebugStart: (callback: () => void) => () => void;
  onDebugSuccess: (callback: (data: DebugSuccessPayload) => void) => () => void;
  onSolutionError: (callback: (error: string) => void) => () => void;
  onProcessingNoScreenshots: (callback: () => void) => () => void;
  onProblemExtracted: (callback: (data: ProblemStatementData) => void) => () => void;
  onSolutionSuccess: (callback: (data: SolutionSuccessPayload) => void) => () => void;
  onUnauthorized: (callback: () => void) => () => void;
  onDebugError: (callback: (error: string) => void) => () => void;
  takeScreenshot: () => Promise<void>;
  moveWindowLeft: () => Promise<void>;
  moveWindowRight: () => Promise<void>;
  moveWindowUp: () => Promise<void>;
  moveWindowDown: () => Promise<void>;

  quitApp: () => Promise<void>;
  toggleWindow: () => Promise<void>;
  showWindow: () => Promise<void>;
  hideWindow: () => Promise<void>;
  minimizeCurrentWindow: () => Promise<void>;
  openExternal: (url: string) => Promise<void>;
  setUndetectable: (state: boolean) => Promise<IpcActionResult>;
  getUndetectable: () => Promise<boolean>;
  setDisguise: (mode: 'terminal' | 'settings' | 'activity' | 'none') => Promise<IpcActionResult>;
  onDisguiseChanged: (callback: (mode: 'terminal' | 'settings' | 'activity' | 'none') => void) => () => void;
  // Window Management & State
  setOpenAtLogin: (open: boolean) => Promise<IpcActionResult>;
  getOpenAtLogin: () => Promise<boolean>;
  onSettingsVisibilityChange: (callback: (isVisible: boolean) => void) => () => void;
  toggleSettingsWindow: (coords?: { x: number; y: number }) => Promise<void>;
  closeSettingsWindow: () => Promise<void>;
  toggleAdvancedSettings: () => Promise<void>;
  closeAdvancedSettings: () => Promise<void>;
  getActiveShortcut: () => Promise<string>;

  // LLM Model Management
  getCurrentLlmConfig: () => Promise<{ provider: string; model: string; isOllama: boolean }>;
  getAvailableOllamaModels: () => Promise<string[]>;
  switchToOllama: (model?: string, url?: string) => Promise<IpcActionResult>;
  switchToGemini: (apiKey?: string, modelId?: string) => Promise<IpcActionResult>;
  testLlmConnection: (provider?: string, apiKey?: string) => Promise<IpcActionResult>;
  selectServiceAccount: () => Promise<{ success: boolean; path?: string; cancelled?: boolean; error?: string }>;
  getGpuInfo: () => Promise<{ success: boolean; info?: GpuHardwareInfo; error?: string }>;
  checkOllamaStatus: () => Promise<OllamaStatusResult>;

  // API Key Management
  setGeminiApiKey: (apiKey: string) => Promise<IpcActionResult>;
  setGroqApiKey: (apiKey: string) => Promise<IpcActionResult>;
  setOpenaiApiKey: (apiKey: string) => Promise<IpcActionResult>;
  setClaudeApiKey: (apiKey: string) => Promise<IpcActionResult>;
  setNvidiaApiKey: (apiKey: string) => Promise<IpcActionResult>;
  setDeepseekApiKey: (apiKey: string) => Promise<IpcActionResult>;
  getStoredCredentials: () => Promise<StoredCredentialsSummary>;

  // Native Audio Service Events
  onNativeAudioTranscript: (callback: (transcript: TranscriptEvent) => void) => () => void;
  onNativeAudioSuggestion: (callback: (suggestion: { context: string; lastQuestion: string; confidence: number }) => void) => () => void;
  onNativeAudioConnected: (callback: () => void) => () => void;
  onNativeAudioDisconnected: (callback: () => void) => () => void;
  onSuggestionGenerated: (callback: (data: { question: string; suggestion: string; confidence: number }) => void) => () => void;
  onSuggestionProcessingStart: (callback: () => void) => () => void;
  onSuggestionError: (callback: (error: { error: string }) => void) => () => void;
  generateSuggestion: (context: string, lastQuestion: string) => Promise<{ suggestion: string }>;
  getInputDevices: () => Promise<Array<{ id: string; name: string }>>;
  getOutputDevices: () => Promise<Array<{ id: string; name: string }>>;
  setRecognitionLanguage: (key: string) => Promise<IpcActionResult>;
  getRecognitionLanguages: () => Promise<Record<string, RecognitionLanguageOption>>;
  setGroqSttApiKey: (apiKey: string) => Promise<IpcActionResult>;
  setOpenAiSttApiKey: (apiKey: string) => Promise<IpcActionResult>;
  setDeepgramApiKey: (apiKey: string) => Promise<IpcActionResult>;
  setElevenLabsApiKey: (apiKey: string) => Promise<IpcActionResult>;
  setAzureApiKey: (apiKey: string) => Promise<IpcActionResult>;
  setAzureRegion: (region: string) => Promise<IpcActionResult>;
  setIbmWatsonApiKey: (apiKey: string) => Promise<IpcActionResult>;
  setGroqSttModel: (model: string) => Promise<IpcActionResult>;
  testSttConnection: (
    provider: 'groq' | 'openai' | 'deepgram' | 'elevenlabs' | 'azure' | 'ibmwatson',
    apiKey: string,
    region?: string,
  ) => Promise<IpcActionResult>;

  getNativeAudioStatus: () => Promise<{ connected: boolean }>;
  listLocalSttModels: () => Promise<LocalSttModelStatus[]>;
  downloadLocalSttModel: (modelId: string, source?: { url?: string; mirrorBaseUrl?: string }) => Promise<{ success: boolean; status?: LocalSttModelStatus; error?: string }>;
  cancelLocalSttModelDownload: (modelId: string) => Promise<{ success: boolean; status?: LocalSttModelStatus; error?: string }>;
  deleteLocalSttModel: (modelId: string) => Promise<{ success: boolean; status?: LocalSttModelStatus; error?: string }>;
  getLocalSttModelStatus: () => Promise<LocalSttStatus>;
  setLocalSttModel: (modelId: string) => Promise<{ success: boolean; status?: LocalSttModelStatus; error?: string }>;
  getAvailableSttAccelerators: () => Promise<AvailableLocalSttAccelerators>;
  setSttAccelerator: (settings: { whisper?: string; ort?: string; gpuDevice?: number }) => Promise<IpcActionResult>;
  benchmarkLocalSttModels: (modelIds?: string[]) => Promise<{ success: boolean; results?: Record<string, LocalSttBenchmarkResult>; error?: string }>;
  onLocalSttModelStatus: (callback: (status: LocalSttStatus) => void) => () => void;
  getLocalSttChunkInterval: () => Promise<{ intervalMs: number; minMs: number; maxMs: number; defaultMs: number }>;
  setLocalSttChunkInterval: (intervalMs: number) => Promise<{ success: boolean; intervalMs: number; error?: string }>;
  getDiarizationModelStatus: () => Promise<DiarizationModelStatus>;
  downloadDiarizationModel: () => Promise<{ success: boolean; status?: DiarizationModelStatus; error?: string }>;
  cancelDiarizationModelDownload: () => Promise<{ success: boolean; status?: DiarizationModelStatus; error?: string }>;
  deleteDiarizationModel: () => Promise<{ success: boolean; status?: DiarizationModelStatus; error?: string }>;
  getVoiceEnrollmentProfile: () => Promise<VoiceEnrollmentProfile | null>;
  captureVoiceEnrollmentSample: (deviceId?: string, durationMs?: number) => Promise<{
    success: boolean;
    sampleCount?: number;
    durationMs?: number;
    quality?: { durationMs: number; speechDurationMs: number; rms: number; clippingRatio: number; snrDb: number; silencePercentage: number };
    error?: string;
  }>;
  completeVoiceEnrollment: (name?: string) => Promise<{ success: boolean; profile?: VoiceEnrollmentProfile; error?: string }>;
  resetVoiceEnrollment: () => Promise<IpcActionResult>;
  getMeetingAudioHealth: () => Promise<MeetingAudioHealth>;
  getEmailAuthStatus: () => Promise<EmailAuthStatus>;
  sendEmailVerificationOtp: (email: string) => Promise<IpcActionResult>;
  verifyEmailVerificationOtp: (email: string, token: string) => Promise<{ success: boolean; error?: string; status?: EmailAuthStatus }>;
  clearEmailAuthSession: () => Promise<IpcActionResult>;
  getAuthState: () => Promise<AuthState>;
  authSignUp: (email: string, password: string, fullName: string) => Promise<AuthActionResult>;
  authSignIn: (email: string, password: string) => Promise<AuthActionResult>;
  authResendConfirmation: (email: string) => Promise<AuthActionResult>;
  authSendOtp: (email: string) => Promise<IpcActionResult>;
  authVerifyOtp: (email: string, token: string, type?: 'email' | 'signup') => Promise<{ success: boolean; error?: string; status?: EmailAuthStatus; authState?: AuthState }>;
  authSignOut: () => Promise<AuthActionResult>;
  onAuthStateChanged: (callback: (state: AuthState) => void) => () => void;
  getAccessState: () => Promise<AppAccessState>;
  refreshAccessState: () => Promise<AppAccessState>;
  openCheckoutUrl: () => Promise<IpcActionResult>;
  redeemLicenseCode: (code: string) => Promise<{ success: boolean; error?: string; accessState?: AppAccessState }>;
  onAccessStateChanged: (callback: (state: AppAccessState) => void) => () => void;

  // Audio Test
  startAudioTest: (deviceId?: string) => Promise<{ success: boolean }>;
  onAudioLevel: (callback: (level: number) => void) => () => void;
  stopAudioTest: () => Promise<{ success: boolean }>;

  // Intelligence Mode IPC
  generateAssist: () => Promise<{ insight: string | null }>;
  generateWhatToSay: (request: AnswerRequest) => Promise<AnswerStreamEvent>;
  generateFollowUp: (intent: string, userRequest?: string, imagePaths?: string[]) => Promise<{ refined: string | null; intent: string }>;
  generateFollowUpQuestions: (imagePath?: string) => Promise<{ questions: string | null }>;
  generateRecap: () => Promise<{ summary: string | null }>;
  submitManualQuestion: (question: string) => Promise<{ answer: string | null; question: string }>;
  getIntelligenceContext: () => Promise<{ context: string; lastAssistantMessage: string | null; activeMode: string }>;
  resetIntelligence: () => Promise<IpcActionResult>;
  onAudioCaptureFallback: (callback: (data: { reason: string; source?: 'microphone' | 'system' | 'both'; mode?: string; inputDeviceId?: string; inputDeviceName?: string }) => void) => () => void;
  onStopAudioCaptureFallback: (callback: () => void) => () => void;
  onMeetingAudioHealth: (callback: (health: MeetingAudioHealth) => void) => () => void;
  sendRawAudio: (frame: RawAudioFrame) => Promise<RawAudioFrameAcknowledgement>;
  reportAudioFallbackIssue: (source: 'microphone' | 'system', message: string) => Promise<void>;

  // Meeting Lifecycle
  startMeeting: (metadata?: MeetingStartMetadata) => Promise<IpcActionResult>;
  prewarmMeetingPipeline?: () => Promise<void>;
  endMeeting: () => Promise<IpcActionResult>;
  getRecentMeetings: () => Promise<MeetingRecord[]>;
  getMeetingDetails: (id: string) => Promise<MeetingRecord | null>;
  regenerateMeetingSummary: (id: string, options?: RegenerateMeetingSummaryOptions) => Promise<MeetingRecord | null>;
  updateMeetingTitle: (id: string, title: string) => Promise<boolean>;
  updateMeetingSummary: (id: string, updates: MeetingSummaryUpdates) => Promise<boolean>;
  updateMeetingUserNotes: (id: string, userNotes: string) => Promise<boolean>;
  setActiveSessionNotes: (notes: string) => Promise<IpcActionResult>;
  getActiveSessionNotes: () => Promise<string>;
  setActiveSessionTemplate: (templateId: MeetingSummaryTemplateId | null) => Promise<IpcActionResult>;
  getActiveSessionTemplate: () => Promise<MeetingSummaryTemplateId | null>;
  exportMeetingMarkdown: (filename: string, content: string) => Promise<{ success: boolean; filePath?: string; cancelled?: boolean; error?: string }>;
  deleteMeeting: (id: string) => Promise<boolean>;
  setWindowMode: (mode: 'launcher' | 'overlay') => Promise<void>;

  // Intelligence Mode Events
  onIntelligenceAssistUpdate: (callback: (data: { insight: string }) => void) => () => void;
  onIntelligenceSuggestedAnswerToken: (callback: (data: AnswerStreamEvent) => void) => () => void;
  onIntelligenceSuggestedAnswer: (callback: (data: AnswerStreamEvent) => void) => () => void;
  onIntelligenceRefinedAnswerToken: (callback: (data: { token: string; intent: string }) => void) => () => void;
  onIntelligenceRefinedAnswer: (callback: (data: { answer: string; intent: string }) => void) => () => void;
  onIntelligenceFollowUpQuestionsUpdate: (callback: (data: { questions: string }) => void) => () => void;
  onIntelligenceFollowUpQuestionsToken: (callback: (data: { token: string }) => void) => () => void;
  onIntelligenceRecap: (callback: (data: { summary: string }) => void) => () => void;
  onIntelligenceRecapToken: (callback: (data: { token: string }) => void) => () => void;
  onIntelligenceManualStarted: (callback: () => void) => () => void;
  onIntelligenceManualResult: (callback: (data: { answer: string; question: string }) => void) => () => void;
  onIntelligenceModeChanged: (callback: (data: { mode: string }) => void) => () => void;
  onIntelligenceError: (callback: (data: { error: string; mode: string }) => void) => () => void;
  // Session Management
  onSessionReset: (callback: () => void) => () => void;

  // Streaming listeners
  streamGeminiChat: (message: string, imagePath?: string, context?: string, options?: { skipSystemPrompt?: boolean }, imagePaths?: string[]) => Promise<void>;
  onGeminiStreamToken: (callback: (token: string) => void) => () => void;
  onGeminiStreamDone: (callback: () => void) => () => void;
  onGeminiStreamError: (callback: (error: string) => void) => () => void;
  on: <TArgs extends unknown[] = unknown[]>(channel: string, callback: (...args: TArgs) => void) => () => void;

  onUndetectableChanged: (callback: (state: boolean) => void) => () => void;
  onAirGapChanged: (callback: (enabled: boolean) => void) => () => void;

  onMeetingsUpdated: (callback: () => void) => () => void;
  onMeetingStartRequested: (callback: (metadata: MeetingStartMetadata) => void) => () => void;
  takePendingMeetingStartRequest: () => Promise<MeetingStartMetadata | null>;
  onClickThroughChanged: (callback: (isClickThrough: boolean) => void) => () => void;

  // Theme API
  getThemeMode: () => Promise<{ mode: 'system' | 'light' | 'dark'; resolved: 'light' | 'dark' }>;
  setThemeMode: (mode: 'system' | 'light' | 'dark') => Promise<void>;
  onThemeChanged: (callback: (data: { mode: 'system' | 'light' | 'dark'; resolved: 'light' | 'dark' }) => void) => () => void;

  // Calendar
  calendarConnect: () => Promise<IpcActionResult>;
  calendarDisconnect: () => Promise<IpcActionResult>;
  getCalendarStatus: () => Promise<{ connected: boolean; email?: string }>;
  getUpcomingEvents: () => Promise<Array<{ id: string; title: string; startTime: string; endTime: string; link?: string; source: 'google' }>>;
  calendarRefresh: () => Promise<IpcActionResult>;

  invoke: <TResult = unknown>(channel: string, ...args: unknown[]) => Promise<TResult>;

  // Auto-Update
  onUpdateAvailable: (callback: (info: AppUpdateInfo) => void) => () => void;
  onUpdateDownloaded: (callback: (info: AppUpdateInfo) => void) => () => void;
  onUpdateChecking: (callback: () => void) => () => void;
  onUpdateNotAvailable: (callback: (info: AppUpdateInfo) => void) => () => void;
  onUpdateError: (callback: (err: string) => void) => () => void;
  onDownloadProgress: (callback: (progressObj: AppDownloadProgress) => void) => () => void;
  restartAndInstall: () => Promise<void>;
  checkForUpdates: () => Promise<void>;
  downloadUpdate: () => Promise<void>;

  saveResumeText: (text: string) => Promise<IpcActionResult>;
  saveJDText: (text: string) => Promise<IpcActionResult>;
  uploadResume: (filePath: string) => Promise<{ success: boolean; text?: string; error?: string }>;
  uploadJD: (filePath: string) => Promise<{ success: boolean; text?: string; error?: string }>;
  saveProjectText: (text: string) => Promise<IpcActionResult>;
  saveAgendaText: (text: string) => Promise<IpcActionResult>;
  uploadProject: (filePath: string) => Promise<{ success: boolean; text?: string; error?: string }>;
  uploadAgenda: (filePath: string) => Promise<{ success: boolean; text?: string; error?: string }>;
  getContextDocuments: () => Promise<{ resumeText: string; jdText: string; projectText: string; agendaText: string; isMeetingMode: boolean }>;
  getUserProfile: () => Promise<UserProfileRecord | null>;
  saveUserProfile: (profile: UserProfileRecord) => Promise<UserProfileSaveResponse>;
  clearProject: () => Promise<{ success: boolean }>;
  clearAgenda: () => Promise<{ success: boolean }>;
  clearResume: () => Promise<{ success: boolean }>;
  clearJD: () => Promise<{ success: boolean }>;

  // RAG (Retrieval-Augmented Generation) API
  ragQueryMeeting: (meetingId: string, query: string) => Promise<{ success?: boolean; fallback?: boolean; error?: string }>;
  ragQueryGlobal: (query: string) => Promise<{ success?: boolean; fallback?: boolean; error?: string }>;
  ragCancelQuery: (options: { meetingId?: string; global?: boolean }) => Promise<{ success: boolean }>;
  ragIsMeetingProcessed: (meetingId: string) => Promise<boolean>;
  ragGetQueueStatus: () => Promise<{ pending: number; processing: number; completed: number; failed: number }>;
  ragRetryEmbeddings: () => Promise<{ success: boolean }>;
  onRAGStreamChunk: (callback: (data: { meetingId?: string; global?: boolean; chunk: string }) => void) => () => void;
  onRAGStreamComplete: (callback: (data: { meetingId?: string; global?: boolean }) => void) => () => void;
  onRAGStreamError: (callback: (data: { meetingId?: string; global?: boolean; error: string }) => void) => () => void;

  // STT Provider Management
  setSttProvider: (provider: 'groq' | 'openai' | 'deepgram' | 'elevenlabs' | 'azure' | 'ibmwatson' | 'local-native') => Promise<IpcActionResult>;
  getSttProvider: () => Promise<string>;
  getAirGapMode: () => Promise<boolean>;
  setAirGapMode: (enabled: boolean) => Promise<{ success: boolean; error?: string; status?: FullPrivacyStatus }>;
  getFullPrivacyStatus: () => Promise<FullPrivacyStatus>;
  getLiveCrossMeetingMemory: () => Promise<boolean>;
  setLiveCrossMeetingMemory: (enabled: boolean) => Promise<{ success: boolean; enabled?: boolean; error?: string }>;

  // Customizable Prompts
  getPromptSettings: () => Promise<PromptSettingsRecord>;
  updatePromptSettings: (mode: string, patch: PromptSettingsPatch) => Promise<IpcActionResult>;
  getOllamaModelCatalog: () => Promise<OllamaModelCatalogEntry[]>;
  getAvailableOpenrouterModels: () => Promise<OpenRouterModelEntry[]>;
  getDefaultPromptTemplates: () => Promise<PromptTemplateMap>;
  updateGlobalInstructions: (sessionMode: 'interview' | 'meeting', instructions: string) => Promise<IpcActionResult>;
  getGlobalInstructions: () => Promise<{ globalInterviewInstructions: string; globalMeetingInstructions: string }>;
  getDefaultGlobalInstructions: () => Promise<{ globalInterviewInstructions: string; globalMeetingInstructions: string }>;
  getCustomPrompts: () => Promise<{ interviewPrompt: string | null; meetingPrompt: string | null }>;
  setCustomPrompt: (type: 'interview' | 'meeting', prompt: string) => Promise<IpcActionResult>;
  getDefaultPrompts: () => Promise<{ interviewPrompt: string; meetingPrompt: string }>;
  getMeetingMode: () => Promise<boolean>;
  setMeetingMode: (isMeeting: boolean) => Promise<IpcActionResult>;
  getTelemetrySettings: () => Promise<{ enabled: boolean }>;
  setTelemetrySettings: (enabled: boolean) => Promise<IpcActionResult>;
  setTelemetryEnabled: (enabled: boolean) => Promise<IpcActionResult>;
  onTelemetrySettingsChanged: (callback: (data: { enabled: boolean }) => void) => () => void;

  // Remote Display
  getRemoteDisplayUrl: () => Promise<{ url: string; port: number; isActive: boolean }>;
  restartRemoteServer: () => Promise<{ success: boolean; url: string }>;
  getRemoteDisplayPin: () => Promise<string>;
  setRemoteDisplayPin: (pin: string) => Promise<IpcActionResult>;
  getRemoteDisplayPort: () => Promise<number>;
  setRemoteDisplayPort: (port: number) => Promise<IpcActionResult>;
  getRemoteDisplayEnabled: () => Promise<boolean>;
  setRemoteDisplayEnabled: (enabled: boolean) => Promise<{ success: boolean; enabled?: boolean; error?: string }>;
}

export type { CustomProviderConfig };

declare global {
  interface Window {
    electronAPI: ElectronAPI;
  }
}
