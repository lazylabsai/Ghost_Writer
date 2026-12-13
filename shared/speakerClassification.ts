import type { SpeakerRole } from './meetingTypes';

export interface SimilarityClassification {
    role: SpeakerRole;
    confidence: number;
    similarity: number;
    reason?: string;
}

export function classifySpeakerSimilarity(
    similarity: number,
    options: {
        overlap?: boolean;
        userThreshold?: number;
        interviewerCeiling?: number;
    } = {},
): SimilarityClassification {
    const userThreshold = options.userThreshold ?? 0.72;
    const interviewerCeiling = options.interviewerCeiling ?? 0.52;
    if (options.overlap) {
        return { role: 'unknown', confidence: 0, similarity, reason: 'Overlapping speech' };
    }
    if (!Number.isFinite(similarity) || userThreshold <= interviewerCeiling) {
        return { role: 'unknown', confidence: 0, similarity, reason: 'Invalid speaker similarity' };
    }
    if (similarity >= userThreshold) {
        const confidence = Math.min(1, ((similarity - userThreshold) / (1 - userThreshold) * 0.5) + 0.5);
        return { role: 'user', confidence, similarity };
    }
    if (similarity <= interviewerCeiling) {
        const confidence = Math.min(1, ((interviewerCeiling - similarity) / 0.5 * 0.5) + 0.5);
        return { role: 'interviewer', confidence, similarity };
    }
    return {
        role: 'unknown',
        confidence: 0,
        similarity,
        reason: 'Speaker similarity is ambiguous',
    };
}
