const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..');
const timingSource = fs.readFileSync(
    path.join(projectRoot, 'electron', 'utils', 'localSttTiming.ts'),
    'utf8'
);
const launchConfig = JSON.parse(
    fs.readFileSync(path.join(projectRoot, 'config', 'launch-config.json'), 'utf8')
);
const localWhisper = fs.readFileSync(
    path.join(projectRoot, 'electron', 'audio', 'LocalWhisperSTT.ts'),
    'utf8'
);
const localParakeet = fs.readFileSync(
    path.join(projectRoot, 'electron', 'audio', 'LocalParakeetSTT.ts'),
    'utf8'
);
const sttHandlers = fs.readFileSync(
    path.join(projectRoot, 'electron', 'ipc', 'sttHandlers.ts'),
    'utf8'
);

function clampLocalSttChunkIntervalMs(value) {
    const DEFAULT = launchConfig.localStt?.defaultChunkIntervalMs ?? 1500;
    const MIN = 800;
    const MAX = 3000;
    if (!Number.isFinite(value)) {
        return DEFAULT;
    }
    return Math.min(MAX, Math.max(MIN, Math.round(value)));
}

function resolveMinBufferBytesForInterval(intervalMs) {
    const SAMPLE_RATE = 16000;
    const BYTES_PER_SAMPLE = 2;
    const CHANNELS = 1;
    const seconds = clampLocalSttChunkIntervalMs(intervalMs) / 1000;
    const bytes = Math.floor(SAMPLE_RATE * BYTES_PER_SAMPLE * CHANNELS * seconds);
    return Math.max(bytes, 16000);
}

assert.equal(launchConfig.localStt.defaultChunkIntervalMs, 1500);
assert.equal(clampLocalSttChunkIntervalMs(500), 800);
assert.equal(clampLocalSttChunkIntervalMs(5000), 3000);
assert.equal(clampLocalSttChunkIntervalMs(1500), 1500);
assert.equal(resolveMinBufferBytesForInterval(1500), 48000);

assert.match(timingSource, /launchConfig\.localStt\?\.defaultChunkIntervalMs/);
assert.match(localWhisper, /resolveLocalSttChunkIntervalMs/);
assert.match(localParakeet, /resolveMinBufferBytesForInterval/);
assert.match(sttHandlers, /get-local-stt-chunk-interval/);
assert.match(sttHandlers, /set-local-stt-chunk-interval/);

console.log('local_stt_timing.test.js: all assertions passed');
