import type { DiarizationMode, MeetingAudioMode } from './meetingTypes';

export const APP_SETTINGS_SCHEMA_VERSION = 1 as const;

export interface AppSettings {
    schemaVersion: typeof APP_SETTINGS_SCHEMA_VERSION;
    meetingAudioMode: MeetingAudioMode;
    diarizationMode: DiarizationMode;
    preferredInputDeviceId: string | null;
    preferredOutputDeviceId: string;
    recognitionLanguage: string;
    participantTranscriptVisible: boolean;
    undetectableMode: boolean;
    hideChatHidesWidget: boolean;
}

export type AppSettingsPatch = Partial<Omit<AppSettings, 'schemaVersion'>>;

export const DEFAULT_APP_SETTINGS: Readonly<AppSettings> = Object.freeze({
    schemaVersion: APP_SETTINGS_SCHEMA_VERSION,
    meetingAudioMode: 'same-device-dual-stream',
    diarizationMode: 'cloud',
    preferredInputDeviceId: null,
    preferredOutputDeviceId: 'default',
    recognitionLanguage: 'auto',
    participantTranscriptVisible: true,
    undetectableMode: false,
    hideChatHidesWidget: false,
});

function optionalDeviceId(value: unknown): string | null {
    return typeof value === 'string' && value.trim() ? value : null;
}

function stringOrDefault(value: unknown, fallback: string): string {
    return typeof value === 'string' && value.trim() ? value : fallback;
}

export function normalizeAppSettings(value?: Partial<AppSettings> | null): AppSettings {
    return {
        schemaVersion: APP_SETTINGS_SCHEMA_VERSION,
        meetingAudioMode: value?.meetingAudioMode === 'room-mic'
            ? 'room-mic'
            : DEFAULT_APP_SETTINGS.meetingAudioMode,
        diarizationMode: value?.diarizationMode === 'local'
            ? 'local'
            : DEFAULT_APP_SETTINGS.diarizationMode,
        preferredInputDeviceId: optionalDeviceId(value?.preferredInputDeviceId),
        preferredOutputDeviceId: stringOrDefault(
            value?.preferredOutputDeviceId,
            DEFAULT_APP_SETTINGS.preferredOutputDeviceId,
        ),
        recognitionLanguage: stringOrDefault(
            value?.recognitionLanguage,
            DEFAULT_APP_SETTINGS.recognitionLanguage,
        ),
        participantTranscriptVisible: typeof value?.participantTranscriptVisible === 'boolean'
            ? value.participantTranscriptVisible
            : DEFAULT_APP_SETTINGS.participantTranscriptVisible,
        undetectableMode: typeof value?.undetectableMode === 'boolean'
            ? value.undetectableMode
            : DEFAULT_APP_SETTINGS.undetectableMode,
        hideChatHidesWidget: typeof value?.hideChatHidesWidget === 'boolean'
            ? value.hideChatHidesWidget
            : DEFAULT_APP_SETTINGS.hideChatHidesWidget,
    };
}

export function mergeAppSettings(current: AppSettings, patch: AppSettingsPatch): AppSettings {
    return normalizeAppSettings({ ...current, ...patch });
}
