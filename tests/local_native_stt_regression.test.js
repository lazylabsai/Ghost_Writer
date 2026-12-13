const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), "utf8");

const catalog = read("electron", "audio", "LocalSttModelCatalog.ts");
const manager = read("electron", "audio", "LocalSttModelManager.ts");
const provider = read("electron", "audio", "LocalNativeSTT.ts");
const sttFactory = read("electron", "audio", "STTFactory.ts");
const sttHandlers = read("electron", "ipc", "sttHandlers.ts");
const preload = read("electron", "preload.ts");
const settings = read("src", "components", "SettingsOverlay.tsx");
const localNativePanel = read("src", "components", "settings", "LocalNativeSttPanel.tsx");
const localModelRow = read("src", "components", "settings", "LocalSttModelRow.tsx");
const localSttStore = read("src", "lib", "localSttStore.ts");
const localSttUi = read("src", "lib", "localSttUi.ts");
const nativeLib = read("electron", "native", "src", "lib.rs");
const nativeTranscription = read("electron", "native", "src", "local_transcription.rs");
const nativeIndex = read("electron", "native", "index.js");
const packageJson = JSON.parse(read("package.json"));

assert(
  catalog.includes("parakeet-tdt-0.6b-v3") &&
    catalog.includes("moonshine-small-streaming-en") &&
    catalog.includes("sense-voice-int8") &&
    catalog.includes("canary-1b-v2") &&
    catalog.includes("sha256"),
  "Local native model catalog must include OTT-style model ids and checksums."
);

assert(
  manager.includes(".partial") &&
    manager.includes(".extracting") &&
    manager.includes("AbortController") &&
    manager.includes("verifySha256") &&
    manager.includes("mirrorBaseUrl") &&
    manager.includes("extractTarGz"),
  "LocalSttModelManager must implement resumable verified downloads, cancellation, mirror URLs, and directory extraction."
);

assert(
    manager.includes("Download ${model.name} before selecting it.") &&
    manager.includes("selected: this.getSelectedModelId() === model.id && isDownloaded") &&
    manager.includes("downloadSpeedMbps") &&
    manager.includes("readWavPcm16Mono16k") &&
    manager.includes("BENCHMARK_MAX_SECONDS") &&
    localSttStore.includes("create") &&
    localSttStore.includes("onLocalSttModelStatus") &&
    localSttStore.includes("benchmarkActiveModel") &&
    localSttUi.includes("adjustModelSpeedScores") &&
    localSttUi.includes("shouldWarnOnnxCpu") &&
    localModelRow.includes("Recommended") &&
    localNativePanel.includes("focusedModelId") &&
    localModelRow.includes("hover:border-text-tertiary") &&
    localNativePanel.includes("Whisper backend") &&
    localNativePanel.includes("ONNX backend") &&
    localNativePanel.includes("Auto all accelerators") &&
    localNativePanel.includes("DirectML is the Windows GPU path") &&
    localModelRow.includes("Est. speed") &&
    !`${localNativePanel}${localModelRow}`.includes("Pending download"),
  "Local-native UI/state must separate recommended from selected, show download progress, and label GPU accelerators clearly."
);

assert(
  provider.includes("LocalTranscriptionEngine") &&
    provider.includes("transcribePcm16") &&
    provider.includes("DirectML failed") &&
    provider.includes("moonshine-streaming") &&
    provider.includes("setAccelerator({ ort: 'cpu' })") &&
    !provider.includes("spawn(") &&
    !provider.includes("execFile("),
  "LocalNativeSTT must use the native warm engine, avoid CLI/server process spawning, and recover from DirectML runtime failures."
);

assert(
  sttFactory.includes("local-native") &&
    sttFactory.includes("LocalNativeSTT") &&
    sttFactory.includes("Full Privacy Mode is enabled, but Local Native STT"),
  "STTFactory must route local-native and enforce Full Privacy failures clearly."
);

assert(
  sttHandlers.includes('"list-local-stt-models"') &&
    sttHandlers.includes('"download-local-stt-model"') &&
    sttHandlers.includes('"cancel-local-stt-model-download"') &&
    sttHandlers.includes('"benchmark-local-stt-models"') &&
    sttHandlers.includes("provider !== 'local-native'"),
  "STT IPC handlers must expose the stable local-native API and allow local-native in privacy mode."
);

assert(
  preload.includes("listLocalSttModels") &&
    preload.includes("downloadLocalSttModel") &&
    preload.includes("benchmarkLocalSttModels") &&
    preload.includes("onLocalSttModelStatus"),
  "Preload must expose local native STT methods to the renderer."
);

assert(
  settings.includes("LocalNativeSttPanel") &&
    settings.includes("id: 'local-native'") &&
    settings.includes("sttProvider !== 'local-native'"),
  "Settings UI must include Local Native and avoid treating it as a cloud API-key provider."
);

assert(
  nativeLib.includes("pub mod local_transcription") &&
    nativeTranscription.includes("pub struct LocalTranscriptionEngine") &&
    nativeTranscription.includes("catch_unwind") &&
    nativeTranscription.includes("set_stt_accelerator") &&
    nativeTranscription.includes("cached_gpu_devices") &&
    nativeIndex.includes("LocalTranscriptionEngine"),
  "Native module must export panic-safe LocalTranscriptionEngine with accelerator settings."
);

assert(
  packageJson.scripts["test:local-native-stt"],
  "package.json must include a targeted local-native STT regression test script."
);

assert(
  packageJson.scripts["test:unit"] &&
    packageJson.scripts.test.includes("test:unit") &&
    packageJson.devDependencies.vitest &&
    packageJson.dependencies.zustand,
  "package.json must include Vitest unit tests and Zustand for local STT renderer state."
);

console.log("local_native_stt_regression.test.js: all assertions passed");
