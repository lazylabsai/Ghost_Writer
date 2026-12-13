const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const resolverSource = fs.readFileSync(path.join(root, "electron", "llm", "SessionModeResolver.ts"), "utf8");
const orchestratorSource = fs.readFileSync(path.join(root, "electron", "llm", "services", "SessionAnswerOrchestrator.ts"), "utf8");
const intelligenceSource = fs.readFileSync(path.join(root, "electron", "IntelligenceManager.ts"), "utf8");
const ragHandlersSource = fs.readFileSync(path.join(root, "electron", "ipc", "ragHandlers.ts"), "utf8");
const ipcHandlersSource = fs.readFileSync(path.join(root, "electron", "ipcHandlers.ts"), "utf8");
const globalMemorySource = fs.readFileSync(path.join(root, "electron", "rag", "GlobalMemoryAnswerer.ts"), "utf8");

assert.ok(
  resolverSource.includes("resolveActiveSessionMode") &&
    resolverSource.includes("resolveSavedSessionMode") &&
    resolverSource.includes('fallback: SessionMode = "meeting"'),
  "SessionModeResolver should centralize active and saved session mode rules."
);

assert.ok(
  orchestratorSource.includes("SessionAnswerOrchestrator") &&
    orchestratorSource.includes('request.sessionMode === "meeting"') &&
    orchestratorSource.includes("this.interviewCopilot.generateAnswerStream"),
  "SessionAnswerOrchestrator should dispatch to meeting/interview copilot by explicit mode."
);

assert.ok(
  intelligenceSource.includes("new SessionAnswerOrchestrator(this.interviewCopilot, this.meetingCopilot)") &&
    intelligenceSource.includes("this.sessionAnswerOrchestrator.generateAnswerStream") &&
    intelligenceSource.includes("this.sessionAnswerOrchestrator.generateManualAnswer"),
  "IntelligenceManager should use the central session answer orchestrator."
);

assert.ok(
  intelligenceSource.includes("selectImplicitScreenshotPaths") &&
    intelligenceSource.includes("currentMeetingSessionId") &&
    intelligenceSource.includes("recentMs = 4 * 60 * 1000") &&
    intelligenceSource.includes("this.llmHelper.clearSessionContext()"),
  "Screenshot context should be time/mode gated and cleared on model switch."
);

assert.ok(
  ragHandlersSource.includes("appState.getIsMeetingActive()") &&
    ragHandlersSource.includes("runActiveSessionQuestion(query)") &&
    ragHandlersSource.includes("memory layout") &&
    ragHandlersSource.includes("ran out of memory"),
  "Global search should route active sessions through the session orchestrator and handle memory failures."
);

assert.ok(
  ipcHandlersSource.includes("appState.getIsMeetingActive()") &&
    ipcHandlersSource.includes("runActiveSessionQuestion(message)"),
  "Generic chat IPC should use the active session route during live sessions."
);

assert.ok(
  globalMemorySource.includes("resolveSavedSessionMode(meeting.context_json, 'meeting')"),
  "Global memory metadata answers should classify saved sessions with the shared resolver."
);

console.log("[session-mode-hardening] session routing and context hygiene regression passed.");
