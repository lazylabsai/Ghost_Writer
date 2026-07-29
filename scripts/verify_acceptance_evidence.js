const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const {
  aggregateAcceptanceReport,
  validateAcceptanceEvidence,
} = require('./lib/private_beta_acceptance');

const evidencePath = process.argv[2] || process.env.GHOST_WRITER_ACCEPTANCE_REPORT;
const requestedRevision = (
  process.argv[3]
  || process.env.GHOST_WRITER_CANDIDATE_REVISION
  || ''
).trim();

if (!evidencePath) {
  throw new Error(
    'Acceptance evidence is required. Pass a committed JSON path or set GHOST_WRITER_ACCEPTANCE_REPORT.',
  );
}

const repositoryRoot = path.resolve(__dirname, '..');
const ensureRepositoryFile = (filePath, label) => {
  const resolved = path.resolve(filePath);
  const relative = path.relative(repositoryRoot, resolved);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`${label} must be stored inside the repository.`);
  }
  if (!fs.existsSync(resolved)) {
    throw new Error(`${label} was not found: ${resolved}`);
  }
  return {
    resolved,
    relative: relative.replaceAll(path.sep, '/'),
  };
};
const ensureCommittedAndClean = ({ relative }, label) => {
  try {
    execFileSync('git', ['ls-files', '--error-unmatch', '--', relative], {
      cwd: repositoryRoot,
      stdio: 'ignore',
    });
    execFileSync('git', ['diff', '--quiet', '--', relative], {
      cwd: repositoryRoot,
      stdio: 'ignore',
    });
    execFileSync('git', ['diff', '--cached', '--quiet', '--', relative], {
      cwd: repositoryRoot,
      stdio: 'ignore',
    });
  } catch {
    throw new Error(`${label} must be committed and unchanged: ${relative}`);
  }
};

const evidenceFile = ensureRepositoryFile(evidencePath, 'Acceptance evidence');
const evidence = JSON.parse(fs.readFileSync(evidenceFile.resolved, 'utf8'));
if (typeof evidence.sourceReportPath !== 'string' || !evidence.sourceReportPath.trim()) {
  throw new Error('Acceptance evidence must name its raw sourceReportPath.');
}
const sourceFile = ensureRepositoryFile(
  path.resolve(repositoryRoot, evidence.sourceReportPath),
  'Raw acceptance report',
);
const sourceBytes = fs.readFileSync(sourceFile.resolved);
const sourceSha256 = crypto.createHash('sha256').update(sourceBytes).digest('hex');
const rawReport = JSON.parse(sourceBytes.toString('utf8'));
const recomputed = aggregateAcceptanceReport(rawReport, {
  path: sourceFile.relative,
  sha256: sourceSha256,
});
const failures = validateAcceptanceEvidence(evidence);

for (const [field, expected] of Object.entries(recomputed)) {
  const actual = evidence[field];
  const matches = (
    typeof expected === 'number'
      ? Number.isFinite(actual) && Math.abs(actual - expected) <= Number.EPSILON * 10
      : actual === expected
  );
  if (!matches) {
    failures.push(`${field} does not match the value recomputed from the raw report`);
  }
}

if (
  requestedRevision
  && evidence.releaseRevision.toLowerCase() !== requestedRevision.toLowerCase()
) {
  failures.push(`releaseRevision must match the requested candidate (${requestedRevision})`);
}

try {
  const resolvedRevision = execFileSync(
    'git',
    ['rev-parse', '--verify', `${evidence.releaseRevision}^{commit}`],
    { cwd: repositoryRoot, encoding: 'utf8' },
  ).trim();
  if (resolvedRevision.toLowerCase() !== evidence.releaseRevision.toLowerCase()) {
    failures.push('releaseRevision must resolve to the exact full candidate commit');
  }
} catch {
  failures.push('releaseRevision does not identify a commit available in this repository');
}

ensureCommittedAndClean(evidenceFile, 'Acceptance evidence');
ensureCommittedAndClean(sourceFile, 'Raw acceptance report');

if (failures.length > 0) {
  throw new Error(`Private-beta acceptance evidence failed:\n- ${failures.join('\n- ')}`);
}

console.log(
  `[acceptance] ${evidenceFile.relative} is reproducible from ${sourceFile.relative}`
  + ` and satisfies the Windows private-beta thresholds for ${evidence.releaseRevision}.`,
);
