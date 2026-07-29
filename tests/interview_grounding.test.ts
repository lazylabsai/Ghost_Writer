const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const groundingPath = path.join(__dirname, '..', 'dist-electron', 'electron', 'llm', 'InterviewGrounding.js');
const intentPath = path.join(__dirname, '..', 'dist-electron', 'electron', 'llm', 'IntentClassifier.js');
if (!fs.existsSync(groundingPath) || !fs.existsSync(intentPath)) {
    throw new Error('dist-electron LLM modules not found. Compile electron sources before running this test.');
}

const {
    buildInterviewGroundingProfile,
    formatGroundingProfileForPrompt,
    validateInterviewAnswerGrounding,
} = require(groundingPath);
const { classifyIntent } = require(intentPath);

const transcript = [
    '[INTERVIEWER 10:52 AM]: How did you deploy the model and monitor model degradation in production?',
    '[ME]: I never worked on deployment in production, but I can learn about it.',
    '[ME]: Most of my model work was school projects and smaller Python models on my laptop.',
    '[INTERVIEWER 10:54 AM]: How would you monitor input and output distribution drift?',
].join('\n');

const resumeText = [
    'Databricks project using Spark DataFrames for data preparation and model validation.',
    'BNP Paribas anomaly detection proof of concept with Python and supervised learning.',
].join('\n');

const jdText = [
    'The role needs applied machine learning, production monitoring, model degradation analysis, Databricks, Spark, and MLflow.',
].join('\n');

const projectKnowledge = [
    'Claims processing RAG prototype using LangChain, LangGraph, and ChromaDB.',
    'Draft note: production inference pipelines with MLflow and Azure Monitor.',
].join('\n');

const intent = classifyIntent(
    'How did you deploy the model and monitor model degradation in production?',
    transcript,
    0
);

assert.equal(intent.intent, 'production_ml_ops');

const platformIntent = classifyIntent('What is your experience with Databricks and Spark DataFrames?', transcript, 0);
assert.equal(platformIntent.intent, 'platform_tooling');

const personalIntent = classifyIntent('What exactly did you personally own on that project?', transcript, 0);
assert.equal(personalIntent.intent, 'personal_experience_probe');

const profile = buildInterviewGroundingProfile({
    transcript,
    currentQuestion: 'How would you monitor input and output distribution drift?',
    intent: intent.intent,
    resumeText,
    jdText,
    projectKnowledge,
});

assert(
    profile.experienceConstraints.some((constraint: any) =>
        /production deployment|production monitoring/.test(constraint.topic) &&
        ['live_limited', 'contradicted'].includes(constraint.policy)
    ),
    'live transcript limitations should be preserved as grounding constraints'
);

assert(
    profile.conflicts.some((conflict: string) => conflict.includes('live transcript limits')),
    'static context that overlaps a live limitation should be marked as a conflict'
);

const promptPack = formatGroundingProfileForPrompt(profile);
assert(promptPack.includes('GROUNDING PRIORITY'), 'prompt pack should include explicit grounding priority');
assert(promptPack.includes('RELEVANT JD REQUIREMENTS'), 'prompt pack should include JD requirements');
assert(promptPack.includes('LIVE EXPERIENCE CONSTRAINTS'), 'prompt pack should include live constraints');

const riskyAnswer = 'At Databricks, I deployed and owned a production inference pipeline with MLflow and Azure Monitor.';
const validation = validateInterviewAnswerGrounding(riskyAnswer, profile);
assert.equal(validation.valid, false, 'risky production ownership claims should be blocked');
assert(validation.violations.length > 0, 'validation should explain blocked claims');

const safeAnswer = 'I have not personally owned production deployment end-to-end yet, but I understand the workflow. I would monitor input drift, prediction distribution, latency, error rates, and business KPIs against a validation baseline.';
assert.equal(validateInterviewAnswerGrounding(safeAnswer, profile).valid, true);

const supportedToolProfile = buildInterviewGroundingProfile({
    transcript: '[INTERVIEWER]: Tell me about your RAG project.\n[ME]: I built a RAG prototype for document search.',
    currentQuestion: 'Tell me about your RAG project.',
    intent: 'project_deep_dive',
    resumeText: '',
    jdText: '',
    projectKnowledge: 'Claims processing RAG prototype using LangChain and ChromaDB.',
});
assert.equal(
    validateInterviewAnswerGrounding('I used LangChain and ChromaDB in a RAG prototype for document search.', supportedToolProfile).valid,
    true,
    'supported project tools should remain usable when live transcript does not contradict them'
);

const jdOnlyProfile = buildInterviewGroundingProfile({
    transcript: '[INTERVIEWER]: Have you used ChromaDB?',
    currentQuestion: 'Have you used ChromaDB?',
    intent: 'platform_tooling',
    resumeText: '',
    jdText: 'The role prefers ChromaDB experience.',
    projectKnowledge: '',
});
assert.equal(
    validateInterviewAnswerGrounding('I used ChromaDB to build retrieval workflows.', jdOnlyProfile).valid,
    false,
    'JD requirements alone should not prove personal hands-on tool usage'
);

console.log('interview_grounding.test.ts: all assertions passed');
