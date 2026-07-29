import type { ConversationIntent } from "./IntentClassifier";

export type GroundingPolicy = "confirmed" | "context_supported" | "live_limited" | "unknown" | "contradicted";

export interface GroundingConstraint {
    topic: string;
    policy: GroundingPolicy;
    reason: string;
    evidence: string[];
}

export interface GroundingProfile {
    currentQuestion: string | null;
    intent: ConversationIntent | null;
    relevantResumeFacts: string[];
    relevantJdRequirements: string[];
    relevantProjectFacts: string[];
    liveTranscriptFacts: string[];
    experienceConstraints: GroundingConstraint[];
    conflicts: string[];
    recommendedAnswerStrategy: string;
}

export interface GroundingValidation {
    valid: boolean;
    violations: string[];
}

interface BuildProfileParams {
    transcript: string;
    currentQuestion: string | null;
    intent?: ConversationIntent | null;
    resumeText?: string;
    jdText?: string;
    projectKnowledge?: string;
}

const TOPIC_PATTERNS: Array<{ topic: string; pattern: RegExp }> = [
    { topic: "production deployment", pattern: /\b(deploy|deployment|deployed|production|prod|serving|release|ship|hosted|api endpoint|batch job)\b/i },
    { topic: "production monitoring", pattern: /\b(monitor|monitoring|degradation|drift|baseline|distribution|observability|alert|latency|error rate|retrain|feedback loop)\b/i },
    { topic: "databricks or spark", pattern: /\b(databricks|spark|pyspark|dataframe|delta lake)\b/i },
    { topic: "ml model selection", pattern: /\b(model|training|testing|validation|baseline|accuracy|precision|recall|f1|auc|choose|selection)\b/i },
    { topic: "cloud or mlops tooling", pattern: /\b(mlflow|azure monitor|aws|gcp|kubernetes|docker|model registry|pipeline)\b/i },
];

const LIMITING_PATTERNS = [
    /\b(i\s+)?(never|haven't|have not|didn't|did not|don't|do not)\s+(personally\s+)?(work|worked|use|used|own|owned|deploy|deployed|build|built|do|done|handle|handled|manage|managed)/i,
    /\b(no|not much|limited|little)\s+(hands-on\s+)?(experience|exposure)/i,
    /\b(i\s+)?(can|could|would)\s+learn\b/i,
    /\b(only|mainly|mostly)\s+(in\s+)?(school|college|class|course|laptop|local|academic|small project)/i,
    /\bnot\s+(in\s+)?production\b/i,
];

const CONFIRMING_PATTERNS = [
    /\b(i\s+)?(worked|used|built|implemented|designed|trained|tested|validated|owned|led|created|developed)\b/i,
    /\b(my\s+(role|work|project|contribution)|i was responsible for)\b/i,
];

const RISKY_OWNERSHIP_PATTERNS: Array<{ label: string; pattern: RegExp; topicPattern?: RegExp }> = [
    {
        label: "claims production deployment ownership",
        pattern: /\b(i|we)\s+(personally\s+)?(deployed|owned|shipped|released|served|hosted|productionized)\b/i,
        topicPattern: /\b(deploy|deployment|production|serving|prod)\b/i,
    },
    {
        label: "claims production pipeline ownership",
        pattern: /\b(i|we)\s+(built|designed|implemented|owned)\s+[^.]{0,80}\b(production|inference|serving|deployment)\s+(pipeline|system|service|workflow)\b/i,
        topicPattern: /\b(deploy|deployment|production|serving|prod)\b/i,
    },
    {
        label: "claims company-specific production work",
        pattern: /\bat\s+[A-Z][A-Za-z0-9&.\- ]{1,40},?\s+(i|we)\s+(built|deployed|owned|implemented|designed|productionized)\b/i,
    },
    {
        label: "claims unsupported ML platform ownership",
        pattern: /\b(i|we)\s+(used|deployed|owned|implemented|configured)\s+[^.]{0,60}\b(mlflow|azure monitor|databricks model serving|chroma(?:db)?|langchain|langgraph)\b/i,
    },
];

export function buildInterviewGroundingProfile(params: BuildProfileParams): GroundingProfile {
    const transcript = params.transcript || "";
    const question = params.currentQuestion || extractLastInterviewerQuestion(transcript);
    const focusTerms = extractFocusTerms([question || "", params.jdText || "", params.resumeText || ""]);
    const userLines = extractRoleLines(transcript, "ME");

    const liveTranscriptFacts = selectRelevantLines(userLines, focusTerms, 8);
    const relevantResumeFacts = selectRelevantSentences(params.resumeText || "", focusTerms, 8);
    const relevantJdRequirements = selectRelevantSentences(params.jdText || "", focusTerms, 8);
    const relevantProjectFacts = selectRelevantSentences(params.projectKnowledge || "", focusTerms, 8);
    const experienceConstraints = extractExperienceConstraints(userLines, question || "");
    const conflicts = detectConflicts(experienceConstraints, [
        ...relevantResumeFacts,
        ...relevantProjectFacts,
    ]);

    return {
        currentQuestion: question,
        intent: params.intent || null,
        relevantResumeFacts,
        relevantJdRequirements,
        relevantProjectFacts,
        liveTranscriptFacts,
        experienceConstraints,
        conflicts,
        recommendedAnswerStrategy: buildRecommendedStrategy(params.intent || null, experienceConstraints, conflicts),
    };
}

export function formatGroundingProfileForPrompt(profile: GroundingProfile): string {
    return [
        "<balanced_grounding_profile>",
        "GROUNDING PRIORITY:",
        "1. Live transcript and the user's own live statements are the highest authority.",
        "2. Resume, JD, and project knowledge provide examples and wording only when they do not conflict with live statements.",
        "3. If experience is limited or contradicted, answer with an honest boundary plus a strong conceptual approach.",
        "4. Never turn a JD requirement into a personal achievement unless the resume/project context supports it.",
        "",
        `CURRENT QUESTION: ${profile.currentQuestion || "Not detected"}`,
        `DETECTED INTENT: ${profile.intent || "unknown"}`,
        `RECOMMENDED ANSWER STRATEGY: ${profile.recommendedAnswerStrategy}`,
        formatList("LIVE TRANSCRIPT FACTS", profile.liveTranscriptFacts),
        formatConstraints(profile.experienceConstraints),
        formatList("CONFLICTS TO RESPECT", profile.conflicts),
        formatList("RELEVANT RESUME FACTS", profile.relevantResumeFacts),
        formatList("RELEVANT JD REQUIREMENTS", profile.relevantJdRequirements),
        formatList("RELEVANT PROJECT FACTS", profile.relevantProjectFacts),
        "</balanced_grounding_profile>",
    ].join("\n");
}

export function validateInterviewAnswerGrounding(answer: string, profile: GroundingProfile): GroundingValidation {
    const violations: string[] = [];
    const contextText = [
        ...profile.relevantResumeFacts,
        ...profile.relevantProjectFacts,
        ...profile.liveTranscriptFacts,
    ].join("\n").toLowerCase();
    const productionLimited = hasLimitedTopic(profile, /\b(production|deployment|serving|prod)\b/i);
    const productionConflict = profile.conflicts.some((conflict) => /\b(production|deployment|serving|prod)\b/i.test(conflict));
    const limitedTopics = profile.experienceConstraints
        .filter((constraint) => constraint.policy === "live_limited" || constraint.policy === "contradicted")
        .map((constraint) => constraint.topic);

    for (const risky of RISKY_OWNERSHIP_PATTERNS) {
        const match = answer.match(risky.pattern);
        if (!match) {
            continue;
        }

        if (risky.label === "claims unsupported ML platform ownership") {
            const unsupportedTools = extractMentionedMlTools(answer)
                .filter((tool) => !contextText.includes(tool.toLowerCase()));
            if (unsupportedTools.length > 0) {
                violations.push(`${risky.label}: ${unsupportedTools.join(", ")}`);
            }
            continue;
        }

        if (risky.label === "claims company-specific production work") {
            const company = extractCompanyFromAtClaim(match[0]);
            const unsupportedCompany = company && !contextText.includes(company.toLowerCase());
            const answerMentionsProduction = /\b(production|inference|serving|deployment|deployed|productionized)\b/i.test(match[0]);
            if (unsupportedCompany || (answerMentionsProduction && (productionLimited || productionConflict))) {
                violations.push(risky.label);
            }
            continue;
        }

        const topicLimited = !risky.topicPattern || limitedTopics.some((topic) => risky.topicPattern!.test(topic));
        if (topicLimited || productionConflict) {
            violations.push(risky.label);
        }
    }

    if (productionLimited) {
        const productionOverclaim = /\b(my|our)\s+(production|deployed|serving|inference)\s+(pipeline|system|service|model)\b/i;
        if (productionOverclaim.test(answer)) {
            violations.push("uses possessive wording for limited production deployment experience");
        }
    }

    return {
        valid: violations.length === 0,
        violations: Array.from(new Set(violations)),
    };
}

function hasLimitedTopic(profile: GroundingProfile, pattern: RegExp): boolean {
    return profile.experienceConstraints.some((constraint) =>
        (constraint.policy === "live_limited" || constraint.policy === "contradicted") &&
        pattern.test(constraint.topic)
    );
}

function extractMentionedMlTools(answer: string): string[] {
    const tools = ["MLflow", "Azure Monitor", "Databricks Model Serving", "ChromaDB", "Chroma", "LangChain", "LangGraph"];
    return tools.filter((tool) => new RegExp(`\\b${escapeRegExp(tool)}\\b`, "i").test(answer));
}

function extractCompanyFromAtClaim(claim: string): string | null {
    const match = claim.match(/\bat\s+([A-Z][A-Za-z0-9&.\- ]{1,40}),?\s+(?:i|we)\s+/);
    return match?.[1]?.trim() || null;
}

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function buildGroundingRetryInstruction(profile: GroundingProfile, validation: GroundingValidation): string {
    return [
        "<grounding_guard_retry>",
        "Your previous answer made unsupported or contradicted first-person experience claims.",
        `VIOLATIONS: ${validation.violations.join("; ")}`,
        "Rewrite the answer now using the balanced grounding profile.",
        "If live transcript shows limited experience, explicitly phrase the boundary once and then give a strong practical approach.",
        "Do not claim ownership of deployment, production systems, company-specific projects, MLflow, Azure Monitor, Databricks Model Serving, ChromaDB, LangChain, or LangGraph unless the non-conflicting context explicitly supports it.",
        `CURRENT QUESTION: ${profile.currentQuestion || "Not detected"}`,
        "</grounding_guard_retry>",
    ].join("\n");
}

function extractLastInterviewerQuestion(transcript: string): string | null {
    const lines = transcript.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    for (let i = lines.length - 1; i >= 0; i--) {
        const match = lines[i].match(/^\[INTERVIEWER[^\]]*\]:\s*(.+)$/i);
        if (match?.[1]) {
            return match[1].trim();
        }
    }

    return null;
}

function extractRoleLines(transcript: string, role: "ME" | "INTERVIEWER"): string[] {
    const pattern = role === "ME"
        ? /^\[ME\]:\s*(.+)$/i
        : /^\[INTERVIEWER[^\]]*\]:\s*(.+)$/i;

    return transcript
        .split(/\r?\n/)
        .map((line) => line.trim().match(pattern)?.[1]?.trim())
        .filter((line): line is string => Boolean(line && line.length >= 4));
}

function extractFocusTerms(sources: string[]): string[] {
    const joined = sources.join(" ").toLowerCase();
    const terms = new Set<string>();

    for (const topic of TOPIC_PATTERNS) {
        if (topic.pattern.test(joined)) {
            terms.add(topic.topic);
        }
    }

    const words = joined.match(/\b[a-z][a-z0-9+#.-]{2,}\b/g) || [];
    for (const word of words) {
        if (!STOP_WORDS.has(word) && terms.size < 28) {
            terms.add(word);
        }
    }

    return Array.from(terms);
}

function selectRelevantLines(lines: string[], focusTerms: string[], maxCount: number): string[] {
    const scored = lines
        .map((line, index) => ({ line, index, score: scoreText(line, focusTerms) + (index / Math.max(lines.length, 1)) }))
        .filter((item) => item.score > 0.4)
        .sort((a, b) => b.score - a.score)
        .slice(0, maxCount)
        .sort((a, b) => a.index - b.index);

    return scored.map((item) => trimToLength(item.line, 260));
}

function selectRelevantSentences(text: string, focusTerms: string[], maxCount: number): string[] {
    if (!text.trim()) {
        return [];
    }

    const sentences = text
        .replace(/\r/g, "")
        .split(/(?<=[.!?])\s+|\n+/)
        .map((sentence) => sentence.trim())
        .filter((sentence) => sentence.length >= 12);

    return sentences
        .map((sentence, index) => ({ sentence, index, score: scoreText(sentence, focusTerms) }))
        .filter((item) => item.score > 0)
        .sort((a, b) => b.score - a.score || a.index - b.index)
        .slice(0, maxCount)
        .map((item) => trimToLength(item.sentence, 280));
}

function extractExperienceConstraints(userLines: string[], currentQuestion: string): GroundingConstraint[] {
    const constraints: GroundingConstraint[] = [];
    const questionTopics = TOPIC_PATTERNS
        .filter((topic) => topic.pattern.test(currentQuestion))
        .map((topic) => topic.topic);

    for (const line of userLines) {
        const lineTopics = TOPIC_PATTERNS
            .filter((topic) => topic.pattern.test(line))
            .map((topic) => topic.topic);
        const topics = lineTopics.length > 0 ? lineTopics : questionTopics;

        if (topics.length === 0) {
            continue;
        }

        if (LIMITING_PATTERNS.some((pattern) => pattern.test(line))) {
            for (const topic of topics) {
                constraints.push({
                    topic,
                    policy: "live_limited",
                    reason: "The user limited or denied hands-on experience in the live transcript.",
                    evidence: [trimToLength(line, 220)],
                });
            }
        } else if (CONFIRMING_PATTERNS.some((pattern) => pattern.test(line))) {
            for (const topic of topics) {
                constraints.push({
                    topic,
                    policy: "confirmed",
                    reason: "The user confirmed related experience in the live transcript.",
                    evidence: [trimToLength(line, 220)],
                });
            }
        }
    }

    return mergeConstraints(constraints);
}

function mergeConstraints(constraints: GroundingConstraint[]): GroundingConstraint[] {
    const byTopic = new Map<string, GroundingConstraint>();

    for (const constraint of constraints) {
        const existing = byTopic.get(constraint.topic);
        if (!existing) {
            byTopic.set(constraint.topic, { ...constraint, evidence: [...constraint.evidence] });
            continue;
        }

        if (constraint.policy === "live_limited" && existing.policy === "confirmed") {
            existing.policy = "contradicted";
            existing.reason = "The live transcript includes both related experience and a limitation; answer cautiously.";
        } else if (constraint.policy === "confirmed" && existing.policy === "live_limited") {
            existing.policy = "contradicted";
            existing.reason = "The live transcript includes both related experience and a limitation; answer cautiously.";
        }

        existing.evidence.push(...constraint.evidence);
        existing.evidence = Array.from(new Set(existing.evidence)).slice(0, 3);
    }

    return Array.from(byTopic.values());
}

function detectConflicts(constraints: GroundingConstraint[], contextFacts: string[]): string[] {
    const conflicts: string[] = [];
    const combinedContext = contextFacts.join("\n");

    for (const constraint of constraints) {
        if (constraint.policy !== "live_limited" && constraint.policy !== "contradicted") {
            continue;
        }

        const topic = TOPIC_PATTERNS.find((candidate) => candidate.topic === constraint.topic);
        if (topic && topic.pattern.test(combinedContext)) {
            conflicts.push(`${constraint.topic}: live transcript limits this experience, so static context can only be used cautiously.`);
        }
    }

    return conflicts;
}

function buildRecommendedStrategy(
    intent: ConversationIntent | null,
    constraints: GroundingConstraint[],
    conflicts: string[]
): string {
    const hasLimited = constraints.some((constraint) => constraint.policy === "live_limited" || constraint.policy === "contradicted");

    if (hasLimited || conflicts.length > 0) {
        return "Use an honest experience boundary first, then give a strong practical answer using transferable knowledge and JD terminology.";
    }

    if (intent === "technology_experience" || intent === "project_deep_dive" || intent === "behavioral") {
        return "Use the strongest non-conflicting resume or project example, then connect it to the current question and target role.";
    }

    if (intent === "technical_concept" || intent === "system_design") {
        return "Answer the concept directly, then add one relevant non-conflicting example or role-aligned detail.";
    }

    return "Answer directly with the strongest non-conflicting live and static context.";
}

function scoreText(text: string, focusTerms: string[]): number {
    const lower = text.toLowerCase();
    let score = 0;

    for (const term of focusTerms) {
        if (term.length >= 3 && lower.includes(term.toLowerCase())) {
            score += term.includes(" ") ? 2 : 1;
        }
    }

    for (const topic of TOPIC_PATTERNS) {
        if (topic.pattern.test(lower)) {
            score += 2;
        }
    }

    return score;
}

function formatList(label: string, values: string[]): string {
    if (values.length === 0) {
        return `${label}:\n- None detected.`;
    }

    return `${label}:\n${values.map((value) => `- ${value}`).join("\n")}`;
}

function formatConstraints(constraints: GroundingConstraint[]): string {
    if (constraints.length === 0) {
        return "LIVE EXPERIENCE CONSTRAINTS:\n- None detected.";
    }

    return [
        "LIVE EXPERIENCE CONSTRAINTS:",
        ...constraints.map((constraint) => {
            const evidence = constraint.evidence.length > 0 ? ` Evidence: ${constraint.evidence.join(" | ")}` : "";
            return `- ${constraint.topic}: ${constraint.policy}. ${constraint.reason}${evidence}`;
        }),
    ].join("\n");
}

function trimToLength(value: string, maxLength: number): string {
    const compact = value.replace(/\s+/g, " ").trim();
    if (compact.length <= maxLength) {
        return compact;
    }

    return `${compact.slice(0, maxLength - 3).trim()}...`;
}

const STOP_WORDS = new Set([
    "the",
    "and",
    "for",
    "with",
    "that",
    "this",
    "you",
    "your",
    "are",
    "was",
    "were",
    "have",
    "has",
    "had",
    "from",
    "about",
    "what",
    "how",
    "why",
    "when",
    "where",
    "can",
    "could",
    "would",
    "should",
    "into",
    "onto",
    "than",
    "then",
    "they",
    "them",
    "their",
    "our",
    "ours",
    "not",
    "but",
    "all",
    "any",
    "each",
    "more",
    "most",
    "some",
    "such",
    "like",
    "just",
    "really",
]);
