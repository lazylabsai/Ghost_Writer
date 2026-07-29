export interface AudioResult {
    text: string;
    timestamp: number;
}

export type {
    AnswerRequest,
    AnswerRequestStatus,
    AnswerStreamEvent,
    AudioSource,
    DiarizationMode,
    MeetingAudioConfiguration,
    MeetingAudioHealth,
    MeetingAudioMode,
    MeetingStartMetadata,
    PipelineStatus,
    RawAudioFrame,
    SpeakerRole,
    TranscriptEvent,
    VoiceEnrollmentProfile,
} from '../../shared/meetingTypes';
