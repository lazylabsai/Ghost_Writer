import crypto from 'crypto';
import type { AudioSource } from '../../shared/meetingTypes';

export interface SegmentIdentityInput {
    segmentId?: string | null;
    source: AudioSource;
    speakerId?: string | null;
    startTimestamp: number;
    endTimestamp: number;
    final: boolean;
}

interface RegisteredSegment {
    id: string;
    source: AudioSource;
    speakerId: string | null;
    startTimestamp: number;
    endTimestamp: number;
    revision: number;
    final: boolean;
    touchedAt: number;
}

/**
 * Gives provider interim/final revisions one durable identity and recognizes
 * replayed finals after a reconnect. Provider-supplied IDs always win.
 */
export class TranscriptSegmentRegistry {
    private readonly segments = new Map<string, RegisteredSegment>();

    public resolve(input: SegmentIdentityInput): { segmentId: string; revision: number; duplicateFinal: boolean } {
        const now = Date.now();
        this.prune(now);

        let match = input.segmentId ? this.segments.get(input.segmentId) : undefined;
        if (!match && !input.segmentId) {
            match = [...this.segments.values()]
                .filter((candidate) => (
                    candidate.source === input.source
                    && candidate.speakerId === (input.speakerId || null)
                    && this.overlapsOrIsClose(candidate, input)
                ))
                .sort((left, right) => right.touchedAt - left.touchedAt)[0];
        }

        if (!match) {
            const id = input.segmentId || crypto.randomUUID();
            match = {
                id,
                source: input.source,
                speakerId: input.speakerId || null,
                startTimestamp: input.startTimestamp,
                endTimestamp: input.endTimestamp,
                revision: 0,
                final: false,
                touchedAt: now,
            };
            this.segments.set(id, match);
        }

        const duplicateFinal = Boolean(input.final && match.final);
        if (!duplicateFinal) match.revision += 1;
        match.startTimestamp = Math.min(match.startTimestamp, input.startTimestamp);
        match.endTimestamp = Math.max(match.endTimestamp, input.endTimestamp);
        match.final = match.final || input.final;
        match.touchedAt = now;
        return { segmentId: match.id, revision: match.revision, duplicateFinal };
    }

    public reset(): void {
        this.segments.clear();
    }

    private overlapsOrIsClose(candidate: RegisteredSegment, input: SegmentIdentityInput): boolean {
        const overlapMs = Math.min(candidate.endTimestamp, input.endTimestamp)
            - Math.max(candidate.startTimestamp, input.startTimestamp);
        if (candidate.final) {
            return Math.abs(candidate.startTimestamp - input.startTimestamp) <= 250
                && Math.abs(candidate.endTimestamp - input.endTimestamp) <= 500;
        }
        return overlapMs >= -750 || Math.abs(candidate.startTimestamp - input.startTimestamp) <= 1_200;
    }

    private prune(now: number): void {
        for (const [id, segment] of this.segments) {
            if (now - segment.touchedAt > 5 * 60_000) this.segments.delete(id);
        }
        if (this.segments.size <= 2_000) return;
        const oldest = [...this.segments.values()].sort((left, right) => left.touchedAt - right.touchedAt);
        for (const segment of oldest.slice(0, this.segments.size - 2_000)) this.segments.delete(segment.id);
    }
}
