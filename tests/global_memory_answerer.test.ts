const assert = require("assert");
const { buildGlobalMemoryAnswer } = require("../dist-electron/electron/rag/GlobalMemoryAnswerer.js");

const meetings = [
  {
    id: "meeting-1",
    title: "Architecture Sync",
    date: "2026-07-08T10:00:00.000Z",
    duration: "12:00",
    summary: "Discussed rollout status.",
    context_json: JSON.stringify({ isMeetingMode: true }),
  },
  {
    id: "interview-1",
    title: "Backend Engineer Interview",
    date: "2026-07-07T10:00:00.000Z",
    duration: "31:00",
    summary: "Covered API design and deployment.",
    context_json: JSON.stringify({ isMeetingMode: false }),
  },
];

const latestInterview = buildGlobalMemoryAnswer("What is my latest interview?", meetings);
assert.ok(latestInterview, "latest interview should be answered deterministically");
assert.ok(latestInterview.answer.includes("Backend Engineer Interview"));
assert.ok(latestInterview.answer.includes("__SOURCES__: [Meeting Memory]"));

const latestMeeting = buildGlobalMemoryAnswer("What was my latest meeting?", meetings);
assert.ok(latestMeeting, "latest meeting should be answered deterministically");
assert.ok(latestMeeting.answer.includes("Architecture Sync"));

const contentQuestion = buildGlobalMemoryAnswer("What did they say about deployment?", meetings);
assert.strictEqual(contentQuestion, null, "content questions should continue through RAG");

console.log("[global-memory-answerer] deterministic metadata answers passed.");
