use napi::bindgen_prelude::{AsyncTask, Buffer, Env};
use napi::Task;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::Path;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, OnceLock};
use std::time::Instant;
use transcribe_rs::{
    onnx::{
        canary::CanaryModel,
        cohere::CohereModel,
        gigaam::GigaAMModel,
        moonshine::{MoonshineModel, MoonshineVariant, StreamingModel},
        parakeet::{ParakeetModel, ParakeetParams, TimestampGranularity},
        sense_voice::{SenseVoiceModel, SenseVoiceParams},
        Quantization,
    },
    whisper_cpp::{WhisperEngine, WhisperInferenceParams},
    SpeechModel, TranscribeOptions,
};

#[derive(Clone, Debug)]
enum EngineType {
    Whisper,
    Parakeet,
    Moonshine,
    MoonshineStreaming,
    SenseVoice,
    GigaAM,
    Canary,
    Cohere,
}

impl EngineType {
    fn parse(value: &str) -> napi::Result<Self> {
        match value {
            "whisper" => Ok(Self::Whisper),
            "parakeet" => Ok(Self::Parakeet),
            "moonshine" => Ok(Self::Moonshine),
            "moonshine-streaming" => Ok(Self::MoonshineStreaming),
            "sense-voice" => Ok(Self::SenseVoice),
            "gigaam" => Ok(Self::GigaAM),
            "canary" => Ok(Self::Canary),
            "cohere" => Ok(Self::Cohere),
            other => Err(napi::Error::from_reason(format!(
                "Unsupported local STT engine type: {}",
                other
            ))),
        }
    }
}

enum LoadedEngine {
    Whisper(WhisperEngine),
    Parakeet(ParakeetModel),
    Moonshine(MoonshineModel),
    MoonshineStreaming(StreamingModel),
    SenseVoice(SenseVoiceModel),
    GigaAM(GigaAMModel),
    Canary(CanaryModel),
    Cohere(CohereModel),
}

#[derive(Clone)]
#[napi(object)]
pub struct LocalSttLoadOptions {
    pub model_id: String,
    pub model_path: String,
    pub engine_type: String,
}

#[napi(object)]
pub struct LocalSttTranscribeOptions {
    pub language: Option<String>,
    pub translate: Option<bool>,
}

#[napi(object)]
pub struct LocalSttTranscriptionResult {
    pub text: String,
    pub elapsed_ms: u32,
}

#[derive(Clone)]
#[napi(object)]
pub struct LocalSttGpuDevice {
    pub id: i32,
    pub name: String,
    pub total_vram_mb: u32,
}

#[napi(object)]
pub struct LocalSttAccelerators {
    pub whisper: Vec<String>,
    pub ort: Vec<String>,
    pub gpu_devices: Vec<LocalSttGpuDevice>,
}

#[napi(object)]
pub struct LocalSttAcceleratorSettings {
    pub whisper: Option<String>,
    pub ort: Option<String>,
    pub gpu_device: Option<i32>,
}

struct EngineState {
    engine: Option<LoadedEngine>,
    model_id: Option<String>,
    engine_type: Option<EngineType>,
}

pub struct LoadModelTask {
    state: Arc<Mutex<EngineState>>,
    load_guard: Arc<Mutex<bool>>,
    load_condvar: Arc<Condvar>,
    options: LocalSttLoadOptions,
}

impl Task for LoadModelTask {
    type Output = ();
    type JsValue = ();

    fn compute(&mut self) -> napi::Result<Self::Output> {
        load_model_with_guards(&self.state, &self.load_guard, &self.load_condvar, &self.options)
    }

    fn resolve(&mut self, _env: Env, _output: Self::Output) -> napi::Result<Self::JsValue> {
        Ok(())
    }
}

fn load_model_with_guards(
    state: &Arc<Mutex<EngineState>>,
    load_guard: &Arc<Mutex<bool>>,
    load_condvar: &Arc<Condvar>,
    options: &LocalSttLoadOptions,
) -> napi::Result<()> {
    {
        let mut loading = load_guard.lock().unwrap_or_else(|e| e.into_inner());
        while *loading {
            loading = load_condvar.wait(loading).unwrap_or_else(|e| e.into_inner());
        }
        *loading = true;
    }

    let result = (|| {
        let engine_type = EngineType::parse(&options.engine_type)?;
        let model_path = Path::new(&options.model_path);
        if !model_path.exists() {
            return Err(napi::Error::from_reason(format!(
                "Local STT model path does not exist: {}",
                options.model_path
            )));
        }

        let loaded = load_engine(&engine_type, model_path)?;
        let mut guard = state.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        guard.engine = Some(loaded);
        guard.model_id = Some(options.model_id.clone());
        guard.engine_type = Some(engine_type);
        Ok(())
    })();

    {
        let mut loading = load_guard.lock().unwrap_or_else(|e| e.into_inner());
        *loading = false;
        load_condvar.notify_all();
    }

    result
}

/// Native warm local transcription bridge.
///
/// The engine is deliberately single-model. Loading a new model unloads the
/// previous one, which keeps memory use predictable for Electron users.
#[napi]
pub struct LocalTranscriptionEngine {
    state: Arc<Mutex<EngineState>>,
    load_guard: Arc<Mutex<bool>>,
    load_condvar: Arc<Condvar>,
}

impl Default for LocalTranscriptionEngine {
    fn default() -> Self {
        Self::new()
    }
}

#[napi]
impl LocalTranscriptionEngine {
    #[napi(constructor)]
    pub fn new() -> Self {
        Self {
            state: Arc::new(Mutex::new(EngineState {
                engine: None,
                model_id: None,
                engine_type: None,
            })),
            load_guard: Arc::new(Mutex::new(false)),
            load_condvar: Arc::new(Condvar::new()),
        }
    }

    #[napi]
    pub fn load_model(&self, options: LocalSttLoadOptions) -> napi::Result<()> {
        load_model_with_guards(&self.state, &self.load_guard, &self.load_condvar, &options)
    }

    #[napi]
    pub fn load_model_async(&self, options: LocalSttLoadOptions) -> AsyncTask<LoadModelTask> {
        AsyncTask::new(LoadModelTask {
            state: Arc::clone(&self.state),
            load_guard: Arc::clone(&self.load_guard),
            load_condvar: Arc::clone(&self.load_condvar),
            options,
        })
    }

    #[napi]
    pub fn unload_model(&self) {
        let mut state = self.lock_state();
        state.engine = None;
        state.model_id = None;
        state.engine_type = None;
    }

    #[napi]
    pub fn get_loaded_model(&self) -> Option<String> {
        self.lock_state().model_id.clone()
    }

    #[napi]
    pub fn transcribe_pcm16(
        &self,
        pcm16: Buffer,
        options: Option<LocalSttTranscribeOptions>,
    ) -> napi::Result<LocalSttTranscriptionResult> {
        let audio = pcm16_to_f32(&pcm16)?;
        if audio.is_empty() {
            return Ok(LocalSttTranscriptionResult {
                text: String::new(),
                elapsed_ms: 0,
            });
        }

        let language = options
            .as_ref()
            .and_then(|o| o.language.clone())
            .filter(|lang| !lang.is_empty() && lang != "auto");
        let translate = options.as_ref().and_then(|o| o.translate).unwrap_or(false);
        let started = Instant::now();

        let mut engine = {
            let mut state = self.lock_state();
            state.engine.take().ok_or_else(|| {
                napi::Error::from_reason("No local STT model is loaded for transcription")
            })?
        };

        let transcription = catch_unwind(AssertUnwindSafe(|| {
            transcribe_with_engine(&mut engine, &audio, language, translate)
        }));

        match transcription {
            Ok(Ok(text)) => {
                let mut state = self.lock_state();
                state.engine = Some(engine);
                Ok(LocalSttTranscriptionResult {
                    text,
                    elapsed_ms: started.elapsed().as_millis() as u32,
                })
            }
            Ok(Err(error)) => {
                let mut state = self.lock_state();
                state.engine = Some(engine);
                Err(napi::Error::from_reason(error))
            }
            Err(payload) => {
                let panic_msg = panic_message(payload);
                let mut state = self.lock_state();
                state.model_id = None;
                state.engine_type = None;
                Err(napi::Error::from_reason(format!(
                    "Local STT engine panicked and was unloaded: {}",
                    panic_msg
                )))
            }
        }
    }

    #[napi]
    pub fn get_available_accelerators(&self) -> LocalSttAccelerators {
        get_available_accelerators()
    }

    #[napi]
    pub fn set_stt_accelerator(&self, settings: LocalSttAcceleratorSettings) -> napi::Result<()> {
        apply_accelerator_settings(settings)
    }

    fn lock_state(&self) -> MutexGuard<'_, EngineState> {
        self.state.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

fn load_engine(engine_type: &EngineType, model_path: &Path) -> napi::Result<LoadedEngine> {
    match engine_type {
        EngineType::Whisper => WhisperEngine::load(model_path)
            .map(LoadedEngine::Whisper)
            .map_err(|e| napi::Error::from_reason(format!("Failed to load Whisper model: {}", e))),
        EngineType::Parakeet => ParakeetModel::load(model_path, &Quantization::Int8)
            .map(LoadedEngine::Parakeet)
            .map_err(|e| napi::Error::from_reason(format!("Failed to load Parakeet model: {}", e))),
        EngineType::Moonshine => {
            MoonshineModel::load(model_path, MoonshineVariant::Base, &Quantization::default())
                .map(LoadedEngine::Moonshine)
                .map_err(|e| {
                    napi::Error::from_reason(format!("Failed to load Moonshine model: {}", e))
                })
        }
        EngineType::MoonshineStreaming => StreamingModel::load(
            model_path,
            0,
            &Quantization::default(),
        )
        .map(LoadedEngine::MoonshineStreaming)
        .map_err(|e| {
            napi::Error::from_reason(format!("Failed to load Moonshine streaming model: {}", e))
        }),
        EngineType::SenseVoice => SenseVoiceModel::load(model_path, &Quantization::Int8)
            .map(LoadedEngine::SenseVoice)
            .map_err(|e| {
                napi::Error::from_reason(format!("Failed to load SenseVoice model: {}", e))
            }),
        EngineType::GigaAM => GigaAMModel::load(model_path, &Quantization::Int8)
            .map(LoadedEngine::GigaAM)
            .map_err(|e| napi::Error::from_reason(format!("Failed to load GigaAM model: {}", e))),
        EngineType::Canary => CanaryModel::load(model_path, &Quantization::Int8)
            .map(LoadedEngine::Canary)
            .map_err(|e| napi::Error::from_reason(format!("Failed to load Canary model: {}", e))),
        EngineType::Cohere => CohereModel::load(model_path, &Quantization::Int8)
            .map(LoadedEngine::Cohere)
            .map_err(|e| napi::Error::from_reason(format!("Failed to load Cohere model: {}", e))),
    }
}

fn transcribe_with_engine(
    engine: &mut LoadedEngine,
    audio: &[f32],
    language: Option<String>,
    translate: bool,
) -> Result<String, String> {
    let result = match engine {
        LoadedEngine::Whisper(whisper) => {
            let params = WhisperInferenceParams {
                language,
                translate,
                ..Default::default()
            };
            whisper
                .transcribe_with(audio, &params)
                .map_err(|e| format!("Whisper transcription failed: {}", e))?
        }
        LoadedEngine::Parakeet(parakeet) => {
            let params = ParakeetParams {
                timestamp_granularity: Some(TimestampGranularity::Segment),
                ..Default::default()
            };
            parakeet
                .transcribe_with(audio, &params)
                .map_err(|e| format!("Parakeet transcription failed: {}", e))?
        }
        LoadedEngine::Moonshine(moonshine) => moonshine
            .transcribe(audio, &TranscribeOptions::default())
            .map_err(|e| format!("Moonshine transcription failed: {}", e))?,
        LoadedEngine::MoonshineStreaming(moonshine) => moonshine
            .transcribe(audio, &TranscribeOptions::default())
            .map_err(|e| format!("Moonshine streaming transcription failed: {}", e))?,
        LoadedEngine::SenseVoice(sense_voice) => {
            let normalized_language = match language.as_deref() {
                Some("zh-Hans") | Some("zh-Hant") => Some("zh".to_string()),
                Some("zh") | Some("en") | Some("ja") | Some("ko") | Some("yue") => language,
                _ => None,
            };
            let params = SenseVoiceParams {
                language: normalized_language,
                use_itn: Some(true),
            };
            sense_voice
                .transcribe_with(audio, &params)
                .map_err(|e| format!("SenseVoice transcription failed: {}", e))?
        }
        LoadedEngine::GigaAM(gigaam) => gigaam
            .transcribe(audio, &TranscribeOptions::default())
            .map_err(|e| format!("GigaAM transcription failed: {}", e))?,
        LoadedEngine::Canary(canary) => {
            let options = TranscribeOptions {
                language,
                translate,
                ..Default::default()
            };
            canary
                .transcribe(audio, &options)
                .map_err(|e| format!("Canary transcription failed: {}", e))?
        }
        LoadedEngine::Cohere(cohere) => {
            let lang = match language.as_deref() {
                Some("zh-Hans") | Some("zh-Hant") => Some("zh".to_string()),
                _ => language,
            };
            let options = TranscribeOptions {
                language: lang,
                ..Default::default()
            };
            cohere
                .transcribe(audio, &options)
                .map_err(|e| format!("Cohere transcription failed: {}", e))?
        }
    };

    Ok(result.text)
}

fn pcm16_to_f32(pcm16: &[u8]) -> napi::Result<Vec<f32>> {
    if !pcm16.len().is_multiple_of(2) {
        return Err(napi::Error::from_reason(
            "PCM16 buffer length must be an even number of bytes",
        ));
    }

    let mut audio = Vec::with_capacity(pcm16.len() / 2);
    for sample in pcm16.chunks_exact(2) {
        let value = i16::from_le_bytes([sample[0], sample[1]]);
        audio.push(value as f32 / i16::MAX as f32);
    }
    Ok(audio)
}

fn panic_message(payload: Box<dyn std::any::Any + Send>) -> String {
    if let Some(message) = payload.downcast_ref::<&str>() {
        (*message).to_string()
    } else if let Some(message) = payload.downcast_ref::<String>() {
        message.clone()
    } else {
        "unknown panic".to_string()
    }
}

fn get_available_accelerators() -> LocalSttAccelerators {
    use transcribe_rs::accel::OrtAccelerator;

    let ort = OrtAccelerator::available()
        .into_iter()
        .map(|accelerator| accelerator.to_string())
        .collect();

    let whisper = vec!["auto".to_string(), "cpu".to_string(), "gpu".to_string()];

    LocalSttAccelerators {
        whisper,
        ort,
        gpu_devices: cached_gpu_devices().to_vec(),
    }
}

static GPU_DEVICES: OnceLock<Vec<LocalSttGpuDevice>> = OnceLock::new();

fn cached_gpu_devices() -> &'static [LocalSttGpuDevice] {
    use transcribe_rs::whisper_cpp::gpu::list_gpu_devices;

    GPU_DEVICES.get_or_init(|| {
        #[cfg(target_arch = "x86_64")]
        if !std::arch::is_x86_feature_detected!("fma") {
            eprintln!("[LocalTranscriptionEngine] CPU lacks FMA3; skipping GPU enumeration");
            return Vec::new();
        }

        list_gpu_devices()
            .into_iter()
            .map(|device| LocalSttGpuDevice {
                id: device.id,
                name: device.name,
                total_vram_mb: (device.total_vram / (1024 * 1024)) as u32,
            })
            .collect()
    })
}

fn apply_accelerator_settings(settings: LocalSttAcceleratorSettings) -> napi::Result<()> {
    use transcribe_rs::accel;

    if let Some(whisper) = settings.whisper {
        let selected = match whisper.as_str() {
            "auto" => accel::WhisperAccelerator::Auto,
            "cpu" => accel::WhisperAccelerator::CpuOnly,
            "gpu" => accel::WhisperAccelerator::Gpu,
            other => {
                return Err(napi::Error::from_reason(format!(
                    "Unsupported Whisper accelerator: {}",
                    other
                )))
            }
        };
        accel::set_whisper_accelerator(selected);
    }

    if let Some(device) = settings.gpu_device {
        accel::set_whisper_gpu_device(device);
    }

    if let Some(ort) = settings.ort {
        let selected = match ort.as_str() {
            "auto" => accel::OrtAccelerator::Auto,
            "cpu" => accel::OrtAccelerator::CpuOnly,
            "cuda" => accel::OrtAccelerator::Cuda,
            "directml" => accel::OrtAccelerator::DirectMl,
            "rocm" => accel::OrtAccelerator::Rocm,
            other => {
                return Err(napi::Error::from_reason(format!(
                    "Unsupported ORT accelerator: {}",
                    other
                )))
            }
        };
        accel::set_ort_accelerator(selected);
    }

    Ok(())
}
