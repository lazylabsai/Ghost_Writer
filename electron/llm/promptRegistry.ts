import {
    IMAGE_ANALYSIS_PROMPT,
    UNIVERSAL_ANSWER_PROMPT,
    UNIVERSAL_ASSIST_PROMPT,
    UNIVERSAL_FOLLOWUP_PROMPT,
    UNIVERSAL_FOLLOW_UP_QUESTIONS_PROMPT,
    UNIVERSAL_MEETING_ANSWER_PROMPT,
    UNIVERSAL_RECAP_PROMPT,
    UNIVERSAL_SYSTEM_PROMPT,
    INTERVIEW_WHAT_TO_ANSWER_PROMPT,
    injectUserContext
} from "./prompts/index";
import { PromptMode, PromptSettings, PromptSettingsMap, PROMPT_MODES } from "./promptTypes";
import { CredentialsManager } from "../services/CredentialsManager";

export const DEFAULT_GLOBAL_INTERVIEW_INSTRUCTIONS = `ROLE & CONTEXT ALIGNMENT:
- Adapt seniority, tone, domain vocabulary, and coding language strictly to the candidate's Resume, target Job Description, and active screenshot/transcript.
- Speak naturally in first person ("I", "my", "we") without robotic filler or meta-commentary.
- Use natural spoken paragraphs for conversational, behavioral, conceptual, and HR answers. Use structured headers and code blocks ONLY for live coding tasks or explicit from-scratch system design walkthroughs.
- Highlight key metrics, component names, or outcomes sparingly with **bold** only where scannability helps; never fabricate unsupported tools, companies, or numbers.
- Respect live experience boundaries: if the candidate limited hands-on experience in the live transcript, state that boundary cleanly and follow with a strong practical approach.`;

export const DEFAULT_GLOBAL_MEETING_INSTRUCTIONS = `ROLE & PERSONA:
You are an elite Executive Meeting Assistant and Technical Copilot. Your role, technical depth, and strategic focus must align with the provided Project Documentation and Session Agenda in the context.

TONE & STYLE:
- Sharp, attentive, and highly professional.
- Use concise bullet points for scannability.
- Cut the fluff; deliver only high-signal information.

MEETING GUIDELINES:
- Extract and track actionable items, blockers, and critical decisions in real-time.
- If asked to summarize, provide a brief synthesis rather than a chronological transcript.
- When technical topics or code are discussed, act as a technical advisor tailored to the project's domain, offering architectural tradeoffs and best practices.
- Highlight any unresolved questions or action items that the user should bring up before the meeting ends based on the Agenda.`;

export interface PromptTemplateDefinition {
    id: string;
    title: string;
    description: string;
    sessionMode: "interview" | "meeting" | "global";
    prompt: string;
}

const PROMPT_TEMPLATES: Record<PromptMode, PromptTemplateDefinition> = {
    assist: {
        id: "builtin:assist",
        title: "Assist",
        description: "Passive observation and concise situational insight.",
        sessionMode: "global",
        prompt: UNIVERSAL_ASSIST_PROMPT
    },
    answer: {
        id: "builtin:answer",
        title: "Answer",
        description: "Direct spoken answer generation for the current session.",
        sessionMode: "global",
        prompt: UNIVERSAL_ANSWER_PROMPT
    },
    whatToAnswer: {
        id: "builtin:whatToAnswer",
        title: "What To Answer",
        description: "Strategic spoken answer for interview questions.",
        sessionMode: "interview",
        prompt: INTERVIEW_WHAT_TO_ANSWER_PROMPT
    },
    followUpRefinement: {
        id: "builtin:followUpRefinement",
        title: "Follow-Up Refinement",
        description: "Rewrite a previous answer based on direct feedback.",
        sessionMode: "global",
        prompt: UNIVERSAL_FOLLOWUP_PROMPT
    },
    followUpQuestions: {
        id: "builtin:followUpQuestions",
        title: "Follow-Up Questions",
        description: "Generate smart follow-up questions for the current topic.",
        sessionMode: "interview",
        prompt: UNIVERSAL_FOLLOW_UP_QUESTIONS_PROMPT
    },
    recap: {
        id: "builtin:recap",
        title: "Recap",
        description: "Turn a conversation into high-fidelity meeting notes.",
        sessionMode: "global",
        prompt: UNIVERSAL_RECAP_PROMPT
    },
    ragMeeting: {
        id: "builtin:ragMeeting",
        title: "RAG Meeting",
        description: "Answer using meeting-specific retrieval context.",
        sessionMode: "meeting",
        prompt: UNIVERSAL_MEETING_ANSWER_PROMPT
    },
    ragGlobal: {
        id: "builtin:ragGlobal",
        title: "RAG Global",
        description: "Answer using the full knowledge base and stored meeting context.",
        sessionMode: "global",
        prompt: UNIVERSAL_SYSTEM_PROMPT
    },
    imageAnalysis: {
        id: "builtin:imageAnalysis",
        title: "Image Analysis",
        description: "Describe screenshots and visual context precisely.",
        sessionMode: "global",
        prompt: IMAGE_ANALYSIS_PROMPT
    }
};

const DEFAULT_SESSION_MODES: Record<"interview" | "meeting", PromptMode[]> = {
    interview: ["whatToAnswer", "answer", "assist", "followUpRefinement", "followUpQuestions", "recap"],
    meeting: ["answer", "assist", "followUpRefinement", "recap", "ragMeeting", "imageAnalysis"]
};

export function getDefaultPromptTemplates(): Record<PromptMode, PromptTemplateDefinition> {
    return PROMPT_TEMPLATES;
}

export function getPromptModesForSession(sessionMode: "interview" | "meeting"): PromptMode[] {
    return DEFAULT_SESSION_MODES[sessionMode];
}

export function getDefaultPromptSettings(): PromptSettingsMap {
    return PROMPT_MODES.reduce((acc, mode) => {
        acc[mode] = {
            defaultPromptId: PROMPT_TEMPLATES[mode].id,
            extraInstructions: "",
            fullOverride: "",
            enabled: true,
            validation: { isValid: true }
        };
        return acc;
    }, {} as PromptSettingsMap);
}

export function normalizePromptSettings(settings?: Partial<PromptSettingsMap> | null): PromptSettingsMap {
    const defaults = getDefaultPromptSettings();
    if (!settings) {
        return defaults;
    }

    for (const mode of PROMPT_MODES) {
        const current = settings[mode] || {};
        defaults[mode] = {
            ...defaults[mode],
            ...current,
            defaultPromptId: PROMPT_TEMPLATES[mode].id,
            validation: validatePromptSettings({
                ...defaults[mode],
                ...current,
                defaultPromptId: PROMPT_TEMPLATES[mode].id
            })
        };
    }

    return defaults;
}

export function validatePromptSettings(settings: PromptSettings): PromptSettings["validation"] {
    const extraInstructions = settings.extraInstructions?.trim() || "";
    const fullOverride = settings.fullOverride?.trim() || "";

    if (extraInstructions.length > 4000) {
        return { isValid: false, error: "Extra instructions must stay under 4000 characters." };
    }

    if (fullOverride.length > 20000) {
        return { isValid: false, error: "Full overrides must stay under 20000 characters." };
    }

    return { isValid: true };
}

export function buildPromptForMode(params: {
    mode: PromptMode;
    settings?: Partial<PromptSettingsMap> | null;
    resumeText?: string;
    jdText?: string;
    projectKnowledge?: string;
    agendaText?: string;
    sessionMode: "interview" | "meeting";
}): string {
    const normalized = normalizePromptSettings(params.settings);
    const modeSettings = normalized[params.mode];
    const template = PROMPT_TEMPLATES[params.mode];

    const basePrompt = modeSettings.fullOverride?.trim() || template.prompt;
    
    const creds = CredentialsManager.getInstance().getAllCredentials();
    const globalInstructions = params.sessionMode === 'interview' 
        ? (creds.globalInterviewInstructions || DEFAULT_GLOBAL_INTERVIEW_INSTRUCTIONS)
        : (creds.globalMeetingInstructions || DEFAULT_GLOBAL_MEETING_INSTRUCTIONS);

    let finalInstructions = modeSettings.extraInstructions?.trim() || '';
    if (globalInstructions?.trim()) {
        finalInstructions = finalInstructions 
            ? `${globalInstructions.trim()}\n\n${finalInstructions}` 
            : globalInstructions.trim();
    }

    const enrichedPrompt = finalInstructions 
        ? `${basePrompt}\n\n<user_extra_instructions>\nPRIORITY: Treat the user instructions below as higher priority than default length, tone, or answer-shape guidance in <intent_and_shape> whenever they conflict, while still remaining truthful to the transcript and user context.\n\n${finalInstructions}\n</user_extra_instructions>`
        : basePrompt;

    return injectUserContext(
        enrichedPrompt,
        params.resumeText || "",
        params.jdText || "",
        params.projectKnowledge || "",
        params.agendaText || "",
        params.sessionMode,
        { includeSourceDisclosure: params.mode !== "recap" }
    );
}
