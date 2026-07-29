const assert = require("assert");
const fs = require("fs");
const path = require("path");

const projectRoot = path.resolve(__dirname, "..");
const read = (...parts) => fs.readFileSync(path.join(projectRoot, ...parts), "utf8");

const parakeetManager = read("electron", "audio", "ParakeetModelManager.ts");
const parakeetReleaseConfig = read("electron", "audio", "parakeetReleaseConfig.ts");
const localParakeetStt = read("electron", "audio", "LocalParakeetSTT.ts");
const sttHandlers = read("electron", "ipc", "sttHandlers.ts");
const sttFactory = read("electron", "audio", "STTFactory.ts");
const fullPrivacyMode = read("electron", "utils", "fullPrivacyMode.ts");
const setupWizard = read("src", "components", "SetupWizard.tsx");
const sttSelector = read("src", "components", "ui", "SttProviderSelector.tsx");
const launchConfig = read("config", "launch-config.json");
const mainSource = read("electron", "main.ts");
const packageJson = JSON.parse(read("package.json"));

assert(
    parakeetReleaseConfig.includes("launchConfig.localStt?.parakeet"),
    "Parakeet release URLs must be sourced from launch config."
);

assert(
    JSON.parse(launchConfig).localStt?.parakeet?.fallbackVersion,
    "launch-config.json must define localStt.parakeet fallback metadata."
);

assert(
    parakeetManager.includes("validateBinaryBundle") &&
        parakeetManager.includes("getServerBinaryPath()") &&
        parakeetManager.includes("isParakeetVersionCompatible") &&
        parakeetManager.includes("downloadSpecificModel"),
    "ParakeetModelManager must validate CLI/server bundles, versions, and per-model downloads."
);

assert(
    parakeetManager.includes("exactReleaseAssetUrl") &&
        parakeetManager.includes("`parakeet-${releaseVersion}-bin-win-cuda-x64.zip`") &&
        !parakeetManager.includes("a.name.includes('win-cuda-x64.zip')"),
    "ParakeetModelManager must use exact release asset names so cudart bundles are not selected by substring."
);

assert(
    parakeetManager.includes("Parakeet CLI binary not found") &&
        parakeetManager.includes("hasServerBinary") &&
        parakeetManager.includes("executionMode = hasServerBinary ? 'server' : 'cli'") &&
        !parakeetManager.includes("Parakeet server binary not found"),
    "ParakeetModelManager must accept CLI-only upstream bundles and report server availability separately."
);

assert(
    parakeetManager.includes("binarySetupPromise") &&
        parakeetManager.includes("BINARY_RETRY_COOLDOWN_MS") &&
        parakeetManager.includes("binaryRetryCooldownMs"),
    "ParakeetModelManager must serialize setup and expose retry cooldown status to prevent repeated auto-download loops."
);

assert(
    parakeetManager.includes("linuxCpuX64") &&
        parakeetReleaseConfig.includes("isParakeetSupportedPlatform") &&
        parakeetReleaseConfig.includes('"linux"'),
    "Parakeet release config and manager must support Linux binaries."
);

assert(
    sttHandlers.includes('"get-local-stt-chunk-interval"'),
    "STT IPC must expose local chunk interval tuning."
);

assert(
    localParakeetStt.includes("shouldUseCpuOnlyMode") &&
        localParakeetStt.includes("cleanupOrphanedParakeetServers") &&
        localParakeetStt.includes("resolveLocalSttChunkIntervalMs") &&
        localParakeetStt.includes("parakeet-server not found; using CLI transcription mode") &&
        !localParakeetStt.includes("if (!gpu.isNvidia) {\n                args.push('-ng');"),
    "LocalParakeetSTT must use platform-aware CPU/GPU selection, chunk timing, optional server mode, and expose orphan cleanup."
);

assert(
    mainSource.includes("cleanupOrphanedParakeetServers"),
    "App startup must clean orphaned parakeet-server processes."
);

assert(
    sttHandlers.includes('"download-parakeet-model"') &&
        sttHandlers.includes('"set-local-parakeet-paths"') &&
        sttHandlers.includes("hasOperationalBinary") &&
        sttHandlers.includes("hasServerBinary"),
    "Parakeet IPC must expose download/path handlers and richer status fields."
);

assert(
    sttFactory.includes("local-parakeet") &&
        fullPrivacyMode.includes("localParakeetReady") &&
        fullPrivacyMode.includes("localSttReady"),
    "Full Privacy and STTFactory must treat Parakeet as a first-class local provider."
);

assert(
    setupWizard.includes("getParakeetStatus") &&
        setupWizard.includes("handleInstallRecommendedStt") &&
        setupWizard.includes("getRecommendedLocalSttEngine"),
    "Setup wizard must recommend and install Parakeet/Whisper during calibration."
);

assert(
    sttSelector.includes("getParakeetStatus") &&
        sttSelector.includes("Local Whisper or Local Parakeet"),
    "STT selector must poll Parakeet status separately and reflect Full Privacy policy."
);

assert(
    packageJson.scripts["test:parakeet"] &&
        packageJson.scripts["test:onboarding"],
    "package.json must include Parakeet and onboarding regression scripts."
);

console.log("parakeet_integration_regression.test.js: all assertions passed");
