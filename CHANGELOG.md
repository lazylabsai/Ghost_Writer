# Changelog

All notable changes to Ghost Writer are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/).

---

## [Unreleased] - Windows private-beta candidate

### Added

- Room-microphone capture for meetings playing on another device
- Encrypted local voice enrollment and conservative `user` / `interviewer` / `unknown` classification
- Cloud and optional local diarization modes
- Request-isolated, context-continuous Ctrl+J answers
- Raw, reproducible acceptance-evidence aggregation for acoustic, latency, soak, installer, and real-meeting gates

### Changed

- Release automation now builds only the exact accepted candidate commit and requires a signed Windows installer
- Packaging prunes development material and downloads optional speech/diarization models after installation
- The remote viewer is disabled by default and requires rate-limited, expiring pairing

### Status

- Windows x64 is the only supported private-beta target.
- This candidate is not approved for promotion until every gate in `docs/PRIVATE_BETA_RELEASE_GATES.md` passes.

---

## [1.0.0] - 2026-04-18 (archived build record)

### Legacy candidate

#### Included
- Real-time interview and meeting assistance with local and cloud model routing
- Screenshot-aware answering and multimodal context handling
- In-process Local Native STT with GPU-aware model selection and cloud STT provider support
- Guided onboarding, demo meeting seeding, and persistent meeting history
- Experimental Windows and macOS packaging

This older artifact is unsigned/stale and is not an approved private-beta release.

#### Historical changes
- **Granular Usage Tracking**: Implemented mode-aware heartbeats to track "Meeting Minutes" vs. "Interview Minutes" separately in the cloud analytics dashboard.
- **User Identity Synchronization**: Integrated Name/Email profile syncing to Supabase for improved enterprise metrics and user support.
- **Cloud Infrastructure Alignment**: Synchronized Supabase schema with double-precision minute tracking and secure Row Level Security (RLS) policies.
- **Packaged Path Normalization**: App data now correctly uses the `Ghost Writer` user-data directory with legacy migration support.
- **Remote Orchestration**: Added remote kill-switch and maintenance alert capabilities via global configuration.
