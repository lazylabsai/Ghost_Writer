const GATES = Object.freeze({
  successfulRealMeetings: 5,
  speakerSegmentF1: 0.9,
  falseUserAttributionRate: 0.02,
  overlapMarkedUnknownRate: 1,
  cloudContextReadyP95Ms: 2500,
  localContextReadyP95Ms: 5000,
  cloudCtrlJFirstTokenP95Ms: 3000,
  localCtrlJFirstTokenP95Ms: 8000,
  soakMinutes: 60,
  installerSizeMb: 600,
  minimumLatencySamples: 20,
  minimumScoredSpeakerSegments: 20,
});

const SPEAKER_ROLES = new Set(['user', 'interviewer', 'unknown']);
const SCORED_SPEAKER_ROLES = ['user', 'interviewer'];
const ACOUSTIC_CONDITIONS = new Set([
  'laptop-near',
  'laptop-medium',
  'laptop-far',
  'noise-quiet',
  'noise-fan',
  'noise-keyboard',
  'noise-background-speech',
  'pause-short',
  'pause-long',
  'pause-resumed-question',
  'device-stable',
  'device-microphone-reconnect',
  'device-default-change',
  'overlap',
]);
const REQUIRED_ACOUSTIC_CONDITIONS = [
  'laptop-near',
  'laptop-medium',
  'laptop-far',
  'noise-quiet',
  'noise-fan',
  'noise-keyboard',
  'noise-background-speech',
  'pause-short',
  'pause-long',
  'pause-resumed-question',
  'device-microphone-reconnect',
  'device-default-change',
  'overlap',
];
const REQUIRED_SCENARIO_CHECKS = [
  'followUpContinuityPassed',
  'semanticAnswerGatePassed',
  'requestIsolationPassed',
  'cloudRoomModePassed',
  'localRoomModePassed',
  'remoteDisplayLifecyclePassed',
];
const REQUIRED_SOAK_CHECKS = [
  'deviceReconnectPassed',
  'noCrash',
  'noDuplicateFinalSegments',
  'noSilentFailure',
];
const REQUIRED_INSTALLER_CHECKS = [
  'cleanInstallPassed',
  'upgradePassed',
  'uninstallPassed',
  'nativeAddonPassed',
  'remoteViewerPassed',
];
const LATENCY_FIELDS = [
  'cloudContextReadyMs',
  'localContextReadyMs',
  'cloudCtrlJFirstTokenMs',
  'localCtrlJFirstTokenMs',
];

const isObject = (value) => (
  value !== null
  && typeof value === 'object'
  && !Array.isArray(value)
);

const isFullCommitSha = (value) => (
  typeof value === 'string'
  && /^[a-f0-9]{40}$/i.test(value)
);

const percentile = (values, fraction) => {
  if (!Array.isArray(values) || values.length === 0) {
    throw new Error('Cannot calculate a percentile without samples.');
  }
  if (!Number.isFinite(fraction) || fraction <= 0 || fraction > 1) {
    throw new Error('Percentile fraction must be greater than zero and no more than one.');
  }

  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.max(0, Math.ceil(sorted.length * fraction) - 1);
  return sorted[index];
};

const calculateRoleF1 = (segments, role) => {
  let truePositive = 0;
  let falsePositive = 0;
  let falseNegative = 0;

  for (const segment of segments) {
    if (segment.predictedRole === role && segment.groundTruthRole === role) truePositive += 1;
    if (segment.predictedRole === role && segment.groundTruthRole !== role) falsePositive += 1;
    if (segment.predictedRole !== role && segment.groundTruthRole === role) falseNegative += 1;
  }

  const precisionDenominator = truePositive + falsePositive;
  const recallDenominator = truePositive + falseNegative;
  const precision = precisionDenominator === 0 ? 0 : truePositive / precisionDenominator;
  const recall = recallDenominator === 0 ? 0 : truePositive / recallDenominator;
  return precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
};

const validateRawReport = (report) => {
  const failures = [];
  const requireText = (parent, field, label = field) => {
    if (!isObject(parent) || typeof parent[field] !== 'string' || !parent[field].trim()) {
      failures.push(`${label} must be a non-empty string`);
    }
  };
  const requireBoolean = (parent, field, label = field) => {
    if (!isObject(parent) || typeof parent[field] !== 'boolean') {
      failures.push(`${label} must be a boolean`);
    }
  };

  if (!isObject(report)) return ['report must be a JSON object'];
  if (report.schemaVersion !== 1) failures.push('schemaVersion must be 1');
  if (!isFullCommitSha(report.releaseRevision)) {
    failures.push('releaseRevision must be a full 40-character Git commit SHA');
  }
  requireText(report, 'approvedBy');
  requireText(report, 'approvedAt');
  const approvedAt = Date.parse(report.approvedAt);
  if (!Number.isFinite(approvedAt) || approvedAt > Date.now()) {
    failures.push('approvedAt must be a valid date that is not in the future');
  }

  if (!Array.isArray(report.acousticFixtures) || report.acousticFixtures.length === 0) {
    failures.push('acousticFixtures must contain at least one fixture');
  } else {
    const observedConditions = new Set();
    const remoteSpeakerIds = new Set();
    const fixtureIds = new Set();
    report.acousticFixtures.forEach((fixture, fixtureIndex) => {
      const fixtureLabel = `acousticFixtures[${fixtureIndex}]`;
      requireText(fixture, 'fixtureId', `${fixtureLabel}.fixtureId`);
      if (isObject(fixture) && typeof fixture.fixtureId === 'string') {
        if (fixtureIds.has(fixture.fixtureId)) {
          failures.push(`${fixtureLabel}.fixtureId must be unique`);
        }
        fixtureIds.add(fixture.fixtureId);
      }
      requireText(fixture, 'remoteSpeakerId', `${fixtureLabel}.remoteSpeakerId`);
      if (isObject(fixture) && typeof fixture.remoteSpeakerId === 'string') {
        remoteSpeakerIds.add(fixture.remoteSpeakerId.trim());
      }
      if (!isObject(fixture) || !Array.isArray(fixture.conditions) || fixture.conditions.length === 0) {
        failures.push(`${fixtureLabel}.conditions must contain at least one condition`);
      } else {
        fixture.conditions.forEach((condition) => {
          if (!ACOUSTIC_CONDITIONS.has(condition)) {
            failures.push(`${fixtureLabel}.conditions contains unsupported value: ${condition}`);
          } else {
            observedConditions.add(condition);
          }
        });
      }
      if (!isObject(fixture) || typeof fixture.scoreSpeakerMetrics !== 'boolean') {
        failures.push(`${fixtureLabel}.scoreSpeakerMetrics must be a boolean`);
      }
      if (
        isObject(fixture)
        && fixture.scoreSpeakerMetrics === true
        && (
          !Array.isArray(fixture.conditions)
          || !fixture.conditions.includes('noise-quiet')
          || fixture.conditions.some(
            (condition) => condition.startsWith('noise-') && condition !== 'noise-quiet',
          )
          || fixture.conditions.includes('overlap')
        )
      ) {
        failures.push(`${fixtureLabel} can score speaker metrics only under quiet, non-overlap conditions`);
      }
      if (!isObject(fixture) || !Array.isArray(fixture.segments) || fixture.segments.length === 0) {
        failures.push(`${fixtureLabel}.segments must contain at least one segment`);
        return;
      }
      fixture.segments.forEach((segment, segmentIndex) => {
        const segmentLabel = `${fixtureLabel}.segments[${segmentIndex}]`;
        if (!isObject(segment) || !SPEAKER_ROLES.has(segment.groundTruthRole)) {
          failures.push(`${segmentLabel}.groundTruthRole must be user, interviewer, or unknown`);
        }
        if (!isObject(segment) || !SPEAKER_ROLES.has(segment.predictedRole)) {
          failures.push(`${segmentLabel}.predictedRole must be user, interviewer, or unknown`);
        }
        requireBoolean(segment, 'overlap', `${segmentLabel}.overlap`);
        requireBoolean(segment, 'ambiguous', `${segmentLabel}.ambiguous`);
      });
      const containsOverlapSegment = fixture.segments.some((segment) => segment.overlap === true);
      const declaresOverlap = Array.isArray(fixture.conditions)
        && fixture.conditions.includes('overlap');
      if (containsOverlapSegment !== declaresOverlap) {
        failures.push(
          `${fixtureLabel}.conditions must include overlap exactly when an overlapping segment exists`,
        );
      }
    });
    REQUIRED_ACOUSTIC_CONDITIONS.forEach((condition) => {
      if (!observedConditions.has(condition)) {
        failures.push(`acousticFixtures must cover condition: ${condition}`);
      }
    });
    if (remoteSpeakerIds.size < 3) {
      failures.push('acousticFixtures must cover at least three distinct remoteSpeakerId values');
    }
  }

  if (!isObject(report.latencySamples)) {
    failures.push('latencySamples must be an object');
  } else {
    for (const field of LATENCY_FIELDS) {
      const samples = report.latencySamples[field];
      if (!Array.isArray(samples) || samples.length < GATES.minimumLatencySamples) {
        failures.push(
          `latencySamples.${field} must contain at least ${GATES.minimumLatencySamples} samples`,
        );
        continue;
      }
      if (samples.some((sample) => !Number.isFinite(sample) || sample < 0)) {
        failures.push(`latencySamples.${field} must contain only non-negative finite numbers`);
      }
    }
  }

  if (!isObject(report.scenarioChecks)) {
    failures.push('scenarioChecks must be an object');
  } else {
    REQUIRED_SCENARIO_CHECKS.forEach((field) => (
      requireBoolean(report.scenarioChecks, field, `scenarioChecks.${field}`)
    ));
  }

  if (!Array.isArray(report.realMeetings)) {
    failures.push('realMeetings must be an array');
  } else {
    const meetingIds = new Set();
    report.realMeetings.forEach((meeting, meetingIndex) => {
      const meetingLabel = `realMeetings[${meetingIndex}]`;
      requireText(meeting, 'meetingId', `${meetingLabel}.meetingId`);
      requireBoolean(meeting, 'consented', `${meetingLabel}.consented`);
      requireBoolean(meeting, 'successful', `${meetingLabel}.successful`);
      if (isObject(meeting) && typeof meeting.meetingId === 'string') {
        if (meetingIds.has(meeting.meetingId)) {
          failures.push(`${meetingLabel}.meetingId must be unique`);
        }
        meetingIds.add(meeting.meetingId);
      }
    });
  }

  if (!Array.isArray(report.soakRuns) || report.soakRuns.length === 0) {
    failures.push('soakRuns must contain at least one run');
  } else {
    report.soakRuns.forEach((run, runIndex) => {
      const runLabel = `soakRuns[${runIndex}]`;
      if (!isObject(run) || !Number.isFinite(run.durationMinutes) || run.durationMinutes < 0) {
        failures.push(`${runLabel}.durationMinutes must be a non-negative finite number`);
      }
      REQUIRED_SOAK_CHECKS.forEach((field) => (
        requireBoolean(run, field, `${runLabel}.${field}`)
      ));
    });
  }

  if (!isObject(report.installer)) {
    failures.push('installer must be an object');
  } else {
    if (!Number.isFinite(report.installer.sizeMb) || report.installer.sizeMb < 0) {
      failures.push('installer.sizeMb must be a non-negative finite number');
    }
    REQUIRED_INSTALLER_CHECKS.forEach((field) => (
      requireBoolean(report.installer, field, `installer.${field}`)
    ));
  }
  requireBoolean(report, 'privacyDisclosureVerified');

  return failures;
};

const aggregateAcceptanceReport = (report, source) => {
  const failures = validateRawReport(report);
  if (failures.length > 0) {
    throw new Error(`Raw private-beta report is invalid:\n- ${failures.join('\n- ')}`);
  }

  const scoredSegments = report.acousticFixtures
    .filter((fixture) => fixture.scoreSpeakerMetrics)
    .flatMap((fixture) => fixture.segments)
    .filter((segment) => (
      !segment.overlap
      && !segment.ambiguous
      && SCORED_SPEAKER_ROLES.includes(segment.groundTruthRole)
    ));
  const scoredRoles = new Set(scoredSegments.map((segment) => segment.groundTruthRole));
  if (scoredSegments.length < GATES.minimumScoredSpeakerSegments) {
    throw new Error(
      `Scored acoustic fixtures must contain at least ${GATES.minimumScoredSpeakerSegments}`
      + ' quiet, non-overlapping user/interviewer segments.',
    );
  }
  for (const role of SCORED_SPEAKER_ROLES) {
    if (!scoredRoles.has(role)) {
      throw new Error(`Scored acoustic fixtures must contain at least one ${role} segment.`);
    }
  }

  const uncertainSegments = report.acousticFixtures
    .flatMap((fixture) => fixture.segments)
    .filter((segment) => segment.overlap || segment.ambiguous);
  if (uncertainSegments.length === 0) {
    throw new Error('Acoustic fixtures must contain at least one overlapping or ambiguous segment.');
  }

  const f1Scores = SCORED_SPEAKER_ROLES.map((role) => calculateRoleF1(scoredSegments, role));
  const speakerSegmentF1 = f1Scores.reduce((sum, score) => sum + score, 0) / f1Scores.length;
  const nonUserSegments = scoredSegments.filter((segment) => segment.groundTruthRole !== 'user');
  const falseUserSegments = nonUserSegments.filter((segment) => segment.predictedRole === 'user');
  const unknownUncertainSegments = uncertainSegments.filter(
    (segment) => segment.predictedRole === 'unknown',
  );
  const successfulRealMeetings = report.realMeetings.filter(
    (meeting) => meeting.consented && meeting.successful,
  ).length;
  const passingSoakRuns = report.soakRuns.filter((run) => (
    REQUIRED_SOAK_CHECKS.every((field) => run[field] === true)
  ));
  const soakMinutes = passingSoakRuns.reduce(
    (longest, run) => Math.max(longest, run.durationMinutes),
    0,
  );
  const hasPassingSoak = passingSoakRuns.length > 0;

  return {
    schemaVersion: 1,
    sourceReportPath: source.path,
    sourceReportSha256: source.sha256,
    releaseRevision: report.releaseRevision.toLowerCase(),
    approvedBy: report.approvedBy.trim(),
    approvedAt: report.approvedAt,
    acousticFixtureCount: report.acousticFixtures.length,
    remoteSpeakerCount: new Set(
      report.acousticFixtures.map((fixture) => fixture.remoteSpeakerId.trim()),
    ).size,
    scoredSpeakerSegments: scoredSegments.length,
    uncertainSpeakerSegments: uncertainSegments.length,
    cloudContextReadySamples: report.latencySamples.cloudContextReadyMs.length,
    localContextReadySamples: report.latencySamples.localContextReadyMs.length,
    cloudCtrlJFirstTokenSamples: report.latencySamples.cloudCtrlJFirstTokenMs.length,
    localCtrlJFirstTokenSamples: report.latencySamples.localCtrlJFirstTokenMs.length,
    successfulRealMeetings,
    speakerSegmentF1,
    falseUserAttributionRate: falseUserSegments.length / nonUserSegments.length,
    overlapMarkedUnknownRate: unknownUncertainSegments.length / uncertainSegments.length,
    cloudContextReadyP95Ms: percentile(report.latencySamples.cloudContextReadyMs, 0.95),
    localContextReadyP95Ms: percentile(report.latencySamples.localContextReadyMs, 0.95),
    cloudCtrlJFirstTokenP95Ms: percentile(report.latencySamples.cloudCtrlJFirstTokenMs, 0.95),
    localCtrlJFirstTokenP95Ms: percentile(report.latencySamples.localCtrlJFirstTokenMs, 0.95),
    soakMinutes,
    installerSizeMb: report.installer.sizeMb,
    followUpContinuityPassed: report.scenarioChecks.followUpContinuityPassed,
    semanticAnswerGatePassed: report.scenarioChecks.semanticAnswerGatePassed,
    requestIsolationPassed: report.scenarioChecks.requestIsolationPassed,
    cloudRoomModePassed: report.scenarioChecks.cloudRoomModePassed,
    localRoomModePassed: report.scenarioChecks.localRoomModePassed,
    remoteDisplayLifecyclePassed: report.scenarioChecks.remoteDisplayLifecyclePassed,
    deviceReconnectPassed: hasPassingSoak,
    noDuplicateFinalSegments: hasPassingSoak,
    soakNoCrash: hasPassingSoak,
    soakNoSilentFailure: hasPassingSoak,
    cleanInstallPassed: report.installer.cleanInstallPassed,
    upgradePassed: report.installer.upgradePassed,
    uninstallPassed: report.installer.uninstallPassed,
    nativeAddonPassed: report.installer.nativeAddonPassed,
    remoteViewerPassed: report.installer.remoteViewerPassed,
    privacyDisclosureVerified: report.privacyDisclosureVerified,
  };
};

const validateAcceptanceEvidence = (evidence) => {
  const failures = [];
  const requireText = (field) => {
    if (typeof evidence[field] !== 'string' || !evidence[field].trim()) {
      failures.push(`${field} must be a non-empty string`);
    }
  };
  const requireAtLeast = (field, minimum) => {
    if (!Number.isFinite(evidence[field]) || evidence[field] < minimum) {
      failures.push(`${field} must be at least ${minimum}`);
    }
  };
  const requireAtMost = (field, maximum) => {
    if (!Number.isFinite(evidence[field]) || evidence[field] > maximum) {
      failures.push(`${field} must be no more than ${maximum}`);
    }
  };
  const requireTrue = (field) => {
    if (evidence[field] !== true) failures.push(`${field} must be true`);
  };

  if (!isObject(evidence)) return ['evidence must be a JSON object'];
  if (evidence.schemaVersion !== 1) failures.push('schemaVersion must be 1');
  requireText('sourceReportPath');
  if (
    typeof evidence.sourceReportSha256 !== 'string'
    || !/^[a-f0-9]{64}$/i.test(evidence.sourceReportSha256)
  ) {
    failures.push('sourceReportSha256 must be a 64-character SHA-256 digest');
  }
  if (!isFullCommitSha(evidence.releaseRevision)) {
    failures.push('releaseRevision must be a full 40-character Git commit SHA');
  }
  requireText('approvedBy');
  requireText('approvedAt');
  requireAtLeast('acousticFixtureCount', 1);
  requireAtLeast('remoteSpeakerCount', 3);
  requireAtLeast('scoredSpeakerSegments', GATES.minimumScoredSpeakerSegments);
  requireAtLeast('uncertainSpeakerSegments', 1);
  requireAtLeast('cloudContextReadySamples', GATES.minimumLatencySamples);
  requireAtLeast('localContextReadySamples', GATES.minimumLatencySamples);
  requireAtLeast('cloudCtrlJFirstTokenSamples', GATES.minimumLatencySamples);
  requireAtLeast('localCtrlJFirstTokenSamples', GATES.minimumLatencySamples);
  requireAtLeast('successfulRealMeetings', GATES.successfulRealMeetings);
  requireAtLeast('speakerSegmentF1', GATES.speakerSegmentF1);
  requireAtMost('falseUserAttributionRate', GATES.falseUserAttributionRate);
  requireAtLeast('overlapMarkedUnknownRate', GATES.overlapMarkedUnknownRate);
  requireAtMost('cloudContextReadyP95Ms', GATES.cloudContextReadyP95Ms);
  requireAtMost('localContextReadyP95Ms', GATES.localContextReadyP95Ms);
  requireAtMost('cloudCtrlJFirstTokenP95Ms', GATES.cloudCtrlJFirstTokenP95Ms);
  requireAtMost('localCtrlJFirstTokenP95Ms', GATES.localCtrlJFirstTokenP95Ms);
  requireAtLeast('soakMinutes', GATES.soakMinutes);
  requireAtMost('installerSizeMb', GATES.installerSizeMb);

  [
    ...REQUIRED_SCENARIO_CHECKS,
    'deviceReconnectPassed',
    'noDuplicateFinalSegments',
    'soakNoCrash',
    'soakNoSilentFailure',
    ...REQUIRED_INSTALLER_CHECKS,
    'privacyDisclosureVerified',
  ].forEach(requireTrue);

  const approvedAt = Date.parse(evidence.approvedAt);
  if (!Number.isFinite(approvedAt) || approvedAt > Date.now()) {
    failures.push('approvedAt must be a valid date that is not in the future');
  }

  return failures;
};

module.exports = {
  GATES,
  aggregateAcceptanceReport,
  percentile,
  validateAcceptanceEvidence,
  validateRawReport,
};
