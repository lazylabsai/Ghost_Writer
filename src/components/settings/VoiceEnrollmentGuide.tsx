import React, { useEffect, useRef, useState } from 'react';
import { Check, Loader2, Mic, RotateCcw } from 'lucide-react';
import {
    getVoiceEnrollmentStep,
    VOICE_ENROLLMENT_SAMPLE_DURATION_SECONDS,
    VOICE_ENROLLMENT_SENTENCES,
} from '../../lib/voiceEnrollmentGuidance';

interface VoiceEnrollmentGuideProps {
    sampleCount: number;
    busy: boolean;
    onRecord: () => Promise<void>;
    onEnroll: () => Promise<void>;
    onStartOver: () => Promise<void>;
}

export const VoiceEnrollmentGuide: React.FC<VoiceEnrollmentGuideProps> = ({
    sampleCount,
    busy,
    onRecord,
    onEnroll,
    onStartOver,
}) => {
    const [recordingSecondsLeft, setRecordingSecondsLeft] = useState<number | null>(null);
    const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const step = getVoiceEnrollmentStep(sampleCount);

    const stopTimer = () => {
        if (timerRef.current) {
            clearInterval(timerRef.current);
            timerRef.current = null;
        }
    };

    useEffect(() => () => stopTimer(), []);

    const recordCurrentSample = async () => {
        if (busy || step.completed) return;

        const startedAt = Date.now();
        setRecordingSecondsLeft(VOICE_ENROLLMENT_SAMPLE_DURATION_SECONDS);
        stopTimer();
        timerRef.current = setInterval(() => {
            const elapsedSeconds = (Date.now() - startedAt) / 1000;
            setRecordingSecondsLeft(Math.max(
                0,
                Math.ceil(VOICE_ENROLLMENT_SAMPLE_DURATION_SECONDS - elapsedSeconds),
            ));
        }, 200);

        try {
            await onRecord();
        } finally {
            stopTimer();
            setRecordingSecondsLeft(null);
        }
    };

    const recording = recordingSecondsLeft !== null;

    return (
        <div className="space-y-3 rounded-xl border border-border-subtle bg-bg-input p-3">
            <div className="flex items-center justify-between gap-3">
                <div>
                    <span className="block text-xs font-bold text-text-primary">
                        {step.completed ? 'Voice samples complete' : `Sample ${step.sampleNumber} of 3`}
                    </span>
                    <span className="mt-0.5 block text-[10px] text-text-tertiary">
                        {step.completed
                            ? 'Create your encrypted voice profile to finish.'
                            : `Read the sentence naturally for ${VOICE_ENROLLMENT_SAMPLE_DURATION_SECONDS} seconds.`}
                    </span>
                </div>
                <div className="flex gap-1" aria-label={`${sampleCount} of 3 voice samples recorded`}>
                    {VOICE_ENROLLMENT_SENTENCES.map((_, index) => (
                        <span
                            key={index}
                            className={`h-1.5 w-6 rounded-full ${
                                index < sampleCount ? 'bg-emerald-400' : 'bg-white/10'
                            }`}
                        />
                    ))}
                </div>
            </div>

            {step.sentence ? (
                <blockquote className={`rounded-lg border px-3 py-3 text-xs leading-relaxed transition-colors ${
                    recording
                        ? 'border-red-400/40 bg-red-500/10 text-white'
                        : 'border-white/10 bg-bg-card text-text-secondary'
                }`}>
                    “{step.sentence}”
                </blockquote>
            ) : (
                <div className="flex items-center gap-2 rounded-lg bg-emerald-500/10 px-3 py-3 text-xs text-emerald-200">
                    <Check size={14} />
                    All three samples were recorded.
                </div>
            )}

            <div className="grid grid-cols-[1fr_auto] gap-2">
                <button
                    type="button"
                    onClick={() => void recordCurrentSample()}
                    disabled={busy || step.completed}
                    className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-bold text-white transition-colors disabled:opacity-40 ${
                        recording ? 'bg-red-500' : 'bg-bg-elevated hover:bg-white/10'
                    }`}
                >
                    {recording ? <Loader2 size={14} className="animate-spin" /> : <Mic size={14} />}
                    {recording
                        ? recordingSecondsLeft > 0
                            ? `Recording... ${recordingSecondsLeft}s`
                            : 'Finishing recording...'
                        : step.completed
                            ? 'Samples recorded'
                            : `Record sample ${step.sampleNumber} of 3`}
                </button>
                <button
                    type="button"
                    onClick={() => void onEnroll()}
                    disabled={busy || !step.completed}
                    className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-white disabled:opacity-40"
                >
                    Enroll
                </button>
            </div>

            {sampleCount > 0 && (
                <button
                    type="button"
                    onClick={() => void onStartOver()}
                    disabled={busy}
                    className="flex items-center gap-1.5 text-[10px] font-bold text-text-tertiary transition-colors hover:text-text-primary disabled:opacity-40"
                >
                    <RotateCcw size={11} />
                    Start over with new samples
                </button>
            )}

            <p className="text-[9px] leading-relaxed text-text-tertiary" aria-live="polite">
                {recording
                    ? 'Recording now. Keep speaking until the countdown finishes.'
                    : 'Use your normal meeting voice in a quiet room and keep the same distance from the microphone.'}
            </p>
        </div>
    );
};
