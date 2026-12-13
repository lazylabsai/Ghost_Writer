import { LLMHelper } from "../LLMHelper";
import { buildPromptForMode } from "./promptRegistry";
import { ContextDocumentManager } from "../services/ContextDocumentManager";
import { CredentialsManager } from "../services/CredentialsManager";
import { logger } from '../utils/logger';
const log = logger.createChild('RecapLLM');

export class RecapLLM {
    private llmHelper: LLMHelper;

    constructor(llmHelper: LLMHelper) {
        this.llmHelper = llmHelper;
    }

    /**
     * Generate a neutral conversation summary
     */
    async generate(context: string): Promise<string> {
        if (!context.trim()) return "";
        try {
            const prompt = await this.getEnrichedPrompt();
            const stream = this.llmHelper.streamChat({
                message: context,
                systemPrompt: prompt
            });
            let fullResponse = "";
            for await (const chunk of stream) fullResponse += chunk;
            return this.clampRecapResponse(fullResponse);
        } catch (error) {
            log.error("Generation failed:", error);
            return "";
        }
    }

    /**
     * Generate a neutral conversation summary (Streamed)
     */
    async *generateStream(context: string): AsyncGenerator<string> {
        if (!context.trim()) return;
        try {
            const prompt = await this.getEnrichedPrompt();
            // Use our universal helper
            yield* this.llmHelper.streamChat({
                message: context,
                systemPrompt: prompt
            });
        } catch (error) {
            log.error("Streaming generation failed:", error);
        }
    }

    private async getEnrichedPrompt(): Promise<string> {
        const contextManager = ContextDocumentManager.getInstance();
        const resumeText = contextManager.getResumeText();
        const jdText = contextManager.getJDText();
        const projectKnowledge = contextManager.getProjectKnowledgeText();
        const agendaText = contextManager.getAgendaText();

        const creds = CredentialsManager.getInstance();
        const isMeeting = creds.getIsMeetingMode();

        return buildPromptForMode({
            mode: 'recap',
            settings: creds.getPromptSettings(),
            resumeText,
            jdText,
            projectKnowledge,
            agendaText,
            sessionMode: isMeeting ? 'meeting' : 'interview'
        });
    }

    private clampRecapResponse(text: string): string {
        if (!text) return "";
        // Remove the hardcoded 5-line limit to allow for high-fidelity summaries
        return text.trim();
    }
}
