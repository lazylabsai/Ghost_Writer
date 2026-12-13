# Privacy

Ghost Writer is a free, local-first Windows x64 desktop assistant with local storage and optional cloud providers. It is not a promise that all processing is local.

## Data kept on the PC

- Meeting records, finalized transcripts, and generated answers
- Resume, job-description, project, and agenda context supplied by the user
- Local STT and diarization model files downloaded by the user
- A 384-dimensional local retrieval index derived from meeting text
- The enrolled speaker embedding, encrypted at rest with Electron `safeStorage`
- API credentials, remote-display PIN, and application settings, encrypted with `safeStorage`

Voice-enrollment audio samples are held only while enrollment is in progress. The completed embedding is stored; the raw samples are not persisted. Resetting the voice profile deletes the stored embedding.

If OS-backed secure storage is unavailable, the app refuses to save secrets or the voice profile instead of falling back to plaintext.

## Data that can leave the PC

- **Account & Access Control (Supabase):** Signing in requires a verified email address and syncs basic account metadata (email, optional display/full name, app version, OS platform, hashed device identifier, entitlement status, and login timestamps) so updates and access controls work across sessions. Your audio, transcripts, resumes, job descriptions, project documents, and enrolled voice embeddings are **never** uploaded to Ghost Writer's account database.
- In cloud room mode, microphone audio is sent to Deepgram for transcription and diarization.
- Other configured cloud STT providers receive the audio submitted to them.
- A configured cloud answer model receives the current question, relevant transcript history, recent generated-answer context, attached grounding documents, and an optional screenshot/OCR result needed for the request.
- Optional telemetry sends application-health and usage metadata only after the user enables it.

The locally enrolled voice embedding is not sent to Deepgram, another STT provider, an answer provider, the remote viewer, or telemetry.

## Local modes

Local Native STT, local diarization, and a local Ollama answer model can keep meeting audio and answer generation on the PC. Model downloads and update checks still require network access when initiated. “Local mode” does not imply that unrelated enabled features, such as telemetry or remote display, are automatically enabled or disabled; their controls remain separate and visible.

## Remote display

Remote display is disabled by default. When enabled, it listens on the configured local-network port and requires a six-digit PIN. Pairing attempts are rate limited, successful sessions use random expiring tokens, and the server stops when the feature is disabled. Anyone with access to the same network and valid pairing credentials may see displayed content, so it should be disabled when not needed.

## Retention and deletion

- Deleting a meeting removes its stored meeting data through the application.
- Resetting voice enrollment removes the encrypted speaker profile.
- Optional STT and diarization model packs have explicit delete controls.
- Uninstalling the application does not automatically delete the user-data directory unless that option is chosen separately.

## Accuracy and consent

A single room microphone cannot guarantee speaker identity. Low-confidence and overlapping segments are labeled `unknown`. Transcription, diarization, and generated answers can still be wrong. Users must obtain any required consent and comply with applicable recording, workplace, interview, and privacy rules.

Questions and issues: [GitHub Issues](https://github.com/lazylabsai/Ghost_Writer/issues)
