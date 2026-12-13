const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const root = path.resolve(__dirname, '..');
const configuredPackagePath = process.env.GHOST_WRITER_PACKAGE_DIR
  ? path.resolve(process.env.GHOST_WRITER_PACKAGE_DIR)
  : path.join(root, 'release');
const configuredIsUnpacked = fs.existsSync(path.join(configuredPackagePath, 'resources', 'app.asar'));
const releaseRoot = configuredIsUnpacked
  ? path.dirname(configuredPackagePath)
  : configuredPackagePath;
const unpacked = configuredIsUnpacked
  ? configuredPackagePath
  : path.join(releaseRoot, 'win-unpacked');
const resources = path.join(unpacked, 'resources');
const appAsar = path.join(resources, 'app.asar');
const remoteViewer = path.join(resources, 'remote-display', 'index.html');
const executable = path.join(unpacked, 'Ghost Writer.exe');
const maxInstallerBytes = 600 * 1024 * 1024;

function fail(message) {
  throw new Error(`[packaged-app] ${message}`);
}

if (!fs.existsSync(appAsar)) fail('resources/app.asar is missing.');
if (!fs.existsSync(remoteViewer)) fail('remote-display/index.html is missing.');
if (!fs.existsSync(executable)) fail('Ghost Writer.exe is missing.');

for (const entry of fs.readdirSync(releaseRoot)) {
  if (!entry.endsWith('.exe') || !entry.startsWith('Ghost.Writer.Setup.')) continue;
  const size = fs.statSync(path.join(releaseRoot, entry)).size;
  if (size > maxInstallerBytes) {
    fail(`${entry} is ${(size / 1024 / 1024).toFixed(1)} MB; the private-beta limit is 600 MB.`);
  }
}

const forbiddenPackagedModels = [
  'pyannote-segmentation',
  '3dspeaker_speech',
  '.gguf',
  '.safetensors',
];
const walk = (directory) => {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (forbiddenPackagedModels.some((needle) => entry.name.toLowerCase().includes(needle))) {
      fail(`Optional model was bundled into the installer: ${target}`);
    }
    if (entry.isDirectory()) walk(target);
  }
};
walk(resources);

const smokeUserDataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ghost-writer-smoke-'));
const cleanupSmokeDir = () => {
  try {
    fs.rmSync(smokeUserDataRoot, { recursive: true, force: true });
  } catch {
    // Best-effort temp cleanup after smoke process exits.
  }
};

const child = spawn(executable, [], {
  env: {
    ...process.env,
    APPDATA: smokeUserDataRoot,
    LOCALAPPDATA: smokeUserDataRoot,
    GHOST_WRITER_USER_DATA_DIR: smokeUserDataRoot,
    GHOST_WRITER_PACKAGED_SMOKE_TEST: '1',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
});
let output = '';
child.stdout.on('data', (chunk) => { output += chunk.toString(); });
child.stderr.on('data', (chunk) => { output += chunk.toString(); });

const timeout = setTimeout(() => {
  child.kill();
  cleanupSmokeDir();
  fail(`Packaged app did not exit after its smoke-test ready signal.\n${output}`);
}, 45_000);

child.on('error', (error) => {
  clearTimeout(timeout);
  cleanupSmokeDir();
  fail(`Could not launch packaged app: ${error.message}`);
});
child.on('exit', (code) => {
  clearTimeout(timeout);
  cleanupSmokeDir();
  if (code !== 0 || !output.includes('[SmokeTest] Packaged app reached ready state.')) {
    fail(`Packaged app smoke test failed with exit code ${code}.\n${output}`);
  }
  console.log('[packaged-app] Layout, size, optional-model, and startup checks passed.');
});
