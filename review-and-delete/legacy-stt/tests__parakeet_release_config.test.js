const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..');
const launchConfig = JSON.parse(
    fs.readFileSync(path.join(projectRoot, 'config', 'launch-config.json'), 'utf8')
);
const releaseConfigSource = fs.readFileSync(
    path.join(projectRoot, 'electron', 'audio', 'parakeetReleaseConfig.ts'),
    'utf8'
);

function parseParakeetVersion(output) {
    const match = output.match(/parakeet(?:\.cpp)?\s+v?(\d+\.\d+\.\d+)/i)
        || output.match(/version[:=\s]+v?(\d+\.\d+\.\d+)/i);
    return match?.[1] ?? null;
}

function isParakeetVersionCompatible(detectedVersion, minimumVersion) {
    if (!detectedVersion) {
        return true;
    }

    const toParts = (value) =>
        value.replace(/^v/i, '').split('.').map((part) => Number.parseInt(part, 10) || 0);

    const detected = toParts(detectedVersion);
    const minimum = toParts(minimumVersion);

    for (let index = 0; index < Math.max(detected.length, minimum.length); index += 1) {
        const left = detected[index] ?? 0;
        const right = minimum[index] ?? 0;
        if (left > right) return true;
        if (left < right) return false;
    }

    return true;
}

const parakeet = launchConfig.localStt.parakeet;
assert.equal(parakeet.fallbackVersion, 'v0.3.2');
assert.equal(parakeet.minimumCompatibleVersion, '0.3.2');
assert.equal(Object.keys(parakeet.models).length, 4);

assert.match(
    releaseConfigSource,
    /launchConfig\.localStt\?\.parakeet/
);
assert.match(
    releaseConfigSource,
    /linuxCpuX64/
);
assert.match(
    releaseConfigSource,
    /platform === "linux"/
);

const managerSource = fs.readFileSync(
    path.join(projectRoot, 'electron', 'audio', 'ParakeetModelManager.ts'),
    'utf8'
);

assert.match(
    managerSource,
    /exactReleaseAssetUrl\(releaseAssets, `parakeet-\$\{releaseVersion\}-bin-win-cuda-x64\.zip`\)/
);
assert.doesNotMatch(
    managerSource,
    /includes\('win-cuda-x64\.zip'\)/
);

assert.equal(parseParakeetVersion('parakeet.cpp v0.3.2 usage:'), '0.3.2');
assert.equal(isParakeetVersionCompatible('0.3.2', '0.3.2'), true);
assert.equal(isParakeetVersionCompatible('0.3.1', '0.3.2'), false);
assert.equal(isParakeetVersionCompatible(null, '0.3.2'), true);

console.log('parakeet_release_config.test.js: all assertions passed');
