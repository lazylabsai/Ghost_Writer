const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { aggregateAcceptanceReport } = require('./lib/private_beta_acceptance');

const inputPath = process.argv[2];
const outputPath = process.argv[3];

if (!inputPath) {
  throw new Error(
    'Pass the raw session report path: node scripts/aggregate_acceptance_evidence.js <input> [output]',
  );
}

const repositoryRoot = path.resolve(__dirname, '..');
const resolvedInput = path.resolve(inputPath);
const relativeInput = path.relative(repositoryRoot, resolvedInput);
if (relativeInput.startsWith('..') || path.isAbsolute(relativeInput)) {
  throw new Error('The raw session report must be stored inside the repository.');
}
if (!fs.existsSync(resolvedInput)) {
  throw new Error(`Raw session report was not found: ${resolvedInput}`);
}

const inputBytes = fs.readFileSync(resolvedInput);
const report = JSON.parse(inputBytes.toString('utf8'));
const evidence = aggregateAcceptanceReport(report, {
  path: relativeInput.replaceAll(path.sep, '/'),
  sha256: crypto.createHash('sha256').update(inputBytes).digest('hex'),
});
const serialized = `${JSON.stringify(evidence, null, 2)}\n`;

if (outputPath) {
  const resolvedOutput = path.resolve(outputPath);
  const relativeOutput = path.relative(repositoryRoot, resolvedOutput);
  if (relativeOutput.startsWith('..') || path.isAbsolute(relativeOutput)) {
    throw new Error('The generated acceptance evidence must be stored inside the repository.');
  }
  fs.writeFileSync(resolvedOutput, serialized, 'utf8');
  console.log(`[acceptance] Wrote recomputed evidence to ${resolvedOutput}`);
} else {
  process.stdout.write(serialized);
}
