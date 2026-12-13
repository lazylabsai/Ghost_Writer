// Intelligence Mode IPC Handlers
// Handles all AI intelligence modes: assist, what-to-say, follow-up, recap, manual questions

import { ipcMain } from "electron";
import type { AppState } from "../main";
import { rateLimiter } from "../utils/rateLimiter";
import crypto from "crypto";
import { getErrorMessage } from "../../shared/errorUtils";
import type { AnswerRequest, AnswerStreamEvent } from "../../shared/meetingTypes";
import { logger } from '../utils/logger';
const log = logger.createChild('intelligenceHandlers');

let intelligenceHandlersInitialized = false;

export function registerIntelligenceHandlers(appState: AppState): void {
  if (intelligenceHandlersInitialized) return;
  intelligenceHandlersInitialized = true;

  // MODE 1: Assist (Passive observation)
  ipcMain.handle("generate-assist", async () => {
    return rateLimiter.wrap('generate-assist', async () => {
      const intelligenceManager = appState.getIntelligenceManager();
      const insight = await intelligenceManager.runAssistMode();
      return { insight };
    });
  });

  // MODE 2: What Should I Say (Primary auto-answer)
  ipcMain.handle("generate-what-to-say", async (_, input?: AnswerRequest | string, legacyImagePaths?: string[]) => {
    const request: AnswerRequest = typeof input === 'object' && input !== null
      ? {
        requestId: input.requestId || crypto.randomUUID(),
        question: input.question,
        imagePaths: input.imagePaths,
        contextCutoffTimestamp: input.contextCutoffTimestamp || Date.now(),
      }
      : {
        requestId: crypto.randomUUID(),
        question: typeof input === 'string' ? input : undefined,
        imagePaths: legacyImagePaths,
        contextCutoffTimestamp: Date.now(),
      };

    return rateLimiter.wrap('generate-what-to-say', async () => {
      const intelligenceManager = appState.getIntelligenceManager();
      return intelligenceManager.runWhatShouldISay(request, 0.8);
    }).catch((error: unknown) => {
      const message = getErrorMessage(error, 'Answer generation failed.');
      log.warn(`[IPC] generate-what-to-say: ${message}`);
      return {
        requestId: request.requestId,
        status: 'failed',
        inferredQuestion: request.question || null,
        contextCutoffTimestamp: request.contextCutoffTimestamp,
        error: message,
      } satisfies AnswerStreamEvent;
    });
  });

  // MODE 3: Follow-Up (Refinement)
  ipcMain.handle("generate-follow-up", async (_, intent: string, userRequest?: string, imagePaths?: string[]) => {
    return rateLimiter.wrap('generate-follow-up', async () => {
      const intelligenceManager = appState.getIntelligenceManager();
      // Temporarily pass just the first image path to runFollowUp since we haven't updated its signature yet
      const firstImagePath = imagePaths && imagePaths.length > 0 ? imagePaths[0] : undefined;
      const refined = await intelligenceManager.runFollowUp(intent, userRequest, firstImagePath);
      return { refined, intent };
    });
  });

  // MODE 4: Recap (Summary)
  ipcMain.handle("generate-recap", async () => {
    return rateLimiter.wrap('generate-recap', async () => {
      const intelligenceManager = appState.getIntelligenceManager();
      const summary = await intelligenceManager.runRecap();
      return { summary };
    });
  });

  // MODE 6: Follow-Up Questions
  ipcMain.handle("generate-follow-up-questions", async (_, imagePath?: string) => {
    return rateLimiter.wrap('generate-follow-up-questions', async () => {
      const intelligenceManager = appState.getIntelligenceManager();
      const questions = await intelligenceManager.runFollowUpQuestions(imagePath);
      return { questions };
    });
  });

  // MODE 5: Manual Answer (Fallback)
  ipcMain.handle("submit-manual-question", async (_, question: string) => {
    return rateLimiter.wrap('submit-manual-question', async () => {
      const intelligenceManager = appState.getIntelligenceManager();
      const answer = await intelligenceManager.runManualAnswer(question);
      return { answer, question };
    });
  });

  // Get current intelligence context
  ipcMain.handle("get-intelligence-context", async () => {
    try {
      const intelligenceManager = appState.getIntelligenceManager();
      return {
        context: intelligenceManager.getFormattedContext(),
        lastAssistantMessage: intelligenceManager.getLastAssistantMessage(),
        activeMode: intelligenceManager.getActiveMode()
      };
    } catch (error: unknown) {
      throw error;
    }
  });

  // Reset intelligence state
  ipcMain.handle("reset-intelligence", async () => {
    try {
      const intelligenceManager = appState.getIntelligenceManager();
      intelligenceManager.reset();
      return { success: true };
    } catch (error: unknown) {
      return { success: false, error: getErrorMessage(error) };
    }
  });
}

