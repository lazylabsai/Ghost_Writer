import type { AudioSource, SpeakerRole } from './meetingTypes';
import type { MeetingSummaryTemplateId } from './meetingTemplates';

export interface IpcActionResult {
  success: boolean;
  error?: string;
}

export interface GpuHardwareInfo {
  name: string;
  vramGB: number;
  isNvidia: boolean;
  tier: 'low' | 'medium' | 'high';
  memoryType: 'dedicated' | 'unified' | 'shared' | 'unknown';
  source:
    | 'nvidia-smi'
    | 'windows-registry'
    | 'windows-cim'
    | 'macos-system-profiler'
    | 'system-memory'
    | 'unknown';
  platform: string;
}

export interface OllamaTagModelSummary {
  name: string;
  model?: string;
  size?: number;
  digest?: string;
  modified_at?: string;
  details?: {
    family?: string;
    parameter_size?: string;
    quantization_level?: string;
  };
}

export interface OllamaStatusResult {
  success: boolean;
  running: boolean;
  models?: OllamaTagModelSummary[];
  error?: string;
}

export type OllamaRuntimeLocation = 'local' | 'cloud';
export type MemoryEstimateConfidence = 'measured' | 'high' | 'medium' | 'low';
export type MemoryEstimateSource =
  | 'ollama-runtime'
  | 'ollama-model-size'
  | 'ollama-parameter-metadata'
  | 'model-name-fallback'
  | 'unknown';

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

export interface OpenRouterModelEntry {
  id: string;
  name: string;
  description?: string;
  isFree?: boolean;
  context_length?: number;
}

export interface CustomProviderConfig {
  id: string;
  name: string;
  curlCommand: string;
}

export interface RecognitionLanguageOption {
  label: string;
  primary: string;
  alternates: string[];
}

export interface StoredCredentialsSummary {
  hasGeminiKey: boolean;
  hasGroqKey: boolean;
  hasOpenaiKey: boolean;
  hasClaudeKey: boolean;
  hasNvidiaKey: boolean;
  hasDeepseekKey: boolean;
  hasOpenrouterKey: boolean;
  googleServiceAccountPath: string | null;
  sttProvider: string;
  groqSttModel?: string;
  hasSttGroqKey: boolean;
  hasSttOpenaiKey: boolean;
  hasDeepgramKey: boolean;
  hasElevenLabsKey: boolean;
  hasAzureKey: boolean;
  azureRegion: string;
  hasIbmWatsonKey: boolean;
  ibmWatsonRegion: string;
  hasResume: boolean;
  hasJobDescription: boolean;
  airGapMode: boolean;
  telemetryEnabled: boolean;
}

export type LocalSttEngineType =
  | 'whisper'
  | 'parakeet'
  | 'moonshine'
  | 'moonshine-streaming'
  | 'sense-voice'
  | 'gigaam'
  | 'canary'
  | 'cohere';

export type LocalSttDownloadState =
  | 'not-downloaded'
  | 'downloading'
  | 'downloaded'
  | 'error';

export interface LocalSttBenchmarkResult {
  elapsedMs: number;
  testedAt: string;
  acceleratorKey: string;
  audioSeconds?: number;
  textPreview?: string;
  error?: string;
}

export interface LocalSttModelInfo {
  id: string;
  name: string;
  description: string;
  filename: string;
  url: string;
  sha256?: string;
  sizeMb: number;
  isDirectory: boolean;
  engineType: LocalSttEngineType;
  accuracyScore: number;
  speedScore: number;
  supportsTranslation: boolean;
  isRecommended: boolean;
  supportedLanguages: string[];
  supportsLanguageSelection: boolean;
  acceleratorSupport: string[];
}

export interface LocalSttModelStatus extends LocalSttModelInfo {
  isDownloaded: boolean;
  isDownloading: boolean;
  partialSize: number;
  downloadedBytes: number;
  totalBytes: number;
  downloadSpeedMbps?: number;
  progress: number;
  state: LocalSttDownloadState;
  selected: boolean;
  localPath: string;
  error?: string;
  benchmark?: LocalSttBenchmarkResult;
}

export interface LocalSttAcceleratorSettings {
  whisper?: 'auto' | 'cpu' | 'gpu';
  ort?: 'auto' | 'cpu' | 'cuda' | 'directml' | 'rocm';
  gpuDevice?: number;
}

export interface LocalSttGpuDevice {
  id: number;
  name: string;
  totalVramMb?: number;
  total_vram_mb?: number;
}

export interface AvailableLocalSttAccelerators {
  whisper?: string[];
  ort?: string[];
  gpuDevices?: LocalSttGpuDevice[];
  gpu_devices?: LocalSttGpuDevice[];
  error?: string;
}

export interface LocalSttStatus {
  selectedModelId: string;
  selectedModel?: LocalSttModelStatus;
  explicitSelectedModelId: string | null;
  recommendedModelId: string;
  hasSelectedModel: boolean;
  models: LocalSttModelStatus[];
  isDownloading: boolean;
  downloadingModel: string | null;
  storageDir: string;
  accelerator: LocalSttAcceleratorSettings;
}

export interface DiarizationModelStatus {
  state: 'not-downloaded' | 'downloading' | 'ready' | 'failed';
  progress: number;
  embeddingModelPath: string | null;
  segmentationModelPath: string | null;
  error?: string;
}

export interface FullPrivacyStatus {
  enabled: boolean;
  activeSttProvider: string;
  localNativeReady: boolean;
  localNativeModelReady: boolean;
  localSttReady: boolean;
  localSttModelReady: boolean;
  localSttDownloading: boolean;
  ollamaReachable: boolean;
  localTextModelReady: boolean;
  localVisionModelReady: boolean;
  activeOllamaModel: string;
  errors: string[];
}

export interface AuthState {
  required: boolean;
  authenticated: boolean;
  userId: string | null;
  email: string | null;
  fullName: string | null;
  sessionVerifiedAt: string | null;
  offlineGrace: boolean;
  error?: string;
}

export interface AuthActionResult {
  success: boolean;
  error?: string;
  needsEmailConfirmation?: boolean;
  authState?: AuthState;
}

export interface EmailAuthStatus {
  enabled: boolean;
  verified: boolean;
  verifiedEmail: string | null;
  profileEmail: string | null;
  matchesProfile: boolean;
  error?: string;
}

export const SHARED_PROMPT_MODES = [
  'assist',
  'answer',
  'whatToAnswer',
  'followUpRefinement',
  'followUpQuestions',
  'recap',
  'ragMeeting',
  'ragGlobal',
  'imageAnalysis',
] as const;

export type SharedPromptMode = (typeof SHARED_PROMPT_MODES)[number];

export interface PromptSettingEntry {
  defaultPromptId: string;
  extraInstructions?: string;
  fullOverride?: string;
  enabled: boolean;
  validation?: {
    isValid: boolean;
    error?: string;
  };
}

export type PromptSettingsRecord = Partial<Record<SharedPromptMode, PromptSettingEntry>> &
  Record<string, PromptSettingEntry>;

export interface PromptSettingsPatch {
  defaultPromptId?: string;
  extraInstructions?: string;
  fullOverride?: string;
  enabled?: boolean;
}

export interface PromptTemplateInfo {
  id: string;
  title: string;
  description: string;
  sessionMode: 'interview' | 'meeting' | 'global';
  prompt: string;
}

export type PromptTemplateMap = Record<string, PromptTemplateInfo>;

export interface UserProfileRecord {
  fullName: string;
  preferredName?: string;
  email?: string;
  normalizedEmail?: string;
  currentRole?: string;
  company?: string;
  targetRole?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface UserProfileSaveResponse {
  success: boolean;
  error?: string;
  profile?: UserProfileRecord;
  cloudSync?: {
    success: boolean;
    error?: string;
  };
}

export interface MeetingTranscriptEntry {
  segmentId?: string;
  speaker: SpeakerRole | string;
  text: string;
  timestamp: number;
  startTimestamp?: number;
  endTimestamp?: number;
  source?: AudioSource;
  sttProvider?: string;
  diarizationProvider?: string | null;
  speakerId?: string | null;
  speakerConfidence?: number | null;
  confidence?: number;
  overlap?: boolean;
  final?: boolean;
}

export interface MeetingUsageEntry {
  type: 'assist' | 'followup' | 'chat' | 'followup_questions';
  timestamp: number;
  question?: string;
  answer?: string;
  items?: string[];
}

export interface MeetingRecord {
  id: string;
  title: string;
  date: string;
  duration: string;
  summary: string;
  detailedSummary?: {
    overview?: string;
    actionItems: string[];
    keyPoints: string[];
    actionItemsTitle?: string;
    keyPointsTitle?: string;
  };
  transcript?: MeetingTranscriptEntry[];
  usage?: MeetingUsageEntry[];
  calendarEventId?: string;
  source?: 'manual' | 'calendar';
  isProcessed?: boolean;
  screenshots?: string[];
  context_json?: string;
  userNotes?: string;
  summaryTemplate?: MeetingSummaryTemplateId;
}

export interface MeetingSummaryUpdates {
  overview?: string;
  actionItems?: string[];
  keyPoints?: string[];
  actionItemsTitle?: string;
  keyPointsTitle?: string;
}

export interface RegenerateMeetingSummaryOptions {
  templateId?: MeetingSummaryTemplateId;
  userNotes?: string;
}

export interface CalendarEventSummary {
  id: string;
  title: string;
  startTime: string;
  endTime: string;
  link?: string;
  source: 'google';
}

export interface CalendarAttendeeSummary {
  email: string;
  name: string;
}

export interface FollowUpEmailPayload {
  meeting_type: 'interview' | 'call' | 'demo' | 'discussion' | 'meeting';
  title: string;
  summary?: string;
  action_items?: string[];
  key_points?: string[];
  recipient_name?: string;
  sender_name?: string;
  tone?: 'friendly' | 'neutral' | 'formal';
}

export interface AppUpdateInfo {
  version: string;
  releaseDate?: string;
  releaseName?: string | null;
  releaseNotes?: string | null;
}

export interface AppDownloadProgress {
  percent: number;
  bytesPerSecond?: number;
  transferred?: number;
  total?: number;
}

export interface ProblemParameter {
  name?: string;
  type?: string;
  description?: string;
}

export interface ProblemTestCase {
  input?: unknown;
  output?: unknown;
  explanation?: string;
}

export interface ProblemStatementData {
  problem_statement: string;
  input_format: {
    description: string;
    parameters: ProblemParameter[];
  };
  output_format: {
    description: string;
    type: string;
    subtype: string;
  };
  complexity: {
    time: string;
    space: string;
  };
  test_cases: ProblemTestCase[];
  validation_type: string;
  difficulty: string;
}

export interface SolutionSuccessPayload {
  solution: {
    code: string;
    thoughts: string[];
    time_complexity: string;
    space_complexity: string;
  };
}

export interface DebugSuccessPayload {
  solution: {
    old_code: string;
    new_code: string;
    thoughts: string[];
    time_complexity: string;
    space_complexity: string;
  };
}

export type AppPlanStatus = 'free' | 'beta' | 'trial' | 'pro' | 'expired' | 'disabled';

export interface AppAccessState {
  status: 'beta' | 'free' | 'trial' | 'paid' | 'pro' | 'expired' | 'disabled';
  isServiceActive: boolean;
  maintenanceMessage: string;
  isUserDisabled: boolean;
  userDisabledReason: string;
  updateRequired: boolean;
  minSupportedVersion: string;
  forceUpdateMessage: string;
  requireAuth: boolean;
  paywallEnabled: boolean;
  hasActiveAccess: boolean;
  planStatus: AppPlanStatus;
  remainingDays: number;
  trialEndsAt: string | null;
  paidUntil: string | null;
  checkoutUrl: string;
  pricingHeadline: string;
  pricingSubheadline: string;
  pricingCtaLabel: string;
  pricingAmountLabel: string;
  machineId: string;
  source: 'supabase' | 'cache' | 'offline-grace' | 'fallback';
  checkedAt: string;
  isBetaUser?: boolean;
  betaUsersCount?: number;
  launchMode?: string;
  monetizationEnabled?: boolean;
}

export type LicenseStatusState = AppAccessState;
