import crypto from 'crypto';
import type { SpeakerRole, VoiceEnrollmentProfile } from '../../shared/meetingTypes';
import { CredentialsManager } from '../services/CredentialsManager';
import { DiarizationModelManager } from './DiarizationModelManager';
import { classifySpeakerSimilarity } from '../../shared/speakerClassification';

const SAMPLE_RATE = 16_000;
const BYTES_PER_SAMPLE = 2;
const MIN_ENROLLMENT_MS = 20_000;
const MAX_ENROLLMENT_MS = 30_000;
const MIN_CLASSIFICATION_MS = 750;

interface SherpaModule {
    SpeakerEmbeddingExtractor: new (config: {
        model: string;
        numThreads: number;
        debug: boolean;
        provider?: string;
    }) => {
        dim: number;
        createStream(): {
            acceptWaveform(input: { sampleRate: number; samples: Float32Array }): void;
        };
        compute(stream: unknown): number[] | Float32Array;
    };
    OfflineSpeakerDiarization: new (config: unknown) => {
        sampleRate: number;
        process(samples: Float32Array): Array<{
            start: number;
            end: number;
            speaker: number;
        }>;
    };
}

export interface SpeakerClassification {
    role: SpeakerRole;
    confidence: number;
    similarity: number | null;
    reason?: string;
}

export interface LocalSpeakerSegment {
    startMs: number;
    endMs: number;
    speakerId: string;
    overlap: boolean;
}

export class SpeakerIdentityService {
    private extractor: InstanceType<SherpaModule['SpeakerEmbeddingExtractor']> | null = null;
    private diarizer: InstanceType<SherpaModule['OfflineSpeakerDiarization']> | null = null;
    private runtime: SherpaModule | null = null;

    public async initialize(requireDiarization: boolean): Promise<void> {
        const models = DiarizationModelManager.getInstance();
        if (!models.isIdentityReady()) {
            throw new Error('Voice identity model is not downloaded. Complete voice enrollment setup first.');
        }
        if (requireDiarization && !models.isDiarizationReady()) {
            throw new Error('Local diarization model pack is not downloaded.');
        }

        if (!this.runtime) {
            try {
                // Optional native dependency. It is only loaded after the user enables speaker identity.
                this.runtime = require('sherpa-onnx-node') as SherpaModule;
            } catch (error) {
                throw new Error(`Local speaker runtime is unavailable: ${error instanceof Error ? error.message : String(error)}`);
            }
        }

        if (!this.extractor) {
            this.extractor = new this.runtime.SpeakerEmbeddingExtractor({
                model: models.getEmbeddingModelPath(),
                numThreads: 2,
                debug: false,
                provider: 'cpu',
            });
        }

        if (requireDiarization && !this.diarizer) {
            this.diarizer = new this.runtime.OfflineSpeakerDiarization({
                segmentation: {
                    pyannote: { model: models.getSegmentationModelPath() },
                },
                embedding: {
                    model: models.getEmbeddingModelPath(),
                },
                clustering: {
                    numClusters: -1,
                    threshold: 0.5,
                },
                minDurationOn: 0.2,
                minDurationOff: 0.35,
            });
        }
    }

    public getProfile(): VoiceEnrollmentProfile | null {
        return CredentialsManager.getInstance().getVoiceEnrollmentProfile();
    }

    public deleteProfile(): void {
        CredentialsManager.getInstance().setVoiceEnrollmentProfile(null);
    }

    public async enroll(name: string, samples: Buffer[], sampleRate = SAMPLE_RATE): Promise<VoiceEnrollmentProfile> {
        await this.initialize(false);
        const combinedBytes = samples.reduce((total, sample) => total + sample.length, 0);
        const durationMs = (combinedBytes / (sampleRate * BYTES_PER_SAMPLE)) * 1000;
        if (samples.length < 3) {
            throw new Error('Record three separate voice samples for enrollment.');
        }
        if (durationMs < MIN_ENROLLMENT_MS || durationMs > MAX_ENROLLMENT_MS) {
            throw new Error('Voice enrollment needs 20–30 seconds of clean speech across three samples.');
        }

        const embeddings = samples.map((sample) => {
            this.assertAudioQuality(sample);
            return this.computeEmbedding(sample, sampleRate);
        });
        const pairwiseSimilarities: number[] = [];
        for (let left = 0; left < embeddings.length; left += 1) {
            for (let right = left + 1; right < embeddings.length; right += 1) {
                pairwiseSimilarities.push(this.cosineSimilarity(embeddings[left], embeddings[right]));
            }
        }
        if (pairwiseSimilarities.some((similarity) => !Number.isFinite(similarity) || similarity < 0.45)) {
            throw new Error('Enrollment samples are inconsistent. Record all three samples with one speaker, steady distance, and low background noise.');
        }
        const embedding = this.normalizedAverage(embeddings);
        const existing = this.getProfile();
        const now = Date.now();
        const profile: VoiceEnrollmentProfile = {
            id: existing?.id || crypto.randomUUID(),
            name: name.trim() || 'My voice',
            embedding,
            modelId: '3dspeaker-eres2net-base-16k',
            sampleDurationMs: Math.round(durationMs),
            createdAt: existing?.createdAt || now,
            updatedAt: now,
        };

        CredentialsManager.getInstance().setVoiceEnrollmentProfile(profile);
        return profile;
    }

    public async classify(
        pcm: Buffer,
        sampleRate = SAMPLE_RATE,
        overlap = false,
    ): Promise<SpeakerClassification> {
        if (overlap) {
            return { role: 'unknown', confidence: 0, similarity: null, reason: 'Overlapping speech' };
        }

        const durationMs = (pcm.length / (sampleRate * BYTES_PER_SAMPLE)) * 1000;
        if (durationMs < MIN_CLASSIFICATION_MS) {
            return { role: 'unknown', confidence: 0, similarity: null, reason: 'Utterance is too short' };
        }

        const profile = this.getProfile();
        if (!profile) {
            return { role: 'unknown', confidence: 0, similarity: null, reason: 'No enrolled voice profile' };
        }

        try {
            await this.initialize(false);
            const embedding = this.computeEmbedding(pcm, sampleRate);
            const similarity = this.cosineSimilarity(profile.embedding, embedding);

            return classifySpeakerSimilarity(similarity);
        } catch (error) {
            return {
                role: 'unknown',
                confidence: 0,
                similarity: null,
                reason: error instanceof Error ? error.message : String(error),
            };
        }
    }

    public async diarize(pcm: Buffer, sampleRate = SAMPLE_RATE): Promise<LocalSpeakerSegment[]> {
        await this.initialize(true);
        if (!this.diarizer) {
            throw new Error('Local diarization is unavailable.');
        }
        if (sampleRate !== this.diarizer.sampleRate) {
            throw new Error(`Local diarization expects ${this.diarizer.sampleRate} Hz audio, received ${sampleRate} Hz.`);
        }

        const rawSegments = this.diarizer
            .process(this.pcmToFloat32(pcm))
            .slice()
            .sort((left, right) => left.start - right.start);

        return rawSegments.map((segment, index) => ({
            startMs: Math.round(segment.start * 1000),
            endMs: Math.round(segment.end * 1000),
            speakerId: `local-${segment.speaker}`,
            overlap: rawSegments.some((other, otherIndex) => (
                otherIndex !== index
                && other.speaker !== segment.speaker
                && other.start < segment.end
                && segment.start < other.end
            )),
        }));
    }

    private computeEmbedding(pcm: Buffer, sampleRate: number): number[] {
        if (!this.extractor) {
            throw new Error('Speaker embedding extractor is not initialized.');
        }
        const stream = this.extractor.createStream();
        stream.acceptWaveform({ sampleRate, samples: this.pcmToFloat32(pcm) });
        return Array.from(this.extractor.compute(stream));
    }

    private pcmToFloat32(pcm: Buffer): Float32Array {
        const samples = new Float32Array(Math.floor(pcm.length / BYTES_PER_SAMPLE));
        for (let index = 0; index < samples.length; index += 1) {
            samples[index] = pcm.readInt16LE(index * BYTES_PER_SAMPLE) / 32768;
        }
        return samples;
    }

    private assertAudioQuality(pcm: Buffer): void {
        const sampleCount = Math.floor(pcm.length / BYTES_PER_SAMPLE);
        if (sampleCount === 0) throw new Error('Voice enrollment sample is empty.');

        let sumSquares = 0;
        let clipped = 0;
        for (let index = 0; index < sampleCount; index += 1) {
            const value = pcm.readInt16LE(index * BYTES_PER_SAMPLE);
            sumSquares += value * value;
            if (Math.abs(value) >= 32_000) clipped += 1;
        }
        const rms = Math.sqrt(sumSquares / sampleCount) / 32768;
        const clippingRatio = clipped / sampleCount;
        if (rms < 0.012) throw new Error('Enrollment speech is too quiet. Move closer to the microphone and try again.');
        if (clippingRatio > 0.01) throw new Error('Enrollment speech is clipping. Lower the microphone gain and try again.');
    }

    private normalizedAverage(embeddings: number[][]): number[] {
        const dimension = embeddings[0]?.length || 0;
        if (!dimension || embeddings.some((embedding) => embedding.length !== dimension)) {
            throw new Error('Voice enrollment produced inconsistent embeddings.');
        }
        const average = new Array<number>(dimension).fill(0);
        for (const embedding of embeddings) {
            for (let index = 0; index < dimension; index += 1) {
                average[index] += embedding[index] / embeddings.length;
            }
        }
        const norm = Math.sqrt(average.reduce((sum, value) => sum + (value * value), 0)) || 1;
        return average.map((value) => value / norm);
    }

    private cosineSimilarity(left: number[], right: number[]): number {
        if (left.length !== right.length || left.length === 0) return -1;
        let dot = 0;
        let leftNorm = 0;
        let rightNorm = 0;
        for (let index = 0; index < left.length; index += 1) {
            dot += left[index] * right[index];
            leftNorm += left[index] * left[index];
            rightNorm += right[index] * right[index];
        }
        return dot / ((Math.sqrt(leftNorm) * Math.sqrt(rightNorm)) || 1);
    }
}
