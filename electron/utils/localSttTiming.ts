import { CredentialsManager } from '../services/CredentialsManager';
import { launchConfig } from '../config/launchConfig';

export const DEFAULT_LOCAL_STT_CHUNK_INTERVAL_MS =
    launchConfig.localStt?.defaultChunkIntervalMs ?? 1500;
export const MIN_LOCAL_STT_CHUNK_INTERVAL_MS = 800;
export const MAX_LOCAL_STT_CHUNK_INTERVAL_MS = 3000;

const SAMPLE_RATE = 16000;
const BYTES_PER_SAMPLE = 2;
const CHANNELS = 1;

export function clampLocalSttChunkIntervalMs(value: number): number {
    if (!Number.isFinite(value)) {
        return DEFAULT_LOCAL_STT_CHUNK_INTERVAL_MS;
    }

    return Math.min(
        MAX_LOCAL_STT_CHUNK_INTERVAL_MS,
        Math.max(MIN_LOCAL_STT_CHUNK_INTERVAL_MS, Math.round(value))
    );
}

export function resolveLocalSttChunkIntervalMs(): number {
    try {
        const stored = CredentialsManager.getInstance().getLocalSttChunkIntervalMs();
        return clampLocalSttChunkIntervalMs(stored ?? DEFAULT_LOCAL_STT_CHUNK_INTERVAL_MS);
    } catch {
        return DEFAULT_LOCAL_STT_CHUNK_INTERVAL_MS;
    }
}

export function resolveMinBufferBytesForInterval(intervalMs: number = resolveLocalSttChunkIntervalMs()): number {
    const seconds = clampLocalSttChunkIntervalMs(intervalMs) / 1000;
    const bytes = Math.floor(SAMPLE_RATE * BYTES_PER_SAMPLE * CHANNELS * seconds);
    return Math.max(bytes, 16000);
}
