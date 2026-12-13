export const VOICE_ENROLLMENT_SAMPLE_DURATION_SECONDS = 8;

export const VOICE_ENROLLMENT_SENTENCES = [
    "Today I'm speaking at my normal pace so the application can learn the tone, rhythm, and texture of my voice.",
    'Project discussions often contain numbers, technical terms, short questions, and longer explanations about important decisions and expected results for the team.',
    'When another person speaks from my laptop, keep their words separate and identify only this voice as mine during the meeting.',
] as const;

export interface VoiceEnrollmentStep {
    completed: boolean;
    sampleNumber: number;
    sentence: string | null;
}

export function getVoiceEnrollmentStep(sampleCount: number): VoiceEnrollmentStep {
    const completedSamples = Math.max(
        0,
        Math.min(VOICE_ENROLLMENT_SENTENCES.length, Math.floor(sampleCount)),
    );
    const completed = completedSamples === VOICE_ENROLLMENT_SENTENCES.length;

    return {
        completed,
        sampleNumber: completed ? VOICE_ENROLLMENT_SENTENCES.length : completedSamples + 1,
        sentence: completed ? null : VOICE_ENROLLMENT_SENTENCES[completedSamples],
    };
}
