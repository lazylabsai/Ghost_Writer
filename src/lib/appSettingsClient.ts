import type { AppSettings, AppSettingsPatch } from '../../shared/appSettings';

const LEGACY_KEYS = {
    meetingAudioMode: 'meetingAudioMode',
    diarizationMode: 'diarizationMode',
    preferredInputDeviceId: 'preferredInputDeviceId',
    preferredOutputDeviceId: 'preferredOutputDeviceId',
    recognitionLanguage: 'ghost_writer_recognition_language',
    participantTranscriptVisible: 'ghost_writer_interviewer_transcript',
    undetectableMode: 'ghost_writer_undetectable',
    hideChatHidesWidget: 'ghost_writer_hideChatHidesWidget',
} as const;

function readBoolean(storage: Storage, key: string): boolean | undefined {
    const value = storage.getItem(key);
    if (value === 'true') return true;
    if (value === 'false') return false;
    return undefined;
}

export function readLegacyRendererSettings(storage: Storage): AppSettingsPatch {
    const meetingAudioMode = storage.getItem(LEGACY_KEYS.meetingAudioMode);
    const diarizationMode = storage.getItem(LEGACY_KEYS.diarizationMode);
    const preferredInputDeviceId = storage.getItem(LEGACY_KEYS.preferredInputDeviceId);
    const preferredOutputDeviceId = storage.getItem(LEGACY_KEYS.preferredOutputDeviceId);
    const recognitionLanguage = storage.getItem(LEGACY_KEYS.recognitionLanguage);
    const participantTranscriptVisible = readBoolean(storage, LEGACY_KEYS.participantTranscriptVisible);
    const undetectableMode = readBoolean(storage, LEGACY_KEYS.undetectableMode);
    const hideChatHidesWidget = readBoolean(storage, LEGACY_KEYS.hideChatHidesWidget);

    return {
        ...(meetingAudioMode === 'room-mic' || meetingAudioMode === 'same-device-dual-stream'
            ? { meetingAudioMode }
            : {}),
        ...(diarizationMode === 'cloud' || diarizationMode === 'local' ? { diarizationMode } : {}),
        ...(preferredInputDeviceId ? { preferredInputDeviceId } : {}),
        ...(preferredOutputDeviceId ? { preferredOutputDeviceId } : {}),
        ...(recognitionLanguage ? { recognitionLanguage } : {}),
        ...(participantTranscriptVisible !== undefined ? { participantTranscriptVisible } : {}),
        ...(undetectableMode !== undefined ? { undetectableMode } : {}),
        ...(hideChatHidesWidget !== undefined ? { hideChatHidesWidget } : {}),
    };
}

export async function migrateLegacyRendererSettings(storage: Storage): Promise<AppSettings> {
    const settings = await window.electronAPI.migrateRendererSettings(readLegacyRendererSettings(storage));
    for (const key of Object.values(LEGACY_KEYS)) {
        storage.removeItem(key);
    }
    return settings;
}

export async function updateAppSettings(patch: AppSettingsPatch): Promise<AppSettings> {
    return window.electronAPI.updateAppSettings(patch);
}
