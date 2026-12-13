const assert = require("assert");
const fs = require("fs");
const path = require("path");

const summarizerSource = fs.readFileSync(
  path.join(__dirname, "..", "electron", "llm", "services", "MeetingSummarizer.ts"),
  "utf8"
);
const intelligenceSource = fs.readFileSync(
  path.join(__dirname, "..", "electron", "IntelligenceManager.ts"),
  "utf8"
);

assert.ok(
  summarizerSource.includes("export type SummarySessionMode = 'interview' | 'meeting'"),
  "summary service should expose explicit interview/meeting modes"
);

assert.ok(
  summarizerSource.includes("senior interview debrief writer"),
  "interview summaries should use an interview debrief prompt"
);

assert.ok(
  summarizerSource.includes("world-class executive assistant and technical scribe"),
  "meeting summaries should keep the meeting notes prompt"
);

assert.ok(
  summarizerSource.includes("Candidate") && summarizerSource.includes("Interviewer"),
  "interview transcripts should label speakers as Candidate and Interviewer"
);

assert.ok(
  intelligenceSource.includes("resolveSummarySessionMode(meeting.context_json)"),
  "manual regeneration should use the saved session mode"
);

assert.ok(
  intelligenceSource.includes("this.meetingSummarizer.summarize(data.transcript, { sessionMode })"),
  "automatic save should pass the resolved session mode into the summarizer"
);

assert.ok(
  intelligenceSource.includes("this.meetingSummarizer.generateTitle(data.transcript, { sessionMode })"),
  "automatic title generation should pass the resolved session mode"
);

assert.ok(
  intelligenceSource.includes("context_json: details.context_json"),
  "startup recovery should preserve saved context_json for mode resolution"
);

console.log("[summary-mode] interview/meeting summary mode regression passed.");
