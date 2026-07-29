# Prompt And Summary Flow

Ghost Writer has two session modes with different production behavior:

- **Interview mode**: answer generation is grounded in resume, job description, project knowledge, and the live transcript. The grounding guard blocks unsupported first-person claims.
- **Meeting mode**: answer generation is grounded in project knowledge, agenda, and live transcript. Responses are short, decision-oriented meeting contributions.

The renderer cannot be served as a normal web app. It runs inside Electron with a context-isolated preload bridge. Browser-only testing should be limited to Vite rendering checks; production behavior must be verified through the Electron main process.

## Answer Generation

`SessionModeResolver` is the source of truth for mode resolution:

- active live sessions use `CredentialsManager.getIsMeetingMode()`
- saved sessions use only persisted `context_json.isMeetingMode`
- malformed legacy saved records use the stable compatibility fallback `meeting`, never the current UI mode

`IntelligenceManager` owns live session state and delegates answer generation through `SessionAnswerOrchestrator`.

| User action | Session mode | Service | Prompt mode |
|---|---|---|---|
| What to Answer | Interview | `InterviewCopilot` | `whatToAnswer` |
| What to Answer | Meeting | `MeetingCopilot` | `ragMeeting` |
| Manual Answer | Interview | `InterviewCopilot` | `whatToAnswer` |
| Manual Answer | Meeting | `MeetingCopilot` | `ragMeeting` |
| Active Search/Ask | Interview | `SessionAnswerOrchestrator -> InterviewCopilot` | `whatToAnswer` |
| Active Search/Ask | Meeting | `SessionAnswerOrchestrator -> MeetingCopilot` | `ragMeeting` |
| Recap | Interview | `MeetingSummarizer` | interview summary prompt |
| Recap | Meeting | `MeetingSummarizer` | meeting summary prompt |

Prompt settings live in `CredentialsManager` and are normalized by `promptRegistry.ts`.

Interview answers use the structured grounding layer in `InterviewGrounding.ts`:

- live transcript provides the current question and any user-stated limits
- resume/project/JD context supplies supported facts and examples
- live transcript contradictions override stored context
- unsupported first-person ownership claims are rejected and retried once
- if retry still fails, a deterministic grounded fallback answer is returned

Meeting answers intentionally do not use the interview claim guard because the task is not to speak as a candidate. They use meeting context, agenda, temporal context, and intent shape guidance.

## Summary Generation

`MeetingSummarizer` owns saved-session summaries and recap summaries. It returns the same database/UI structure for both modes:

```json
{
  "context": "string",
  "actionItems": ["string"],
  "decisions": ["string"]
}
```

The UI maps this to:

- `overview` from `context`
- `keyPoints` from `decisions`
- `actionItems` from `actionItems`

The prompt is mode-specific:

- **Interview summary**: private interview debrief. It captures questions asked, candidate claims, answer quality, strengths, weak or unclear areas, interviewer concerns, and follow-up preparation.
- **Meeting summary**: executive/technical meeting notes. It captures purpose, outcomes, decisions, action items, blockers, risks, dependencies, metrics, tradeoffs, and unresolved questions.

Both prompts require JSON-only output and prohibit invented facts, owners, deadlines, decisions, or feedback.

## Global Search And Ask Anything

The launcher search box is a command surface, not a plain text filter.

- Clicking it opens a focused search surface above the blur backdrop.
- Pressing Enter with a query defaults to an AI memory query.
- Matching visible sessions can still be opened directly from the results list.
- If a live session is active, AI queries route to the active session orchestrator and use the current interview/meeting mode.
- If no live session is active, global AI queries use `rag:query-global`, which retrieves only relevant transcript chunks and summary snippets before calling the LLM.

The retrieval path is:

```text
TopSearchPill -> GlobalChatOverlay -> rag:query-global -> RAGManager.retrieveGlobal -> LLM
```

For saved-memory queries, the LLM receives a compact RAG prompt containing only retrieved meeting/interview excerpts. It should not receive every transcript or every saved summary.

Completed sessions are indexed twice by design:

- immediately after stop, so transcript chunks become searchable quickly
- after final background summary processing, so the index includes the final overview, key points, and action items

If RAG is unavailable, the UI may fall back to standard chat, but that answer is no longer guaranteed to be grounded in meeting memory. Runtime memory/allocation failures must return a clear grounded fallback instead of raw provider errors.

## Saved Mode Resolution

When a session stops, `IntelligenceManager.stopMeeting()` stores a `context_json` snapshot. That snapshot includes `isMeetingMode`.

All saved-session summary paths must resolve the summary mode from `context_json`:

- background processing after stop
- manual "Regenerate Summary"
- startup crash recovery fallback

This prevents an old interview from being regenerated as a meeting just because the user later switched settings to Meeting mode, and vice versa.

If `context_json` is missing or malformed for a legacy record, the app uses the stable legacy fallback `meeting`. It must not use the current UI mode because that would make old saved records change behavior when the user changes settings.

## Screenshot Context Hygiene

Meeting/interview screenshots are persisted for details and export, but not every saved screenshot should be reused for every future answer.

- explicitly attached screenshots are valid context for that request
- implicit screenshots are used only when recent, mode-matched, and the latest question is visual/screenshot-oriented
- model switches clear cached OCR/problem context so old coding screenshots do not bleed into new interview or meeting topics
- PDF export includes persisted screenshots, while answer generation still uses relevance gating

## Startup Recovery

Startup recovery must not call an LLM. It only marks unprocessed sessions as processed with deterministic local fallback metadata.

Reason: an unavailable model, expired cloud key, or local Ollama load failure must not block app startup, transcription, or opening Settings.

Recovery behavior:

- read saved transcript and `context_json`
- infer interview/meeting mode from saved context when available
- save a fallback title and summary
- mark the session processed
- keep normal LLM summary generation available through manual regeneration

## Production Guardrails

Use these checks when changing prompt or summary behavior:

```bash
npm run test:summary-mode
npm run test:meeting-recovery
npm run test:meeting-summary-routing
npm run test:session-mode-hardening
npx tsc -p electron/tsconfig.json --noEmit
```

For broader local STT/UI changes, also run:

```bash
npm run test:local-native-stt
npm run test:unit
npx tsc --noEmit
```

Do not make latency or accuracy claims from static catalog metadata. Local STT latency must come from the benchmark harness on the user's device.
