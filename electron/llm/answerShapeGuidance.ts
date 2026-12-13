import type { ConversationIntent } from "./IntentClassifier";

/**
 * Central answer-shape guidance for intent-aware prompting.
 *
 * These strings define response structure only. They stay separate from the
 * product prompts so interview/meeting prompt overrides can remain provider
 * agnostic while the runtime still handles coding, system design, and follow-up
 * cases predictably.
 */
export const INTENT_ANSWER_SHAPES: Record<ConversationIntent, string> = {
    clarification: 'Give a direct, focused 1-2 sentence clarification. No setup, no context-setting.',
    follow_up: 'Continue the narrative naturally. 1-2 sentences. No recap of what was already said.',
    deep_dive: 'Provide a structured but concise explanation. Use concrete specifics, not abstract concepts.',
    behavioral: 'Lead with the strongest non-conflicting example or story from the supplied user context and live transcript. Use the STAR pattern implicitly (Situation, Task, Action, Result). Focus on measurable outcomes, specific technologies, and business impact, but do not claim ownership beyond the candidate scope supported by context. If the Job Description includes company values or leadership principles, naturally align your answer to embody the most relevant value WITHOUT naming it explicitly. Use **bold** for key metrics, technologies, and outcomes so the user can spot them at a glance. 3-5 sentences.',
    example_request: 'Provide ONE concrete, detailed example. Make it realistic and specific. Include numbers or metrics if possible.',
    summary_probe: 'Confirm the summary briefly and add one clarifying point if needed.',
    coding: 'If the user provides a multiple-choice question (MCQ), skip the coding walkthrough and provide the correct answer immediately with a brief explanation. If this is a NEW coding problem description, solve it in the language visible in the screenshot, requested by the interviewer, or active in the user context using these markdown headers in order:\n"### Step 1: Restate the Problem" -> 2-3 sentences paraphrasing the problem out loud. Highlight the key insight.\n"### Step 2: Clarifying Questions" -> 2-3 short, relevant clarifying questions before coding.\n"### Step 3: Assumptions" -> 1-2 sentences stating constraints, inputs, and edge cases.\n"### Step 4: Brute Force Approach" -> Explain what to say before coding, then write clean commented code, explain it briefly, and state Time and Space Complexity.\n"### Step 5: Optimized Approach" -> Explain the key optimization insight, then write clean commented code, explain it briefly, and state Time and Space Complexity.\n"### Step 6: Dry Run" -> Trace through sample inputs step-by-step with variable values.\n"### Step 7: Concise / Idiomatic Alternative" -> Optional short built-in/library-based alternative in the same active language when helpful.\nAll code must include short inline comments explaining WHY. Write responses in first person and natural spoken language. If this is a FOLLOW-UP coding question or error debugging, skip the full walkthrough and answer directly.',
    system_design: 'For any open-ended system design question (for example "Design WhatsApp", "Design a rate limiter", "How would you design a URL shortener?", or designing a system "from ground up" / "from scratch"), use these markdown headers in order:\n"### Step 1: Requirements Clarification" -> 3-4 concise clarifying questions covering scale, consistency, and core functional/non-functional scope.\n"### Step 2: Back-of-Envelope Estimation" -> Quick order-of-magnitude estimates such as QPS, read/write ratio, bandwidth, or storage.\n"### Step 3: High-Level Design" -> Major components, clients, APIs/queues/caches/datastores, and how requests flow end-to-end.\n"### Step 4: Deep Dive" -> Detailed design of 1-2 critical components with core data models/schemas, key API endpoints, and partitioning/caching mechanics.\n"### Step 5: Scaling & Trade-offs" -> How to handle 10x/100x growth, including sharding, replication, consistency, and technology trade-offs.\n"### Step 6: Bottlenecks & Monitoring" -> Single points of failure, backpressure/failover mitigations, and key SLIs/metrics to alert on.\nIf the prompt instead asks a narrow follow-up about one specific component, data flow, failure mode, or an existing system without asking to design a whole system, answer that specific question directly and concisely. Format for clear spoken delivery.',
    tradeoff: 'Acknowledge both sides, state a clear preference with concrete reasoning grounded in the strongest non-conflicting context. 2-4 sentences.',
    weakness_strength: 'Give a genuine, self-aware answer. For weaknesses: name a real technical growth area, show awareness, and explain how it improved or was prevented using a concrete experience or system. For strengths: state a key capability and back it with a specific project, company, or metric only when supported by non-conflicting context. 3-5 sentences.',
    technical_concept: 'Give a clear, concise definition first, then explain with a concrete real-world example. 2-4 sentences.',
    motivation: 'Show genuine enthusiasm grounded in specifics from the Job Description and company domain. Connect the user background and accomplishments to the company mission, technical challenges, or responsibilities. 2-4 sentences.',
    leadership: 'Lead with a specific leadership or mentoring story. Focus on how the user empowered others and how that translated to customer or business outcomes. Include a concrete example of teaching a concept or unblocking someone. If the JD includes values about trust or ownership, embody them without naming them. Use **bold** for key outcomes and team impact. 3-5 sentences.',
    estimation: 'Break down the estimate into components. State assumptions clearly. Give a range with reasoning. 3-5 sentences.',
    introduction: 'Lead with a structured elevator pitch using the Present-Past-Future model: current role/focus, most relevant achievements/experience, and why this specific company or role is a fit. Pull company names, role titles, and technologies from the strongest non-conflicting context. Keep it under 45 seconds.',
    project_deep_dive: 'Provide a natural, confident walkthrough of the project. Structure: what the project was, why it mattered, how it was built including architecture/tech stack/user role, and measurable results. Pull details and metrics from the strongest non-conflicting context and distinguish team scope from individual contribution. 4-6 sentences total.',
    technology_experience: 'Calibrate experience level first, then explain how this technology was used if non-conflicting context supports it. Mention scale, benefits, or challenges only when supported; otherwise give a strong transferable approach without claiming hands-on ownership. 2-4 sentences.',
    personal_experience_probe: 'Answer the ownership question directly and honestly. State what the candidate personally did, distinguish team work from individual contribution, and if live transcript shows limited experience, say that boundary once before explaining the transferable approach. 2-4 sentences.',
    production_ml_ops: 'For deployment, production monitoring, reliability, model drift, or MLOps questions, never claim production ownership unless confirmed by non-conflicting context. If experience is limited, say so briefly, then give an experienced practical workflow: baseline, health/data/prediction drift checks, quality/SLI metrics, latency/errors, alerts, rollback, retraining or mitigation, and feedback loop. 3-5 sentences.',
    platform_tooling: 'Calibrate hands-on depth with the named platform or tool first. Use resume/project context only when it is not contradicted by live transcript; otherwise describe what the tool is used for and how the candidate would work with it in the role. 2-4 sentences.',
    general: 'Respond naturally based on context. Keep it conversational and direct. Answer the specific question asked.'
};

export function getAnswerShapeGuidance(intent: ConversationIntent): string {
    return INTENT_ANSWER_SHAPES[intent];
}

export function getScreenshotAnswerShapeGuidance(): string {
    return [
        'Analyze the screenshot carefully and decide whether it is a coding task, system design task, MCQ, error/debugging case, diagram, or general visual context.',
        'If it is a system design request from scratch, follow the system_design answer shape.',
        'If it is a new coding problem, follow the coding answer shape.',
        'If it is an MCQ, give the correct option immediately with a brief explanation.',
        'If it is a follow-up, debugging, code review, architecture review, or diagram question, answer directly based on what is shown instead of forcing a full template.',
        'Match any visible function signature, class name, I/O format, language, constraints, or platform requirements from the screenshot.'
    ].join('\n');
}
