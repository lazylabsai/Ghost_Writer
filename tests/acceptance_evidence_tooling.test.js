const assert = require('node:assert/strict');
const test = require('node:test');
const {
  aggregateAcceptanceReport,
  percentile,
  validateAcceptanceEvidence,
  validateRawReport,
} = require('../scripts/lib/private_beta_acceptance');

const fullSha = '1234567890abcdef1234567890abcdef12345678';
const twentySamples = (value) => Array.from({ length: 20 }, (_, index) => value + index);
const scoredSegments = Array.from({ length: 20 }, (_, index) => ({
  groundTruthRole: index % 2 === 0 ? 'user' : 'interviewer',
  predictedRole: index % 2 === 0 ? 'user' : 'interviewer',
  overlap: false,
  ambiguous: false,
}));
const makeValidReport = () => ({
  schemaVersion: 1,
  releaseRevision: fullSha,
  approvedBy: 'Private beta reviewer',
  approvedAt: '2026-07-28T12:00:00Z',
  acousticFixtures: [
    {
      fixtureId: 'quiet-two-speaker',
      remoteSpeakerId: 'speaker-a',
      conditions: [
        'laptop-near',
        'noise-quiet',
        'pause-short',
        'device-stable',
      ],
      scoreSpeakerMetrics: true,
      segments: [
        ...scoredSegments,
      ],
    },
    {
      fixtureId: 'medium-noisy-lifecycle',
      remoteSpeakerId: 'speaker-b',
      conditions: [
        'laptop-medium',
        'noise-fan',
        'noise-keyboard',
        'pause-long',
        'device-microphone-reconnect',
      ],
      scoreSpeakerMetrics: false,
      segments: [
        {
          groundTruthRole: 'interviewer',
          predictedRole: 'interviewer',
          overlap: false,
          ambiguous: false,
        },
      ],
    },
    {
      fixtureId: 'far-background-overlap',
      remoteSpeakerId: 'speaker-c',
      conditions: [
        'laptop-far',
        'noise-background-speech',
        'pause-resumed-question',
        'device-default-change',
        'overlap',
      ],
      scoreSpeakerMetrics: false,
      segments: [
        {
          groundTruthRole: 'unknown',
          predictedRole: 'unknown',
          overlap: true,
          ambiguous: true,
        },
      ],
    },
  ],
  latencySamples: {
    cloudContextReadyMs: twentySamples(1000),
    localContextReadyMs: twentySamples(2000),
    cloudCtrlJFirstTokenMs: twentySamples(1500),
    localCtrlJFirstTokenMs: twentySamples(3000),
  },
  scenarioChecks: {
    followUpContinuityPassed: true,
    semanticAnswerGatePassed: true,
    requestIsolationPassed: true,
    cloudRoomModePassed: true,
    localRoomModePassed: true,
    remoteDisplayLifecyclePassed: true,
  },
  realMeetings: Array.from({ length: 5 }, (_, index) => ({
    meetingId: `meeting-${index + 1}`,
    consented: true,
    successful: true,
  })),
  soakRuns: [
    {
      durationMinutes: 60,
      deviceReconnectPassed: true,
      noCrash: true,
      noDuplicateFinalSegments: true,
      noSilentFailure: true,
    },
  ],
  installer: {
    sizeMb: 166,
    cleanInstallPassed: true,
    upgradePassed: true,
    uninstallPassed: true,
    nativeAddonPassed: true,
    remoteViewerPassed: true,
  },
  privacyDisclosureVerified: true,
});

test('uses nearest-rank p95 with at least twenty observations', () => {
  assert.equal(percentile(Array.from({ length: 20 }, (_, index) => index + 1), 0.95), 19);
});

test('recomputes release evidence from raw observations', () => {
  const evidence = aggregateAcceptanceReport(makeValidReport(), {
    path: 'docs/private-beta-session-report.json',
    sha256: 'a'.repeat(64),
  });

  assert.equal(evidence.successfulRealMeetings, 5);
  assert.equal(evidence.speakerSegmentF1, 1);
  assert.equal(evidence.falseUserAttributionRate, 0);
  assert.equal(evidence.overlapMarkedUnknownRate, 1);
  assert.equal(evidence.cloudContextReadyP95Ms, 1018);
  assert.equal(evidence.soakMinutes, 60);
  assert.deepEqual(validateAcceptanceEvidence(evidence), []);
});

test('does not sum separate short soak runs into a passing soak', () => {
  const report = makeValidReport();
  report.soakRuns = report.soakRuns.map((run) => ({ ...run, durationMinutes: 30 }));
  report.soakRuns.push({ ...report.soakRuns[0] });
  const evidence = aggregateAcceptanceReport(report, {
    path: 'docs/private-beta-session-report.json',
    sha256: 'b'.repeat(64),
  });

  assert.equal(evidence.soakMinutes, 30);
  assert.match(validateAcceptanceEvidence(evidence).join('\n'), /soakMinutes/);
});

test('rejects condition mismatches and undersized latency samples', () => {
  const report = makeValidReport();
  report.acousticFixtures[2].segments = [
    {
      groundTruthRole: 'interviewer',
      predictedRole: 'interviewer',
      overlap: false,
      ambiguous: false,
    },
  ];
  report.latencySamples.cloudContextReadyMs = [1000];

  assert.match(
    validateRawReport(report).join('\n'),
    /at least 20 samples/,
  );
  assert.match(
    validateRawReport(report).join('\n'),
    /include overlap exactly/,
  );
  assert.throws(
    () => aggregateAcceptanceReport(report, {
      path: 'docs/private-beta-session-report.json',
      sha256: 'c'.repeat(64),
    }),
    /Raw private-beta report is invalid/,
  );
});
