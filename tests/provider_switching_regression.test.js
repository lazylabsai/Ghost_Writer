const assert = require("assert");
const fs = require("fs");
const path = require("path");

const projectRoot = path.resolve(__dirname, "..");
const read = (...parts) => fs.readFileSync(path.join(projectRoot, ...parts), "utf8");

const llmHelper = read("electron", "LLMHelper.ts");
const geminiProvider = read("electron", "llm", "providers", "GeminiProvider.ts");
const claudeProvider = read("electron", "llm", "providers", "ClaudeProvider.ts");
const mainSource = read("electron", "main.ts");
const sttHandlers = read("electron", "ipc", "sttHandlers.ts");
const credentialHandlers = read("electron", "ipc", "credentialHandlers.ts");
const fullPrivacyMode = read("electron", "utils", "fullPrivacyMode.ts");

function methodBody(source, marker) {
  const start = source.indexOf(marker);
  if (start === -1) return "";
  const end = source.indexOf("\n  }\n", start);
  return end === -1 ? source.slice(start) : source.slice(start, end + 5);
}

const switchToCustomBody = methodBody(llmHelper, "public async switchToCustom");
const openaiSetterBody = methodBody(llmHelper, "public setOpenaiApiKey");
const claudeSetterBody = methodBody(llmHelper, "public setClaudeApiKey");

assert(
  llmHelper.includes("private openrouterClient: OpenAI | null = null") &&
    llmHelper.includes("this.openrouterClient = new OpenAI") &&
    !llmHelper.includes("this.openaiClient = new OpenAI({ \n      apiKey, \n      baseURL: 'https://openrouter.ai/api/v1'"),
  "OpenRouter must keep a separate OpenAI-compatible client so it does not overwrite the first-party OpenAI client."
);

assert(
  openaiSetterBody.includes('this.openaiApiKey = "";') &&
    openaiSetterBody.includes("this.openaiClient = null;") &&
    claudeSetterBody.includes('this.claudeApiKey = "";') &&
    claudeSetterBody.includes("this.claudeClient = null;"),
  "Clearing cloud LLM keys must also clear live provider clients."
);

assert(
  !switchToCustomBody.includes("this.openaiClient = null") &&
    !switchToCustomBody.includes("this.claudeClient = null") &&
    !switchToCustomBody.includes("this.groqClient = null"),
  "Switching to a custom provider must not discard configured cloud clients needed for switching back mid-session."
);

assert(
  !llmHelper.includes("if (modelId === 'gpt-4o') targetModelId = OPENAI_MODEL") &&
    llmHelper.includes("this.currentModelId.startsWith('gpt-')") &&
    llmHelper.includes('new OpenAICompatProvider(this.openaiClient!, modelId, "OpenAI")'),
  "OpenAI model switching must preserve the exact selected GPT model instead of collapsing to the default."
);

assert(
  geminiProvider.includes("private modelId: string = GEMINI_FLASH_MODEL") &&
    geminiProvider.includes("this.streamWithModel(fullPrompt, this.modelId)") &&
    llmHelper.includes("new GeminiProvider(this.client!, this.geminiModel)"),
  "Gemini routing must honor the selected Flash/Pro model for streaming and non-streaming chat."
);

assert(
  claudeProvider.includes("private modelId: string = CLAUDE_MODEL") &&
    claudeProvider.includes("model: this.modelId") &&
    llmHelper.includes("new ClaudeProvider(this.claudeClient!, modelId)"),
  "Claude routing must honor the selected Claude model rather than using process-global state."
);

assert(
  mainSource.includes("private sttReconfigureChain: Promise<void> = Promise.resolve()") &&
    mainSource.includes("createConfiguredSttPair") &&
    mainSource.includes("Creates and starts the replacement before detaching the active recognizers") &&
    mainSource.includes("this.googleSTT = nextStt.interviewer"),
  "STT provider reconfiguration must be serialized and must swap only after the replacement pair is ready."
);

assert(
  mainSource.includes("Native module missing") &&
    mainSource.includes("await this.createConfiguredSttPair()") &&
    mainSource.includes("this.syncSttAudioFormat(this.googleSTT, 16000, 'Interviewer')"),
  "Web Audio fallback still needs active STT instances to receive renderer PCM."
);

assert(
  sttHandlers.includes("const previousProvider = creds.getSttProvider()") &&
    sttHandlers.includes("creds.setSttProvider(previousProvider)") &&
    credentialHandlers.includes('ipcMain.handle("get-available-openrouter-models"'),
  "Provider settings must roll back on failed STT reconfiguration and expose the OpenRouter catalog handler."
);

assert(
  credentialHandlers.includes('ipcMain.handle("get-ollama-model-catalog"') &&
    credentialHandlers.includes("Full Privacy Mode blocks Ollama Cloud models") &&
    fullPrivacyMode.includes('model.runtime === "local"'),
  "Ollama cloud models must be classified from metadata and excluded from Full Privacy Mode."
);

console.log("provider switching regression checks passed");
