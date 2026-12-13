# Ghost Writer

Ghost Writer is a free, local-first Windows x64 desktop assistant for live meetings, interviews, transcription, and user-triggered answer drafting.

## Download & Website

- **Website:** [lazylabsai.github.io/Ghost_Writer](https://lazylabsai.github.io/Ghost_Writer/)
- **Direct Windows Installer (`.exe`):** [Download Ghost.Writer.Setup.exe](https://github.com/lazylabsai/Ghost_Writer/releases/latest/download/Ghost.Writer.Setup.exe)
- **All Releases & Checksums:** [GitHub Releases](https://github.com/lazylabsai/Ghost_Writer/releases)
- **PowerShell One-Liner (SHA-256 verified):**

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/lazylabsai/Ghost_Writer/main/install.ps1 | iex"
```

## Overview & Capture Modes

The beta supports two capture modes:

- **Meeting on this PC** captures the microphone and Windows system loopback as separate audio sources.
- **Meeting on another device** captures only the selected PC microphone. It uses speaker diarization plus a locally enrolled voice profile to distinguish you from other participants and leave uncertain speech unknown.

Every launch path uses the same short start dialog and asks only where the meeting audio is playing: **This PC** or **Another device**. Cloud or local speaker processing is a persistent preference under **Settings > Audio I/O** and is applied automatically; it is not selected again before every meeting.

Room-microphone separation is probabilistic. Overlapping speech, echo, distance, and background noise can reduce confidence, so ambiguous segments remain `unknown` rather than being silently assigned to the user.

Cloud room mode uses Deepgram streaming transcription and diarization. Local room mode uses the optional Windows `sherpa-onnx-node` runtime with checksummed Pyannote segmentation and 3D-Speaker model downloads. The enrolled voice embedding is encrypted with Electron `safeStorage`, remains local, and is not sent to Deepgram or telemetry.

Voice enrollment guides the user through three different read-aloud sentences, records each for eight seconds, and allows the sample set to be restarted before the encrypted profile is created.

## Ctrl+J behavior

`Ctrl+J` generates one immediate answer to the latest confidently identified question from another participant. It does not automatically generate coaching notes or follow-up lists.

Each request has its own request ID, cancellation state, inferred question, and transcript cutoff. Completed answers are retained in the active session context so a later follow-up can continue the previous answer without restarting it. If no clear question or speaker can be isolated, the app reports a recoverable status instead of inventing an answer.

## Development

Requirements:

- Windows x64
- Node.js 24.x
- Rust stable with the `x86_64-pc-windows-msvc` target
- Visual Studio Build Tools for the native audio addon

```powershell
npm ci
npm run build:native
npm run build:desktop
npm test
```

Run the development app:

```powershell
npm start
```

Run the release gates:

```powershell
npm run lint
$env:GHOST_WRITER_SKIP_HARDWARE_AUDIO = "1"
npm test
npm run audit:production
npm run build:desktop
npx electron-builder --win --x64 --dir --publish never
node scripts/check_packaged_app.js
```

Hardware and real-meeting checks cannot be replaced by the skipped CI audio test. See [Private-beta release gates](docs/PRIVATE_BETA_RELEASE_GATES.md).

## Privacy and limitations

Free account sign-in (via email verification code) activates your workspace and keeps release/access state synced, while automatic in-app updates pull signed or checksum-verified releases directly from GitHub Releases.

Cloud STT sends microphone audio to the selected transcription provider. Cloud answer models receive the prompt context needed for the request. Local modes avoid those provider calls, and optional telemetry remains an opt-in setting (OFF by default). The mobile companion viewer is disabled by default and, when enabled, pairs over your local network using a generated 6-digit PIN, rate-limited verification, and expiring session tokens.

Ghost Writer does not promise perfect speaker separation, zero transcription errors, invisibility, or a guaranteed answer. Users are responsible for obtaining consent and complying with workplace, interview, recording, and privacy rules.

See [Privacy](docs/PRIVACY.md), [Architecture](docs/ARCHITECTURE.md), [Troubleshooting](docs/TROUBLESHOOTING.md), and [Rollback](docs/ROLLBACK.md).

## Release status

Pushing a `v*` tag triggers the automated [Windows Release workflow](.github/workflows/release.yml), which runs lint, test gates, native Rust addon compilation, NSIS packaging (`Ghost.Writer.Setup.<version>.exe` + `Ghost.Writer.Setup.exe`), `latest.yml`, and `checksums.txt` generation. Authenticode code signing runs automatically when `WINDOWS_CERTIFICATE_BASE64` and `WINDOWS_CERTIFICATE_PASSWORD` repository secrets are configured; early unsigned builds may display a Windows SmartScreen prompt.

Issues: [GitHub Issues](https://github.com/lazylabsai/Ghost_Writer/issues)

This software is proprietary to LaZy Labs (free for personal and internal use). See [LICENSE](LICENSE).
