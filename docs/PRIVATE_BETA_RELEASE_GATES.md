# Windows private-beta release gates

A release is promotable only when every automated and physical gate below is satisfied for the exact candidate revision. Summary values are not entered by hand: the repository tooling recomputes them from a committed, transcript-free session report.

## Candidate and evidence flow

1. Freeze the candidate in a commit and record its full 40-character Git SHA.
2. Build that commit and run every automated, acoustic, Ctrl+J, soak, installer, and real-meeting check.
3. Copy `private-beta-session-report.example.json` to `private-beta-session-report.json`. Record anonymized observations only; never include transcript text or audio.
4. Generate the summary:

   ```powershell
   npm run aggregate:acceptance -- docs/private-beta-session-report.json docs/private-beta-acceptance.json
   ```

5. Review and commit both JSON files on an attestation branch or in a later attestation commit. The source report cannot name its own commit: it names the earlier candidate commit that was actually tested.
6. Verify that both files are committed, unchanged, internally consistent, and tied to the candidate:

   ```powershell
   npm run verify:acceptance -- docs/private-beta-acceptance.json <candidate-commit-sha>
   ```

7. Dispatch the signed release workflow with the same acceptance-report path and candidate SHA. The workflow verifies the committed evidence first, checks out the exact accepted candidate, builds it, signs it, and creates the release tag against that candidate.

The verifier rejects hand-edited summaries, reports outside the repository, uncommitted evidence, missing candidate commits, source-report checksum mismatches, and candidate-SHA mismatches.

## Automated gates

Run on Windows x64 from a clean checkout of the candidate:

```powershell
npm ci
npm run audit:production
npm run lint
$env:GHOST_WRITER_SKIP_HARDWARE_AUDIO = "1"
npm test
npm run build:desktop
Push-Location electron/native
cargo check --locked --target x86_64-pc-windows-msvc
npx @napi-rs/cli build --platform --release --target x86_64-pc-windows-msvc
Pop-Location
npx electron-builder --win --x64 --publish never
node scripts/check_packaged_app.js
```

Required results:

- Zero lint errors
- Zero critical or high production dependency findings
- All unit, regression, semantic-answer, acceptance-tooling, and integration tests pass
- Native Rust check and native addon build pass
- Remote viewer exists in the packaged resources
- Optional model files are not bundled
- Installer is no larger than 600 MB
- Packaged application reaches the ready-state smoke signal
- Installer Authenticode signature is valid
- Fresh SHA-256 checksums and update metadata match the release

## Acoustic fixture matrix

Use the same supported Windows x64 machine and selected microphone for every comparison. The supported performance profile is an RTX 4060 Ti-class PC.

| Fixture | Required variation |
| --- | --- |
| Laptop playback | Near, medium, and far laptop-speaker placement |
| Remote voices | At least three distinct speakers across the run |
| Noise | Quiet room, fan noise, keyboard noise, and moderate background speech |
| Pauses | Short pauses, long pauses, and a resumed question |
| Device lifecycle | Microphone unplug/replug and default-device change |
| Overlap | User and laptop speech at the same time |

Use human-reviewed utterance boundaries and roles as ground truth. Set `scoreSpeakerMetrics` only for quiet fixtures. The aggregator excludes overlapping and ambiguous segments from the two-speaker F1 calculation, but separately requires every such segment to be marked `unknown`.

The raw report must cover every named condition, at least three anonymized remote-speaker IDs, at least 20 scored quiet/non-overlapping speaker segments, and at least 20 observations for each p95 series. These are minimum evidence sizes, not product-performance targets.

Required results:

- Macro F1 across `user` and `interviewer` segments is at least 0.90.
- False `user` attribution among non-user scored segments is no more than 0.02.
- Every ambiguous or overlapping segment is `unknown`.
- Context readiness p95 is no more than 2500 ms cloud and 5000 ms local.

## Ctrl+J fixtures

- Cloud first-token p95 is no more than 3000 ms.
- Approved local-model first-token p95 is no more than 8000 ms on the supported profile.
- Follow-up continuity: answer question A, ingest the user response, ingest “Why did you choose that?”, and verify that the next answer directly continues A without repeating its introduction or inventing facts.
- Semantic validation rejects refusals, irrelevant text, unsupported claims, empty output, JSON/tool calls, and coaching/meta commentary.
- Repeated presses, cancellation, and delayed tokens never merge two request IDs.
- No clear interviewer question produces a recoverable status, not a fabricated answer.
- Both cloud and local room-microphone modes pass, and the remote display passes its enable/disable lifecycle.

## Soak and installation

- Complete one contiguous 60-minute meeting with at least one provider reconnect and microphone disconnect/reconnect. Separate shorter runs are not added together.
- Observe no crash, duplicate finalized segment, silent unnoticed failure, or cross-request token merge.
- Verify clean install, upgrade, and uninstall on a clean Windows x64 machine.
- Verify the native addon and packaged remote viewer.

## Real-meeting promotion gate

Complete at least five successful, consented private-beta meetings. Use unique anonymized meeting IDs and record no transcript or audio content. A reviewer must verify consent, privacy disclosure, and the observations before setting `approvedBy` and `approvedAt`.

Automated success does not replace these physical gates. See [Rollback](ROLLBACK.md) for recovery after promotion.
