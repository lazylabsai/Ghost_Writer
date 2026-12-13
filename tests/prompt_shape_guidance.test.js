const assert = require('assert');
const fs = require('fs');
const path = require('path');

const guidancePath = path.join(__dirname, '..', 'dist-electron', 'electron', 'llm', 'answerShapeGuidance.js');
if (!fs.existsSync(guidancePath)) {
  throw new Error('dist-electron/electron/llm/answerShapeGuidance.js not found. Compile electron sources before running this test.');
}

const {
  INTENT_ANSWER_SHAPES,
  getScreenshotAnswerShapeGuidance
} = require(guidancePath);

assert.ok(INTENT_ANSWER_SHAPES.coding.includes('Step 1: Restate the Problem'), 'coding answer shape should guide coding walkthroughs');
assert.ok(INTENT_ANSWER_SHAPES.system_design.includes('Step 1: Requirements Clarification'), 'system design answer shape should guide from-scratch design walkthroughs');
assert.ok(INTENT_ANSWER_SHAPES.behavioral.includes('non-conflicting'), 'behavioral answers should use non-conflicting context');
assert.ok(INTENT_ANSWER_SHAPES.production_ml_ops.includes('never claim production ownership'), 'production ML answers should avoid unsupported ownership claims');
assert.ok(INTENT_ANSWER_SHAPES.personal_experience_probe.includes('personally did'), 'personal experience probes should calibrate ownership');
assert.ok(getScreenshotAnswerShapeGuidance().includes('Analyze the screenshot carefully'), 'screenshot guidance should exist centrally');

const intelligenceManagerSource = fs.readFileSync(path.join(__dirname, '..', 'electron', 'IntelligenceManager.ts'), 'utf8');
assert.ok(
  !intelligenceManagerSource.includes('YOU MUST output EXACTLY these 7 markdown headers'),
  'IntelligenceManager should not embed the full coding answer-shape prompt'
);
assert.ok(
  intelligenceManagerSource.includes('getScreenshotAnswerShapeGuidance()'),
  'IntelligenceManager should consume centralized screenshot answer-shape guidance'
);

console.log('[prompt-shape-guidance] centralized answer-shape guidance regression passed.');
