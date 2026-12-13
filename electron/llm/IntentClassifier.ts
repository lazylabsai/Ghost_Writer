// electron/llm/IntentClassifier.ts
// Lightweight intent classification for "What should I say?"

import { INTENT_ANSWER_SHAPES } from "./answerShapeGuidance";

export type ConversationIntent =
    | 'clarification'
    | 'follow_up'
    | 'deep_dive'
    | 'behavioral'
    | 'example_request'
    | 'summary_probe'
    | 'coding'
    | 'system_design'
    | 'tradeoff'
    | 'weakness_strength'
    | 'technical_concept'
    | 'motivation'
    | 'leadership'
    | 'estimation'
    | 'introduction'
    | 'project_deep_dive'
    | 'technology_experience'
    | 'personal_experience_probe'
    | 'production_ml_ops'
    | 'platform_tooling'
    | 'general';

export interface IntentResult {
    intent: ConversationIntent;
    confidence: number;
    answerShape: string;
}

function shape(intent: ConversationIntent): string {
    return INTENT_ANSWER_SHAPES[intent];
}

function detectIntentByPattern(lastInterviewerTurn: string): IntentResult | null {
    const text = lastInterviewerTurn.toLowerCase().trim();

    if (/(tell me about yourself|walk me through your background|walk me through your resume|introduce yourself|about your background|about yourself)/i.test(text)) {
        return { intent: 'introduction', confidence: 0.95, answerShape: shape('introduction') };
    }

    if (/(tell me about a project|tell me about the project|explain your work on|walk me through the architecture of|how did you implement|your role in|project from your resume|project you worked on)/i.test(text)) {
        return { intent: 'project_deep_dive', confidence: 0.95, answerShape: shape('project_deep_dive') };
    }

    if (/(did you personally|what did you personally|what was your contribution|what exactly did you do|what did you own|your individual contribution|were you responsible for|did you own|have you ever worked on|have you worked on|did you work on)/i.test(text)) {
        return { intent: 'personal_experience_probe', confidence: 0.93, answerShape: shape('personal_experience_probe') };
    }

    if (/(?:how would you (?:design|architect|build)|(?:design|architect)\s+(?:a|an|the)?\s*(?:[\w-]+\s+){0,3}(?:system|service|platform|architecture|engine|pipeline|rate[- ]?limiter|url[- ]?shortener|news[- ]?feed|chat(?:\s+app)?|notification\s+system|search\s+engine|distributed\s+cache|web\s+crawler|whatsapp|twitter|uber|instagram|youtube|netflix|dropbox|ticketmaster|slack|spotify))\b/i.test(text)) {
        return { intent: 'system_design', confidence: 0.94, answerShape: shape('system_design') };
    }

    if (/(deploy|deployment|deployed|production|prod|model serving|inference pipeline|monitor.*model|model.*monitor|model degradation|data drift|feature drift|prediction drift|input distribution|output distribution|baseline.*production|retrain|rollback|mlops|model registry)/i.test(text)) {
        return { intent: 'production_ml_ops', confidence: 0.92, answerShape: shape('production_ml_ops') };
    }

    if (/(databricks|spark|pyspark|dataframe|delta lake|mlflow|azure monitor|chroma(?:db)?|langchain|langgraph|kubernetes|docker|airflow|kubeflow|sagemaker|vertex ai|snowflake|terraform|kafka|redis|postgres(?:ql)?|mongodb|graphql|react|angular|vue|next\.js|node\.js|spring boot|django|fastapi|salesforce|figma|tableau|power bi|bigquery|dbt|prometheus|grafana|aws|gcp|azure)/i.test(text)) {
        return { intent: 'platform_tooling', confidence: 0.9, answerShape: shape('platform_tooling') };
    }

    if (/(can you explain|what do you mean|clarify|could you elaborate on that specific)/i.test(text)) {
        return { intent: 'clarification', confidence: 0.9, answerShape: shape('clarification') };
    }

    if (/(write code|program|implement|function for|algorithm|how to code|setup a .* project|using .* library|debug this|snippet|boilerplate|example of .* in .*|optimize|refactor|best practice for .* code|utility method|component for|logic for)/i.test(text)) {
        return { intent: 'coding', confidence: 0.9, answerShape: shape('coding') };
    }

    if (/(design a|architect|scale|system design|how would you build|high level design|microservice|distributed|load balanc|database schema|api design|design.*system|control plane|data plane|pipeline|workflow|event.driven|cqrs)/i.test(text)) {
        return { intent: 'system_design', confidence: 0.9, answerShape: shape('system_design') };
    }

    if (/(what happened|then what|and after that|what.s next|how did that go)/i.test(text)) {
        return { intent: 'follow_up', confidence: 0.85, answerShape: shape('follow_up') };
    }

    if (/(tell me more|dive deeper|explain further|walk me through|how does that work)/i.test(text)) {
        return { intent: 'deep_dive', confidence: 0.85, answerShape: shape('deep_dive') };
    }

    if (/(weakness|strength|biggest challenge|area.*improve|what.*struggle|difficult.*experience|failure|mistake.*made|learn from|conflict|disagree)/i.test(text)) {
        return { intent: 'weakness_strength', confidence: 0.9, answerShape: shape('weakness_strength') };
    }

    if (/(experience with|have you used|hands-on with|worked with|familiar with|your background in|how much.*experience|your experience with)/i.test(text)) {
        return { intent: 'technology_experience', confidence: 0.9, answerShape: shape('technology_experience') };
    }

    if (/(give me an example|tell me about a time|describe a situation|when have you|share an experience)/i.test(text)) {
        return { intent: 'behavioral', confidence: 0.9, answerShape: shape('behavioral') };
    }

    if (/(for example|concrete example|specific instance|like what|such as)/i.test(text)) {
        return { intent: 'example_request', confidence: 0.85, answerShape: shape('example_request') };
    }

    if (/(so to summarize|in summary|so basically|so you.re saying|let me make sure)/i.test(text)) {
        return { intent: 'summary_probe', confidence: 0.85, answerShape: shape('summary_probe') };
    }

    if (/(tradeoff|trade.off|pros and cons|compare|versus|vs |which.*prefer|which.*choose|advantage|disadvantage|when would you use|difference between)/i.test(text)) {
        return { intent: 'tradeoff', confidence: 0.85, answerShape: shape('tradeoff') };
    }

    if (/(why.*want.*work|why.*interest|why.*role|why.*company|why.*position|what attracts you|what draws you|why.*leave|why.*looking|what motivates)/i.test(text)) {
        return { intent: 'motivation', confidence: 0.9, answerShape: shape('motivation') };
    }

    if (/(lead.*team|manage.*team|mentor|how do you lead|leadership style|delegate|how.*manage.*people|cross.functional|stakeholder)/i.test(text)) {
        return { intent: 'leadership', confidence: 0.85, answerShape: shape('leadership') };
    }

    if (/(how long|estimate|timeline|how.*many.*days|effort|how.*would.*scope|story points|sprint|how.*plan)/i.test(text)) {
        return { intent: 'estimation', confidence: 0.8, answerShape: shape('estimation') };
    }

    if (/(what is|explain|define|how does.*work|what are|describe.*concept|walk me through the concept|principle|paradigm|methodology|approach to)/i.test(text)) {
        return { intent: 'technical_concept', confidence: 0.8, answerShape: shape('technical_concept') };
    }

    return null;
}

function detectIntentByContext(
    recentTranscript: string,
    assistantMessageCount: number
): IntentResult {
    if (assistantMessageCount >= 2) {
        const lines = recentTranscript.split('\n');
        const interviewerLines = lines.filter(line => line.includes('[INTERVIEWER'));
        const lastInterviewerLine = interviewerLines[interviewerLines.length - 1] || '';

        if (lastInterviewerLine.length < 50) {
            return { intent: 'follow_up', confidence: 0.7, answerShape: shape('follow_up') };
        }
    }

    return { intent: 'general', confidence: 0.5, answerShape: shape('general') };
}

export function classifyIntent(
    lastInterviewerTurn: string | null,
    recentTranscript: string,
    assistantMessageCount: number
): IntentResult {
    if (lastInterviewerTurn) {
        const patternResult = detectIntentByPattern(lastInterviewerTurn);
        if (patternResult) {
            return patternResult;
        }
    }

    return detectIntentByContext(recentTranscript, assistantMessageCount);
}

export function getAnswerShapeGuidance(intent: ConversationIntent): string {
    return shape(intent);
}
