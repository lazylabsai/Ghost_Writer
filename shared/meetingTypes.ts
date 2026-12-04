export type MeetingAudioMode = 'same-device-dual-stream' | 'room-mic';

export type DiarizationMode = 'cloud' | 'local';

export type SpeakerRole = 'user' | 'interviewer' | 'unknown';

export type AudioSource = 'system' | 'microphone';

export type PipelineStatus =
    | 'idle'
    | 'starting'
    | 'ready'
    | 'degraded'
    | 'reconnecting'
    | 'failed'
    | 'stopped';

export interface MeetingAudioConfiguration {
    mode: MeetingAudioMode;
    diarizationMode: DiarizationMode;
    inputDeviceId?: string;
    outputDeviceId?: string;
    enrolledProfileId?: string;
}

export interface MeetingStartMetadata {
    title?: string;
    calendarEventId?: string;
    source?: 'manual' | 'calendar';
    audio?: Partial<MeetingAudioConfiguration>;
}

export interface TranscriptEvent {
    segmentId: string;
    revision: number;
    text: string;
    speaker: SpeakerRole;
    timestamp: number;
    startTimestamp: number;
    endTimestamp: number;
    source: AudioSource;
    sttProvider: string;
    diarizationProvider: string | null;
    speakerId: string | null;
    speakerConfidence: number | null;
    confidence: number;
    overlap: boolean;
    final: boolean;
    retracted?: boolean;
}

export interface MeetingAudioHealth {
    status: PipelineStatus;
    mode: MeetingAudioMode;
    diarizationMode: DiarizationMode;
    microphoneStatus: PipelineStatus;
    systemAudioStatus: PipelineStatus;
    sttStatus: PipelineStatus;
    diarizationStatus: PipelineStatus;
    microphoneFrames: number;
    lastAudioAt: number | null;
    lastTranscriptAt: number | null;
    transcriptionDelayMs: number | null;
    fallbackActive: boolean;
    fallbackSources: AudioSource[];
    microphoneLevel: number;
    lastSpeakerConfidence: number | null;
    uncertainSegments: number;
    echoSuppressedCount?: number;
    message?: string;
}

export interface RawAudioFrame {
    source: AudioSource;
    pcm: Uint8Array;
    sampleRate: number;
    channels: 1;
    capturedAt: number;
    captureId: string;
    sequence: number;
}

export interface RawAudioFrameAcknowledgement {
    accepted: boolean;
    reason?: string;
}

export interface VoiceEnrollmentProfile {
    id: string;
    name: string;
    embedding: number[];
    modelId: string;
    sampleDurationMs: number;
    createdAt: number;
    updatedAt: number;
}

export interface AnswerRequest {
    requestId: string;
    question?: string;
    imagePaths?: string[];
    contextCutoffTimestamp: number;
}

export type AnswerRequestStatus =
    | 'accepted'
    | 'streaming'
    | 'completed'
    | 'cancelled'
    | 'no-clear-question'
    | 'model-unavailable'
    | 'failed';

export interface AnswerStreamEvent {
    requestId: string;
    status: AnswerRequestStatus;
    inferredQuestion: string | null;
    contextCutoffTimestamp: number;
    token?: string;
    answer?: string;
    error?: string;
}
