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

export interface OllamaModelCatalogEntry {
  name: string;
  description?: string;
  size?: string;
  family?: string;
  parameterSize?: string;
  quantizationLevel?: string;
  runtime?: any;
  memory?: any;
}

export interface ElectronAPI {
  getAppSettings: () => Promise<AppSettings>
  updateAppSettings: (patch: AppSettingsPatch) => Promise<AppSettings>
  migrateRendererSettings: (patch: AppSettingsPatch) => Promise<AppSettings>
  onAppSettingsChanged: (callback: (settings: AppSettings) => void) => () => void
  updateContentDimensions: (dimensions: {
    width: number
    height: number
  }) => Promise<void>
  onToggleExpand: (callback: () => void) => () => void
  onQuickAnswer: (callback: () => void) => () => void
  getScreenshots: () => Promise<Array<{ path: string; preview: string }>>
  getImagePreview: (path: string) => Promise<string>
  deleteScreenshot: (path: string) => Promise<{ success: boolean; error?: string }>
  onScreenshotTaking: (callback: () => void) => () => void
  onScreenshotTaken: (callback: (data: { path: string; preview: string }) => void) => () => void
  onScreenshotAttached: (callback: (data: { path: string; preview: string }) => void) => () => void
  onSolutionsReady: (callback: (solutions: string) => void) => () => void
  onResetView: (callback: () => void) => () => void
  onSolutionStart: (callback: () => void) => () => void
  onDebugStart: (callback: () => void) => () => void
  onDebugSuccess: (callback: (data: any) => void) => () => void
  onSolutionError: (callback: (error: string) => void) => () => void
  onProcessingNoScreenshots: (callback: () => void) => () => void
  onProblemExtracted: (callback: (data: any) => void) => () => void
  onSolutionSuccess: (callback: (data: any) => void) => () => void
  onUnauthorized: (callback: () => void) => () => void
  onDebugError: (callback: (error: string) => void) => () => void
  takeScreenshot: () => Promise<void>
  moveWindowLeft: () => Promise<void>
  moveWindowRight: () => Promise<void>
  moveWindowUp: () => Promise<void>
  moveWindowDown: () => Promise<void>

  quitApp: () => Promise<void>
  toggleWindow: () => Promise<void>
  showWindow: () => Promise<void>
  hideWindow: () => Promise<void>
  minimizeCurrentWindow: () => Promise<void>
  openExternal: (url: string) => Promise<void>
  setUndetectable: (state: boolean) => Promise<{ success: boolean; error?: string }>
  getUndetectable: () => Promise<boolean>
  setDisguise: (mode: 'terminal' | 'settings' | 'activity' | 'none') => Promise<{ success: boolean; error?: string }>
  onDisguiseChanged: (callback: (mode: 'terminal' | 'settings' | 'activity' | 'none') => void) => () => void
  // Window Management & State
  setOpenAtLogin: (open: boolean) => Promise<{ success: boolean; error?: string }>
  getOpenAtLogin: () => Promise<boolean>
  onSettingsVisibilityChange: (callback: (isVisible: boolean) => void) => () => void
  toggleSettingsWindow: (coords?: { x: number; y: number }) => Promise<void>
  closeSettingsWindow: () => Promise<void>
  toggleAdvancedSettings: () => Promise<void>
  closeAdvancedSettings: () => Promise<void>
  getActiveShortcut: () => Promise<string>

  // LLM Model Management
  getCurrentLlmConfig: () => Promise<{ provider: string; model: string; isOllama: boolean }>
  getAvailableOllamaModels: () => Promise<string[]>
  switchToOllama: (model?: string, url?: string) => Promise<{ success: boolean; error?: string }>
  switchToGemini: (apiKey?: string, modelId?: string) => Promise<{ success: boolean; error?: string }>;
  testLlmConnection: (provider?: string, apiKey?: string) => Promise<{ success: boolean; error?: string }>;
  selectServiceAccount: () => Promise<{ success: boolean; path?: string; cancelled?: boolean; error?: string }>;
  getGpuInfo: () => Promise<{ success: boolean; info?: any; error?: string }>;
  checkOllamaStatus: () => Promise<{ success: boolean; running: boolean; models?: any[]; error?: string }>;

  // API Key Management
  setGeminiApiKey: (apiKey: string) => Promise<{ success: boolean; error?: string }>
  setGroqApiKey: (apiKey: string) => Promise<{ success: boolean; error?: string }>
  setOpenaiApiKey: (apiKey: string) => Promise<{ success: boolean; error?: string }>
  setClaudeApiKey: (apiKey: string) => Promise<{ success: boolean; error?: string }>
  setNvidiaApiKey: (apiKey: string) => Promise<{ success: boolean; error?: string }>
  setDeepseekApiKey: (apiKey: string) => Promise<{ success: boolean; error?: string }>
  getStoredCredentials: () => Promise<{ hasGeminiKey: boolean; hasGroqKey: boolean; hasOpenaiKey: boolean; hasClaudeKey: boolean; hasNvidiaKey: boolean; hasDeepseekKey: boolean; hasOpenrouterKey: boolean; googleServiceAccountPath: string | null; sttProvider: string; hasSttGroqKey: boolean; hasSttOpenaiKey: boolean; hasDeepgramKey: boolean; hasElevenLabsKey: boolean; hasAzureKey: boolean; azureRegion: string; hasIbmWatsonKey: boolean; ibmWatsonRegion: string; hasResume: boolean; hasJobDescription: boolean; airGapMode: boolean; telemetryEnabled: boolean }>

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
  setRecognitionLanguage: (key: string) => Promise<{ success: boolean; error?: string }>
  getRecognitionLanguages: () => Promise<Record<string, any>>
  setGroqSttApiKey: (apiKey: string) => Promise<{ success: boolean; error?: string }>
  setOpenAiSttApiKey: (apiKey: string) => Promise<{ success: boolean; error?: string }>
  setDeepgramApiKey: (apiKey: string) => Promise<{ success: boolean; error?: string }>
  setElevenLabsApiKey: (apiKey: string) => Promise<{ success: boolean; error?: string }>
  setAzureApiKey: (apiKey: string) => Promise<{ success: boolean; error?: string }>
  setAzureRegion: (region: string) => Promise<{ success: boolean; error?: string }>
  setIbmWatsonApiKey: (apiKey: string) => Promise<{ success: boolean; error?: string }>
  setGroqSttModel: (model: string) => Promise<{ success: boolean; error?: string }>
  testSttConnection: (
    provider: 'groq' | 'openai' | 'deepgram' | 'elevenlabs' | 'azure' | 'ibmwatson',
    apiKey: string,
    region?: string,
  ) => Promise<{ success: boolean; error?: string }>

  getNativeAudioStatus: () => Promise<{ connected: boolean }>
  listLocalSttModels: () => Promise<any[]>
  downloadLocalSttModel: (modelId: string, source?: { url?: string; mirrorBaseUrl?: string }) => Promise<{ success: boolean; status?: any; error?: string }>
  cancelLocalSttModelDownload: (modelId: string) => Promise<{ success: boolean; status?: any; error?: string }>
  deleteLocalSttModel: (modelId: string) => Promise<{ success: boolean; status?: any; error?: string }>
  getLocalSttModelStatus: () => Promise<any>
  setLocalSttModel: (modelId: string) => Promise<{ success: boolean; status?: any; error?: string }>
  getAvailableSttAccelerators: () => Promise<any>
  setSttAccelerator: (settings: { whisper?: string; ort?: string; gpuDevice?: number }) => Promise<{ success: boolean; error?: string }>
  benchmarkLocalSttModels: (modelIds?: string[]) => Promise<{ success: boolean; results?: Record<string, any>; error?: string }>
  onLocalSttModelStatus: (callback: (status: any) => void) => () => void
  getLocalSttChunkInterval: () => Promise<{ intervalMs: number; minMs: number; maxMs: number; defaultMs: number }>
  setLocalSttChunkInterval: (intervalMs: number) => Promise<{ success: boolean; intervalMs: number; error?: string }>
  getDiarizationModelStatus: () => Promise<any>
  downloadDiarizationModel: () => Promise<{ success: boolean; status?: any; error?: string }>
  cancelDiarizationModelDownload: () => Promise<{ success: boolean; status?: any; error?: string }>
  deleteDiarizationModel: () => Promise<{ success: boolean; status?: any; error?: string }>
  getVoiceEnrollmentProfile: () => Promise<VoiceEnrollmentProfile | null>
  captureVoiceEnrollmentSample: (deviceId?: string, durationMs?: number) => Promise<{
    success: boolean;
    sampleCount?: number;
    durationMs?: number;
    quality?: { durationMs: number; speechDurationMs: number; rms: number; clippingRatio: number; snrDb: number; silencePercentage: number };
    error?: string;
  }>
  completeVoiceEnrollment: (name?: string) => Promise<{ success: boolean; profile?: VoiceEnrollmentProfile; error?: string }>
  resetVoiceEnrollment: () => Promise<{ success: boolean; error?: string }>
  getMeetingAudioHealth: () => Promise<MeetingAudioHealth>
  getEmailAuthStatus: () => Promise<{ enabled: boolean; verified: boolean; verifiedEmail: string | null; profileEmail: string | null; matchesProfile: boolean; error?: string }>
  sendEmailVerificationOtp: (email: string) => Promise<{ success: boolean; error?: string }>
  verifyEmailVerificationOtp: (email: string, token: string) => Promise<{ success: boolean; error?: string; status?: { enabled: boolean; verified: boolean; verifiedEmail: string | null; profileEmail: string | null; matchesProfile: boolean } }>
  clearEmailAuthSession: () => Promise<{ success: boolean; error?: string }>

  // Audio Test
  startAudioTest: (deviceId?: string) => Promise<{ success: boolean }>
  onAudioLevel: (callback: (level: number) => void) => () => void
  stopAudioTest: () => Promise<{ success: boolean }>

  // Intelligence Mode IPC
  generateAssist: () => Promise<{ insight: string | null }>
  generateWhatToSay: (request: AnswerRequest) => Promise<AnswerStreamEvent>
  generateFollowUp: (intent: string, userRequest?: string, imagePaths?: string[]) => Promise<{ refined: string | null; intent: string }>
  generateFollowUpQuestions: (imagePath?: string) => Promise<{ questions: string | null }>
  generateRecap: () => Promise<{ summary: string | null }>
  submitManualQuestion: (question: string) => Promise<{ answer: string | null; question: string }>
  getIntelligenceContext: () => Promise<{ context: string; lastAssistantMessage: string | null; activeMode: string }>
  resetIntelligence: () => Promise<{ success: boolean; error?: string }>
  onAudioCaptureFallback: (callback: (data: { reason: string; source?: 'microphone' | 'system' | 'both'; mode?: string; inputDeviceId?: string; inputDeviceName?: string }) => void) => () => void
  onStopAudioCaptureFallback: (callback: () => void) => () => void
  onMeetingAudioHealth: (callback: (health: MeetingAudioHealth) => void) => () => void
  sendRawAudio: (frame: RawAudioFrame) => Promise<RawAudioFrameAcknowledgement>
  reportAudioFallbackIssue: (source: 'microphone' | 'system', message: string) => Promise<void>

  // Meeting Lifecycle
  startMeeting: (metadata?: MeetingStartMetadata) => Promise<{ success: boolean; error?: string }>
  prewarmMeetingPipeline?: () => Promise<void>
  endMeeting: () => Promise<{ success: boolean; error?: string }>
  getRecentMeetings: () => Promise<Array<{ id: string; title: string; date: string; duration: string; summary: string }>>
  getMeetingDetails: (id: string) => Promise<any>
  regenerateMeetingSummary: (id: string) => Promise<any>
  updateMeetingTitle: (id: string, title: string) => Promise<boolean>
  updateMeetingSummary: (id: string, updates: { overview?: string, actionItems?: string[], keyPoints?: string[], actionItemsTitle?: string, keyPointsTitle?: string }) => Promise<boolean>
  deleteMeeting: (id: string) => Promise<boolean>
  setWindowMode: (mode: 'launcher' | 'overlay') => Promise<void>

  // Intelligence Mode Events
  onIntelligenceAssistUpdate: (callback: (data: { insight: string }) => void) => () => void
  onIntelligenceSuggestedAnswerToken: (callback: (data: AnswerStreamEvent) => void) => () => void
  onIntelligenceSuggestedAnswer: (callback: (data: AnswerStreamEvent) => void) => () => void
  onIntelligenceRefinedAnswerToken: (callback: (data: { token: string; intent: string }) => void) => () => void
  onIntelligenceRefinedAnswer: (callback: (data: { answer: string; intent: string }) => void) => () => void
  onIntelligenceFollowUpQuestionsUpdate: (callback: (data: { questions: string }) => void) => () => void
  onIntelligenceFollowUpQuestionsToken: (callback: (data: { token: string }) => void) => () => void
  onIntelligenceRecap: (callback: (data: { summary: string }) => void) => () => void
  onIntelligenceRecapToken: (callback: (data: { token: string }) => void) => () => void
  onIntelligenceManualStarted: (callback: () => void) => () => void
  onIntelligenceManualResult: (callback: (data: { answer: string; question: string }) => void) => () => void
  onIntelligenceModeChanged: (callback: (data: { mode: string }) => void) => () => void
  onIntelligenceError: (callback: (data: { error: string, mode: string }) => void) => () => void;
  // Session Management
  onSessionReset: (callback: () => void) => () => void;

  // Streaming listeners
  streamGeminiChat: (message: string, imagePath?: string, context?: string, options?: { skipSystemPrompt?: boolean }, imagePaths?: string[]) => Promise<void>
  onGeminiStreamToken: (callback: (token: string) => void) => () => void
  onGeminiStreamDone: (callback: () => void) => () => void
  onGeminiStreamError: (callback: (error: string) => void) => () => void;
  on: (channel: string, callback: (...args: any[]) => void) => () => void;

  onUndetectableChanged: (callback: (state: boolean) => void) => () => void;
  onAirGapChanged: (callback: (enabled: boolean) => void) => () => void;
  onLicenseStatusUpdated: (callback: (state: any) => void) => () => void;

  onMeetingsUpdated: (callback: () => void) => () => void
  onMeetingStartRequested: (callback: (metadata: MeetingStartMetadata) => void) => () => void
  takePendingMeetingStartRequest: () => Promise<MeetingStartMetadata | null>
  onClickThroughChanged: (callback: (isClickThrough: boolean) => void) => () => void;

  // Theme API
  getThemeMode: () => Promise<{ mode: 'system' | 'light' | 'dark', resolved: 'light' | 'dark' }>
  setThemeMode: (mode: 'system' | 'light' | 'dark') => Promise<void>
  onThemeChanged: (callback: (data: { mode: 'system' | 'light' | 'dark', resolved: 'light' | 'dark' }) => void) => () => void

  // Calendar
  calendarConnect: () => Promise<{ success: boolean; error?: string }>
  calendarDisconnect: () => Promise<{ success: boolean; error?: string }>
  getCalendarStatus: () => Promise<{ connected: boolean; email?: string }>
  getUpcomingEvents: () => Promise<Array<{ id: string; title: string; startTime: string; endTime: string; link?: string; source: 'google' }>>
  calendarRefresh: () => Promise<{ success: boolean; error?: string }>

  invoke: (channel: string, ...args: any[]) => Promise<any>

  // Auto-Update
  onUpdateAvailable: (callback: (info: any) => void) => () => void
  onUpdateDownloaded: (callback: (info: any) => void) => () => void
  onUpdateChecking: (callback: () => void) => () => void
  onUpdateNotAvailable: (callback: (info: any) => void) => () => void
  onUpdateError: (callback: (err: string) => void) => () => void
  onDownloadProgress: (callback: (progressObj: any) => void) => () => void
  restartAndInstall: () => Promise<void>
  checkForUpdates: () => Promise<void>
  downloadUpdate: () => Promise<void>

  saveResumeText: (text: string) => Promise<{ success: boolean; error?: string }>
  saveJDText: (text: string) => Promise<{ success: boolean; error?: string }>
  uploadResume: (filePath: string) => Promise<{ success: boolean; text?: string; error?: string }>
  uploadJD: (filePath: string) => Promise<{ success: boolean; text?: string; error?: string }>
  saveProjectText: (text: string) => Promise<{ success: boolean; error?: string }>
  saveAgendaText: (text: string) => Promise<{ success: boolean; error?: string }>
  uploadProject: (filePath: string) => Promise<{ success: boolean; text?: string; error?: string }>
  uploadAgenda: (filePath: string) => Promise<{ success: boolean; text?: string; error?: string }>
  getContextDocuments: () => Promise<{ resumeText: string; jdText: string; projectText: string; agendaText: string; isMeetingMode: boolean }>
  getUserProfile: () => Promise<any>
  saveUserProfile: (profile: {
    fullName: string
    preferredName?: string
    email?: string
    currentRole?: string
    company?: string
    targetRole?: string
  }) => Promise<{ success: boolean; error?: string; profile?: any; cloudSync?: { success: boolean; error?: string } }>
  clearProject: () => Promise<{ success: boolean }>
  clearAgenda: () => Promise<{ success: boolean }>
  clearResume: () => Promise<{ success: boolean }>
  clearJD: () => Promise<{ success: boolean }>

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

  // STT Provider Management
  setSttProvider: (provider: 'groq' | 'openai' | 'deepgram' | 'elevenlabs' | 'azure' | 'ibmwatson' | 'local-native') => Promise<{ success: boolean; error?: string }>
  getSttProvider: () => Promise<string>
  getAirGapMode: () => Promise<boolean>
  setAirGapMode: (enabled: boolean) => Promise<{ success: boolean; error?: string; status?: { enabled: boolean; activeSttProvider: string; localNativeReady: boolean; localNativeModelReady: boolean; localSttReady: boolean; localSttModelReady: boolean; localSttDownloading: boolean; ollamaReachable: boolean; localTextModelReady: boolean; localVisionModelReady: boolean; activeOllamaModel: string; errors: string[] } }>
  getFullPrivacyStatus: () => Promise<{ enabled: boolean; activeSttProvider: string; localNativeReady: boolean; localNativeModelReady: boolean; localSttReady: boolean; localSttModelReady: boolean; localSttDownloading: boolean; ollamaReachable: boolean; localTextModelReady: boolean; localVisionModelReady: boolean; activeOllamaModel: string; errors: string[] }>


  // Customizable Prompts
  getPromptSettings: () => Promise<Record<string, { defaultPromptId: string; extraInstructions?: string; fullOverride?: string; enabled: boolean; validation?: { isValid: boolean; error?: string } }>>
  updatePromptSettings: (mode: string, patch: { extraInstructions?: string; fullOverride?: string; enabled?: boolean }) => Promise<{ success: boolean; error?: string }>
  getOllamaModelCatalog: () => Promise<OllamaModelCatalogEntry[]>
  getAvailableOpenrouterModels: () => Promise<any[]>
  getDefaultPromptTemplates: () => Promise<Record<string, { id: string; title: string; description: string; sessionMode: 'interview' | 'meeting' | 'global'; prompt: string }>>
  updateGlobalInstructions: (sessionMode: 'interview' | 'meeting', instructions: string) => Promise<{ success: boolean; error?: string }>
  getGlobalInstructions: () => Promise<{ globalInterviewInstructions: string; globalMeetingInstructions: string }>
  getDefaultGlobalInstructions: () => Promise<{ globalInterviewInstructions: string; globalMeetingInstructions: string }>
  getCustomPrompts: () => Promise<{ interviewPrompt: string | null; meetingPrompt: string | null }>
  setCustomPrompt: (type: 'interview' | 'meeting', prompt: string) => Promise<{ success: boolean; error?: string }>
  getDefaultPrompts: () => Promise<{ interviewPrompt: string; meetingPrompt: string }>
  getMeetingMode: () => Promise<boolean>
  setMeetingMode: (isMeeting: boolean) => Promise<{ success: boolean; error?: string }>
  getTelemetrySettings: () => Promise<{ enabled: boolean }>
  setTelemetrySettings: (enabled: boolean) => Promise<{ success: boolean; error?: string }>
  setTelemetryEnabled: (enabled: boolean) => Promise<{ success: boolean; error?: string }>
  onTelemetrySettingsChanged: (callback: (data: { enabled: boolean }) => void) => () => void

  // Remote Display
  getRemoteDisplayUrl: () => Promise<{ url: string; port: number; isActive: boolean }>
  restartRemoteServer: () => Promise<{ success: boolean; url: string }>
  getRemoteDisplayPin: () => Promise<string>
  setRemoteDisplayPin: (pin: string) => Promise<{ success: boolean; error?: string }>
  getRemoteDisplayPort: () => Promise<number>
  setRemoteDisplayPort: (port: number) => Promise<{ success: boolean; error?: string }>
  getRemoteDisplayEnabled: () => Promise<boolean>
  setRemoteDisplayEnabled: (enabled: boolean) => Promise<{ success: boolean; enabled?: boolean; error?: string }>
}

declare global {
  interface Window {
    electronAPI: ElectronAPI
  }
}
