# Architecture

Ghost Writer is a Windows x64 Electron application. React renders the launcher and overlay, a context-isolated preload exposes an allowlisted IPC surface, and the Electron main process owns capture, transcription, diarization, persistence, and answer generation.

## Meeting pipeline

```text
Capture source
  -> source-tagged 16 kHz mono PCM
  -> utterance-aligned STT and diarization
  -> stable transcript segment with speaker metadata
  -> session context
  -> request-scoped Ctrl+J answer stream
```

Meeting startup is transactional. The application does not mark a meeting active until it has verified the answer model, STT provider, selected diarization path, and required live audio frames.

The launcher, prepared-calendar flow, and calendar notifications all enter the same start dialog. The dialog asks only whether audio is playing on this PC or another device. The cloud/local diarization choice is stored once under Settings > Audio I/O and applied automatically to room-microphone meetings.

### Capture modes

`same-device-dual-stream`

- System loopback is routed to the interviewer STT pipeline.
- The selected microphone is routed to the user STT pipeline.
- Each source is delivered to exactly one pipeline.

`room-mic`

- Only the selected PC microphone starts.
- The microphone is treated as a mixed room signal, never pre-labeled as the user.
- STT and diarization use the same utterance time boundaries.
- Segments become `user`, `interviewer`, or `unknown`.
- Overlap and low-confidence classification always remain `unknown`.

The preferred capture implementation is the Rust N-API module under `electron/native`. If native capture is unavailable or disconnects, `src/lib/audio/WebAudioFallback.ts` emits source-tagged `raw-audio-frame` messages. Room mode cannot start or route a system-audio fallback.

### Speech-to-text

Cloud room mode uses Deepgram streaming with word-level diarization. Local speech-to-text uses the in-process native model catalog managed by:

- `electron/audio/LocalSttModelCatalog.ts`
- `electron/audio/LocalSttModelManager.ts`
- `electron/audio/LocalNativeSTT.ts`
- `electron/native/src/local_transcription.rs`

Optional model packs are downloaded after installation, verified with exact byte counts and SHA-256 checksums, and stored below the application user-data directory. They are not bundled in the installer.

### Speaker identity

`electron/audio/SpeakerIdentityService.ts` owns voice enrollment and room-speaker mapping.

- Enrollment requires three clean samples totaling 20 to 30 seconds.
- Samples are checked for silence, clipping, and embedding consistency.
- The resulting voice embedding is encrypted locally through Electron safe storage.
- The enrolled embedding is never sent to Deepgram or telemetry.
- Local diarization uses the optional Windows x64 `sherpa-onnx-node` runtime with the checksummed Pyannote segmentation and 3D-Speaker model pack.

## Transcript contract

The shared public types are defined in `shared/meetingTypes.ts`. A transcript segment includes:

- stable segment ID;
- start and end timestamps;
- audio source;
- STT and diarization providers;
- speaker role and provider speaker ID;
- speaker confidence;
- overlap and finality flags.

SQLite migrations add these columns without invalidating older meetings. Missing metadata on historical rows is read as null or a safe default.

## Ctrl+J answer flow

`electron/IntelligenceManager.ts` handles answer requests. Every request and streaming event has a unique request ID, inferred question, context cutoff timestamp, and explicit status.

The answer context includes the latest confidently identified interviewer question, recent user response, previous completed answer, transcript history, resume, job description, project material, and an optional screenshot. Completed answers are persisted into session context so a genuine follow-up continues the previous answer.

Duplicate presses cancel the previous request. Late tokens whose request ID no longer matches are ignored. If the speaker or question is unclear, the UI receives a recoverable status and no answer is fabricated.

Before meeting activation, the selected answer model must pass a semantic capability check. Refusals, empty output, meta-commentary, tool/function output, or answers that omit the supplied facts fail setup.

## Health and recovery

The main process publishes `MeetingAudioHealth` events containing:

- microphone and system-source state;
- STT and diarization state;
- frame counts and last-audio time;
- last-transcript time and current transcription delay;
- actionable degraded or failed status.

A watchdog detects source stalls. Capture errors start fallback for only the failed source. Deepgram keeps a short audio ring buffer for reconnects and realigns timestamps so reconnects do not create duplicate transcript segments.

## Persistence and local data

SQLite stores meetings, transcript segments, answer context, summaries, and local RAG vectors. The RAG layer uses normalized 384-dimensional lexical feature-hash vectors and has no separate transformer runtime.

Credentials and the enrolled voice embedding are encrypted with OS-backed Electron safe storage. See `PRIVACY.md` for the product disclosure.

## Remote viewer

The remote viewer is disabled by default. When explicitly enabled, the main process serves the packaged UI with secure headers, a random six-digit pairing PIN, per-IP pairing rate limits, and an expiring authenticated WebSocket session. The viewer is packaged as an explicit resource rather than being fetched from a third-party host.

## Release system

The Windows build uses Vite, TypeScript, napi-rs, and electron-builder. CI performs lint, the complete automated test suite, native compilation, a clean package build, production dependency audit, and packaged-app smoke checks.

The release workflow additionally requires:

- acceptance evidence tied to the exact Git revision;
- a Windows code-signing certificate;
- a signed NSIS installer;
- current checksums and update metadata;
- installer size no greater than 600 MB without optional models.

The measurable acoustic, latency, soak, clean-machine, and five-meeting gates are documented in `PRIVATE_BETA_RELEASE_GATES.md`. Automated success does not replace those physical acceptance tests.
