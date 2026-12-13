# Local Native STT

Ghost Writer uses `local-native` as its active local speech provider. It ports the OTT-style local STT architecture into the existing Electron app through the `ghost-writer-audio` N-API module.

## Runtime Shape

- Electron remains the app shell.
- `electron/native` exposes `LocalTranscriptionEngine`.
- The engine loads one warm model at a time and transcribes 16 kHz mono PCM buffers in process.
- The old external `whisper.cpp` and `parakeet.cpp` provider managers were removed after import and regression checks confirmed the unified native provider had replaced them.
- Cloud providers remain unchanged.

## Native API

The native module exports:

- `loadModel({ modelId, modelPath, engineType })`
- `unloadModel()`
- `transcribePcm16(buffer, { language, translate })`
- `getLoadedModel()`
- `getAvailableAccelerators()`
- `setSttAccelerator({ whisper, ort, gpuDevice })`

The native implementation recovers from poisoned mutexes, serializes loads, catches engine panics during inference, and unloads a model if a panic leaves the engine in an unknown state.

## Model Storage

Canonical local-native models live at:

```text
{userData}/local-stt/models
```

Older `{userData}/whisper` and `{userData}/parakeet` folders are not read by the active provider. Users should download/select models through the Local Native panel so they land under the canonical storage path.

## Downloads

`LocalSttModelManager` owns the model catalog and download lifecycle:

- `.partial` files for resumable downloads
- SHA-256 verification before install
- `.extracting` directories for directory models
- atomic install into the canonical model path
- cancellation with `AbortController`
- interrupted extraction cleanup on startup
- optional custom mirror support with `mirrorBaseUrl`

Failed downloads do not trigger repeated automatic download loops. Users must explicitly retry.

## Catalog

The first native catalog mirrors OTT metadata:

- Whisper Small, Medium, Turbo, Large, Breeze ASR
- Parakeet V2 and V3
- Moonshine Base and Moonshine V2 streaming variants
- SenseVoice
- GigaAM
- Canary 180M Flash and Canary 1B v2
- Cohere

Each entry includes engine type, size, language support, translation support, speed score, accuracy score, download URL, checksum, and directory/file model shape.

## Provider Behavior

`local-native` is the only active local STT provider.

- If `local-native` is selected and ready, `STTFactory` creates `LocalNativeSTT`.
- If `local-native` is selected but not ready, non-privacy mode falls back to Google.
- In Full Privacy Mode, not-ready local-native fails closed with a setup error.
- Full Privacy Mode accepts `local-native`.

## UI

Settings now includes a Local Native panel for:

- model download/cancel/delete
- model selection after download
- current storage directory
- speed/accuracy/language metadata
- accelerator selection
- benchmark action for downloaded models

The old Local Whisper and Local Parakeet setup panels have been removed from active settings. Parakeet and Whisper still exist as model families inside the native catalog.

Renderer state for this panel is centralized in the local STT store. The panel should stay mostly presentational; model recommendations, accelerator labels, backend text, estimated speed display, and benchmark formatting belong in the pure local STT UI helper so they remain unit-testable.

## Selection Semantics

The UI separates recommendation from selection:

- **Recommended** means the catalog thinks the model is a good default, but it may not exist locally yet.
- Hovering or clicking a model card only previews/focuses that card. It does not select or download the model.
- **Download** means the model is not usable yet.
- **In use** means the model is downloaded and is the active local-native model.

`setLocalSttModel(modelId)` rejects non-downloaded models. This prevents a model from showing as selected before it can actually transcribe.

## Accelerators And GPU Use

An accelerator is the native compute backend used by a model family:

- Whisper models use the Whisper accelerator setting: `Auto`, `CPU`, or `GPU`.
- ONNX Runtime models such as Parakeet, Moonshine, SenseVoice, GigaAM, Canary, and Cohere use the ORT accelerator setting: `Auto`, `CPU`, `CUDA`, `DirectML`, or `ROCm`.
- On Windows, **DirectML is a GPU backend**. It is the expected GPU path for many non-NVIDIA or broadly compatible Windows systems.
- `CUDA` appears only when the native build/runtime reports CUDA support.
- `ROCm` appears only when the native build/runtime reports ROCm support.
- Whisper GPU device names appear only when the native backend can safely enumerate devices.

`Auto` lets the native backend choose the best available option. It does not mean the UI can always prove which backend was chosen before inference starts. If the ONNX backend is explicitly set to `CPU`, ONNX models such as Parakeet V3 will run on CPU even when the Whisper backend is set to `Auto`. If only CPU appears, the current build/runtime did not expose a GPU backend for that engine family.

Platform notes:

- Windows: ONNX models can use `GPU (DirectML)` when DirectML is reported. NVIDIA users may see CUDA only in builds/runtimes that expose the CUDA provider.
- Some ONNX models are not reliable on every DirectML operator path. Moonshine streaming is forced to CPU in this runtime because DirectML can fail on its Slice operator; runtime DirectML failures are retried once on CPU and the ONNX accelerator is updated to CPU.
- macOS: Whisper can use the Whisper GPU path when the native whisper backend supports it. ONNX models currently depend on ORT providers exposed by `transcribe-rs`; with the current provider set, macOS ONNX models should be treated as CPU/Auto unless a GPU provider is reported.
- Linux: ONNX GPU depends on CUDA or ROCm being reported by the native runtime. Otherwise use CPU/Auto.

## Benchmarking

`benchmarkLocalSttModels(modelIds?)` loads the selected downloaded model through the native engine and records the measured local inference time. The benchmark uses a short speech fixture when one is available and falls back to a silent PCM buffer only if the fixture is missing or incompatible. Latency claims should come from these measured results, not hardcoded assumptions.

Catalog speed and accuracy scores are model-level estimates copied from the OTT-style catalog. Device-specific speed is shown only after a benchmark runs on the user's machine. Accuracy is not hardware-specific; true accuracy must come from labeled speech evaluation fixtures, not from the hardware benchmark.

Approximate expectations before running a local benchmark:

- First use after selecting a model includes model load time and can take several seconds, especially for larger models.
- Warm local-native inference avoids CLI/server process spawning.
- Small Moonshine models are expected to be the lowest-latency local option.
- Parakeet V3 should usually be a balanced low-latency/quality choice. On CPU it may be noticeably slower than DirectML/CUDA/ROCm on supported hardware.
- Exact latency depends on chunk length, CPU, memory bandwidth, GPU provider, model size, and whether the model is already warm.

## Current Limitations

- Native inference is synchronous from Electron main today. The API is structured so it can move to a worker thread if UI responsiveness requires it.
- Product-grade accuracy evaluation still needs labeled speech fixtures.
- Device-specific latency claims should come from the benchmark harness, not hardcoded estimates.
- Accuracy claims remain catalog estimates until a labeled evaluation harness is added.
