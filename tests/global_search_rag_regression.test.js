const assert = require("assert");
const fs = require("fs");
const path = require("path");

const searchSource = fs.readFileSync(
  path.join(__dirname, "..", "src", "components", "TopSearchPill.tsx"),
  "utf8"
);
const intelligenceSource = fs.readFileSync(
  path.join(__dirname, "..", "electron", "IntelligenceManager.ts"),
  "utf8"
);
const mainSource = fs.readFileSync(
  path.join(__dirname, "..", "electron", "main.ts"),
  "utf8"
);
const ragHandlersSource = fs.readFileSync(
  path.join(__dirname, "..", "electron", "ipc", "ragHandlers.ts"),
  "utf8"
);
const ragSource = fs.readFileSync(
  path.join(__dirname, "..", "electron", "rag", "RAGManager.ts"),
  "utf8"
);

assert.ok(
  searchSource.includes('className="fixed inset-0 bg-black/30 backdrop-blur-[8px] z-40"'),
  "search backdrop should stay below the launcher header stacking context"
);

assert.ok(
  searchSource.includes('className="absolute left-1/2 -translate-x-1/2 top-[7px] no-drag z-[100]"'),
  "search pill should render above its blur backdrop"
);

assert.ok(
  searchSource.includes("handleSelect(selectedIndex >= 0 ? selectedIndex : 0)"),
  "pressing Enter with no highlighted item should default to the grounded AI memory query"
);

assert.ok(
  intelligenceSource.includes("'meeting_processed': (meetingId: string) => void"),
  "IntelligenceManager should expose a meeting_processed event for downstream indexing"
);

assert.ok(
  intelligenceSource.includes("this.emit('meeting_processed', meetingId)"),
  "final meeting save should emit meeting_processed after DB persistence"
);

assert.ok(
  mainSource.includes("this.intelligenceManager.on('meeting_processed'"),
  "AppState should listen for finalized meeting processing"
);

assert.ok(
  mainSource.includes("this.ragManager.reprocessMeeting(meetingId)"),
  "finalized meetings should refresh the RAG index with final summary and transcript"
);

assert.ok(
  ragSource.includes("processUnindexedRecentMeetings") &&
    mainSource.includes("processUnindexedRecentMeetings(100)"),
  "startup should backfill recent unindexed meetings for global memory search"
);

assert.ok(
  ragSource.includes("retrieveGlobal(query)") &&
    ragSource.includes("buildRAGPrompt(query, context.formattedContext, 'global'"),
  "global search should use RAG retrieval before LLM generation"
);

assert.ok(
  (() => {
    const globalHandlerStart = ragHandlersSource.indexOf('ipcMain.handle("rag:query-global"');
    const globalHandlerSource = ragHandlersSource.slice(globalHandlerStart);
    return globalHandlerSource.indexOf("buildGlobalMemoryAnswer(query") <
      globalHandlerSource.indexOf("const ragManager = appState.getRAGManager()");
  })(),
  "simple global memory metadata questions should be answered before RAG/LLM loading"
);

console.log("[global-search-rag] search overlay and RAG refresh regression passed.");
