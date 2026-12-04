import crypto from 'crypto';
import type { SpeakerRole, VoiceEnrollmentProfile } from '../../shared/meetingTypes';
import { CredentialsManager } from '../services/CredentialsManager';
import { DiarizationModelManager } from './DiarizationModelManager';
import { classifySpeakerSimilarity } from '../../shared/speakerClassification';
import {
    analyzeEnrollmentSample,
    getEnrollmentQualityError,
    EnrollmentSampleQuality,
} from './enrollmentQuality';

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
        compute(stream: unknown, enableExternalBuffer?: boolean): number[] | Float32Array;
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
        await this.initialize(true);
        const combinedBytes = samples.reduce((total, sample) => total + sample.length, 0);
        const durationMs = (combinedBytes / (sampleRate * BYTES_PER_SAMPLE)) * 1000;
        if (samples.length < 3) {
            throw new Error('Record three separate voice samples for enrollment.');
        }
        if (durationMs < MIN_ENROLLMENT_MS || durationMs > MAX_ENROLLMENT_MS) {
            throw new Error('Voice enrollment needs 20–30 seconds of clean speech across three samples.');
        }

        const embeddings: number[][] = [];
        for (let index = 0; index < samples.length; index += 1) {
            await this.validateEnrollmentSample(samples[index], index + 1, sampleRate);
            embeddings.push(this.computeEmbedding(samples[index], sampleRate));
        }
        const pairwiseSimilarities: number[] = [];
        for (let left = 0; left < embeddings.length; left += 1) {
            for (let right = left + 1; right < embeddings.length; right += 1) {
                pairwiseSimilarities.push(this.cosineSimilarity(embeddings[left], embeddings[right]));
            }
        }
        if (pairwiseSimilarities.some((similarity) => !Number.isFinite(similarity) || similarity < 0.45)) {
            const averageSimilarity = embeddings.map((_, sampleIndex) => {
                const peers = embeddings
                    .map((embedding, peerIndex) => peerIndex === sampleIndex
                        ? null
                        : this.cosineSimilarity(embeddings[sampleIndex], embedding))
                    .filter((value): value is number => value !== null);
                return peers.reduce((sum, value) => sum + value, 0) / Math.max(1, peers.length);
            });
            const weakestSample = averageSimilarity.indexOf(Math.min(...averageSimilarity)) + 1;
            throw new Error(`Sample ${weakestSample}: the voice does not match the other samples. Rerecord only this sample with one speaker at the same microphone distance.`);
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
        const quality = analyzeEnrollmentSample(pcm, sampleRate);
        if (quality.rms < 0.01) {
            return { role: 'unknown', confidence: 0, similarity: null, reason: 'Speech is too quiet' };
        }
        if (quality.clippingRatio > 0.02) {
            return { role: 'unknown', confidence: 0, similarity: null, reason: 'Speech is clipped' };
        }
        if (quality.silencePercentage >= 10 && quality.snrDb < 6) {
            return { role: 'unknown', confidence: 0, similarity: null, reason: 'Speech is too noisy' };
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

    public async validateEnrollmentSample(
        pcm: Buffer,
        sampleNumber: number,
        sampleRate = SAMPLE_RATE,
    ): Promise<EnrollmentSampleQuality> {
        const quality = analyzeEnrollmentSample(pcm, sampleRate);
        const qualityError = getEnrollmentQualityError(quality);
        if (qualityError) {
            throw new Error(`Sample ${sampleNumber}: ${qualityError}. Rerecord only this sample.`);
        }
        await this.initialize(true);
        const diarized = await this.diarize(pcm, sampleRate);
        const significantSpeakers = new Set(
            diarized
                .filter((segment) => segment.endMs - segment.startMs >= 600)
                .map((segment) => segment.speakerId),
        );
        if (diarized.some((segment) => segment.overlap) || significantSpeakers.size > 1) {
            throw new Error(`Sample ${sampleNumber}: more than one speaker or overlapping speech was detected. Rerecord only this sample while nobody else is speaking.`);
        }
        return quality;
    }

    public async validateEnrollmentConsistency(
        acceptedSamples: Buffer[],
        candidate: Buffer,
        sampleNumber: number,
        sampleRate = SAMPLE_RATE,
    ): Promise<void> {
        if (!acceptedSamples.length) return;
        await this.initialize(false);
        const candidateEmbedding = this.computeEmbedding(candidate, sampleRate);
        const similarities = acceptedSamples.map((sample) => this.cosineSimilarity(
            this.computeEmbedding(sample, sampleRate),
            candidateEmbedding,
        ));
        if (similarities.some((similarity) => !Number.isFinite(similarity) || similarity < 0.45)) {
            throw new Error(`Sample ${sampleNumber}: the voice does not match the accepted sample${acceptedSamples.length > 1 ? 's' : ''}. Rerecord only this sample with the same speaker and microphone distance.`);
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
        // sherpa-onnx-node defaults to an external native ArrayBuffer for
        // performance. Electron does not allow that buffer type in this
        // process, so request a regular V8-owned Float32Array instead.
        return Array.from(this.extractor.compute(stream, false));
    }

    private pcmToFloat32(pcm: Buffer): Float32Array {
        const samples = new Float32Array(Math.floor(pcm.length / BYTES_PER_SAMPLE));
        for (let index = 0; index < samples.length; index += 1) {
            samples[index] = pcm.readInt16LE(index * BYTES_PER_SAMPLE) / 32768;
        }
        return samples;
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
