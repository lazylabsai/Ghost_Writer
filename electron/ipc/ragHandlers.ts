// RAG (Retrieval-Augmented Generation) IPC Handlers
// Handles meeting-scoped queries, global queries, cancellation, and embedding status

import { ipcMain } from "electron";
import type { AppState } from "../main";
import { DatabaseManager } from "../db/DatabaseManager";
import { buildGlobalMemoryAnswer } from "../rag/GlobalMemoryAnswerer";
import { getErrorMessage } from "../../shared/errorUtils";
import { logger } from '../utils/logger';
const log = logger.createChild('ragHandlers');

// Store active query abort controllers for cancellation
const activeRAGQueries = new Map<string, AbortController>();

export function registerRAGHandlers(appState: AppState): void {
  // Query meeting with RAG (meeting-scoped)
  ipcMain.handle("rag:query-meeting", async (event, { meetingId, query }: { meetingId: string; query: string }) => {
    const ragManager = appState.getRAGManager();

    if (!ragManager || !ragManager.isReady()) {
      log.info("[RAG] Not ready, falling back to regular chat");
      return { fallback: true };
    }

    if (!ragManager.isMeetingProcessed(meetingId)) {
      log.info(`[RAG] Meeting ${meetingId} not processed, falling back to regular chat`);
      return { fallback: true };
    }

    const abortController = new AbortController();
    const queryKey = `meeting-${meetingId}`;
    activeRAGQueries.set(queryKey, abortController);

    try {
      const stream = ragManager.queryMeeting(meetingId, query, abortController.signal);

      for await (const chunk of stream) {
        if (abortController.signal.aborted) break;
        event.sender.send("rag:stream-chunk", { meetingId, chunk });
      }

      event.sender.send("rag:stream-complete", { meetingId });
      return { success: true };

    } catch (error: unknown) {
      if (!(error instanceof Error && error.name === 'AbortError')) {
        const msg = getErrorMessage(error, "");
        if (msg.includes('NO_RELEVANT_CONTEXT') || msg.includes('NO_MEETING_EMBEDDINGS')) {
          log.info(`[RAG] Query failed with '${msg}', falling back to regular chat`);
          return { fallback: true };
        }
        log.error("[RAG] Query error:", error);
        event.sender.send("rag:stream-error", { meetingId, error: msg });
      }
      return { success: false, error: getErrorMessage(error) };
    } finally {
      activeRAGQueries.delete(queryKey);
    }
  });

  // Query global (cross-meeting search)
  ipcMain.handle("rag:query-global", async (event, { query }: { query: string }) => {
    if (appState.getIsMeetingActive()) {
      try {
        const answer = await appState.getIntelligenceManager().runActiveSessionQuestion(query);
        event.sender.send("rag:stream-chunk", { global: true, activeSession: true, chunk: answer });
        event.sender.send("rag:stream-complete", { global: true, activeSession: true });
        return { success: true, activeSession: true };
      } catch (error: unknown) {
        const message = getErrorMessage(error, "Active session query failed");
        event.sender.send("rag:stream-chunk", {
          global: true,
          activeSession: true,
          chunk: `I couldn't answer from the active session yet. ${message.includes('memory') ? 'The selected local model ran out of memory; try a smaller model or ask a narrower question.' : 'Try again with a narrower question.'}`
        });
        event.sender.send("rag:stream-complete", { global: true, activeSession: true });
        return { success: true, activeSession: true, fallback: true };
      }
    }

    const memoryAnswer = buildGlobalMemoryAnswer(query, DatabaseManager.getInstance().getRecentMeetings(100));
    if (memoryAnswer) {
      event.sender.send("rag:stream-chunk", { global: true, chunk: memoryAnswer.answer });
      event.sender.send("rag:stream-complete", { global: true });
      return { success: true, deterministic: true };
    }

    const ragManager = appState.getRAGManager();

    if (!ragManager || !ragManager.isReady()) {
      return { fallback: true };
    }

    const abortController = new AbortController();
    const queryKey = `global-${Date.now()}`;
    activeRAGQueries.set(queryKey, abortController);

    try {
      const stream = ragManager.queryGlobal(query, abortController.signal);

      for await (const chunk of stream) {
        if (abortController.signal.aborted) break;
        event.sender.send("rag:stream-chunk", { global: true, chunk });
      }

      event.sender.send("rag:stream-complete", { global: true });
      return { success: true };

    } catch (error: unknown) {
      if (!(error instanceof Error && error.name === 'AbortError')) {
        const msg = getErrorMessage(error, "");
        if (/memory layout|out of memory|allocation|cannot be allocated/i.test(msg)) {
          event.sender.send("rag:stream-chunk", {
            global: true,
            chunk: "I couldn't complete that memory search because the selected local model ran out of memory. Try a smaller local model, reduce context, or switch to a cloud model for this query."
          });
          event.sender.send("rag:stream-complete", { global: true, fallback: true });
          return { success: true, fallback: true };
        }
        event.sender.send("rag:stream-error", { global: true, error: msg });
      }
      return { success: false, error: getErrorMessage(error) };
    } finally {
      activeRAGQueries.delete(queryKey);
    }
  });

  // Cancel active RAG query
  ipcMain.handle("rag:cancel-query", async (_, { meetingId, global }: { meetingId?: string; global?: boolean }) => {
    const queryKey = global ? 'global' : `meeting-${meetingId}`;

    for (const [key, controller] of activeRAGQueries) {
      if (key.startsWith(queryKey) || (global && key.startsWith('global'))) {
        controller.abort();
        activeRAGQueries.delete(key);
      }
    }

    return { success: true };
  });

  // Check if meeting has RAG embeddings
  ipcMain.handle("rag:is-meeting-processed", async (_, meetingId: string) => {
    const ragManager = appState.getRAGManager();
    if (!ragManager) return false;
    return ragManager.isMeetingProcessed(meetingId);
  });

  // Get RAG queue status
  ipcMain.handle("rag:get-queue-status", async () => {
    const ragManager = appState.getRAGManager();
    if (!ragManager) return { pending: 0, processing: 0, completed: 0, failed: 0 };
    return ragManager.getQueueStatus();
  });

  // Retry pending embeddings
  ipcMain.handle("rag:retry-embeddings", async () => {
    const ragManager = appState.getRAGManager();
    if (!ragManager) return { success: false };
    await ragManager.retryPendingEmbeddings();
    return { success: true };
  });
}

