const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_CONFIG_PATH = path.join(ROOT, 'config', 'ms-store.json');

const TEST_PREVIEW_CONFIG = {
    identityName: 'LaZyLabs.GhostWriterPreview',
    publisher: 'CN=LaZyLabsPreview',
    publisherDisplayName: 'LaZy Labs Preview',
    applicationId: 'GhostWriter',
    displayName: 'Ghost Writer',
    backgroundColor: '#020205',
};

function readJsonConfig(configPath) {
    if (!configPath || !fs.existsSync(configPath)) {
        return {};
    }
    const raw = fs.readFileSync(configPath, 'utf8');
    return JSON.parse(raw);
}

function resolveStoreConfig(options = {}) {
    const {
        env = process.env,
        configFile = DEFAULT_CONFIG_PATH,
        allowTestIdentity = false,
    } = options;

    const fileConfig = readJsonConfig(configFile);

    const identityName = (env.MS_STORE_IDENTITY_NAME || fileConfig.identityName || '').trim();
    const publisher = (env.MS_STORE_PUBLISHER || fileConfig.publisher || '').trim();
    const publisherDisplayName = (
        env.MS_STORE_PUBLISHER_DISPLAY_NAME ||
        fileConfig.publisherDisplayName ||
        'LaZy Labs'
    ).trim();
    const applicationId = (env.MS_STORE_APPLICATION_ID || fileConfig.applicationId || 'GhostWriter').trim();
    const displayName = (env.MS_STORE_DISPLAY_NAME || fileConfig.displayName || 'Ghost Writer').trim();
    const backgroundColor = (env.MS_STORE_BACKGROUND_COLOR || fileConfig.backgroundColor || '#020205').trim();

    if (!identityName || !publisher) {
        if (allowTestIdentity) {
            return { ...TEST_PREVIEW_CONFIG, isPreviewIdentity: true };
        }
        throw new Error(
            'Missing Microsoft Store identity. Set MS_STORE_IDENTITY_NAME and MS_STORE_PUBLISHER env vars or create config/ms-store.json (see config/ms-store.example.json), or pass --test-build for an unsigned preview.'
        );
    }

    if (!/^CN=/i.test(publisher)) {
        throw new Error(`MS_STORE_PUBLISHER must start with "CN=" (received "${publisher}").`);
    }

    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(applicationId)) {
        throw new Error(`MS_STORE_APPLICATION_ID must be alphanumeric starting with a letter (received "${applicationId}").`);
    }

    return {
        identityName,
        publisher,
        publisherDisplayName,
        applicationId,
        displayName,
        backgroundColor,
        isPreviewIdentity: false,
    };
}

function buildElectronBuilderStoreArgs(config) {
    return [
        '--win',
        'appx',
        '--x64',
        '--publish',
        'never',
        `-c.appx.identityName=${config.identityName}`,
        `-c.appx.publisher=${config.publisher}`,
        `-c.appx.publisherDisplayName=${config.publisherDisplayName}`,
        `-c.appx.applicationId=${config.applicationId}`,
        `-c.appx.displayName=${config.displayName}`,
        `-c.appx.backgroundColor=${config.backgroundColor}`,
        '-c.appx.electronUpdaterAware=false',
        '-c.win.artifactName=Ghost.Writer.Store.${version}.${ext}',
    ];
}

function runStoreBuild(argv = process.argv.slice(2)) {
    const allowTestIdentity = argv.includes('--test-build');
    const config = resolveStoreConfig({ allowTestIdentity });

    if (config.isPreviewIdentity) {
        console.warn('[ms-store] Building with --test-build preview identity (not for Partner Center upload).');
    } else {
        console.log(`[ms-store] Building MSIX/AppX upload package for ${config.identityName}`);
    }

    const requiredAssets = [
        'StoreLogo.png',
        'Square44x44Logo.png',
        'Square150x150Logo.png',
        'Wide310x150Logo.png',
    ];
    for (const filename of requiredAssets) {
        const fullPath = path.join(ROOT, 'assets', 'appx', filename);
        if (!fs.existsSync(fullPath)) {
            throw new Error(`Missing MSIX visual asset: ${fullPath}. Run "node scripts/generate_msix_assets.js" first.`);
        }
    }

    const builderCli = require.resolve('electron-builder/out/cli/cli.js', { paths: [ROOT] });
    const args = buildElectronBuilderStoreArgs(config);

    const res = spawnSync(process.execPath, [builderCli, ...args], {
        cwd: ROOT,
        stdio: 'inherit',
        env: {
            ...process.env,
            CSC_IDENTITY_AUTO_DISCOVERY: 'false',
        },
    });

    if (res.status !== 0) {
        process.exit(res.status || 1);
    }

    console.log('[ms-store] Store package generated under release/ (Ghost.Writer.Store.<version>.appx).');
}

if (require.main === module) {
    try {
        runStoreBuild();
    } catch (error) {
        console.error('[ms-store] Error:', error instanceof Error ? error.message : error);
        process.exit(1);
    }
}

module.exports = {
    TEST_PREVIEW_CONFIG,
    resolveStoreConfig,
    buildElectronBuilderStoreArgs,
};
