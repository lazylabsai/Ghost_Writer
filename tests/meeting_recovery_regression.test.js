const assert = require("assert");
const fs = require("fs");
const path = require("path");

const sourcePath = path.join(__dirname, "..", "electron", "IntelligenceManager.ts");
const source = fs.readFileSync(sourcePath, "utf8");

assert.ok(
  source.includes("options: { skipLlm?: boolean; recoveryMode?: boolean } = {}"),
  "processAndSaveMeeting should expose a recovery-safe skipLlm option"
);

assert.ok(
  source.includes("if (options.skipLlm)"),
  "processAndSaveMeeting should branch before calling AI meeting metadata generation"
);

assert.ok(
  source.includes("this.buildFallbackMeetingSummary(data.transcript, Boolean(options.recoveryMode), sessionMode)"),
  "skipLlm recovery should save deterministic fallback summary data"
);

assert.ok(
  source.includes("context_json: details.context_json"),
  "startup recovery should preserve saved session context for mode-aware fallback summaries"
);

assert.ok(
  source.includes("await this.processAndSaveMeeting(snapshot, m.id, { skipLlm: true, recoveryMode: true })"),
  "recoverUnprocessedMeetings must not call the LLM during startup recovery"
);

console.log("[meeting-recovery] startup recovery LLM-skip regression passed.");
