// Ported logic - Fixed for wasapi 0.13 + ringbuf + universal format & device hot-swap support
use anyhow::Result;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use wasapi::{get_default_device, DeviceCollection, Direction, SampleType, ShareMode, WaveFormat};
use ringbuf::{HeapRb, HeapProd, HeapCons};
use ringbuf::traits::{Split, Producer};
use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};

struct WakerState {
    shutdown: bool,
}

struct LoopbackEndpoint {
    h_event: wasapi::Handle,
    capture_client: wasapi::AudioCaptureClient,
    sample_rate: u32,
    channels: usize,
    block_align: usize,
    bits_per_sample: u16,
    sample_type: SampleType,
    device_id: String,
    device_name: String,
}

pub struct SpeakerInput {
    device_id: Option<String>,
}

pub struct SpeakerStream {
    waker_state: Arc<Mutex<WakerState>>,
    capture_thread: Option<thread::JoinHandle<()>>,
    actual_sample_rate: Arc<AtomicU32>,
    consumer: Option<HeapCons<f32>>,
}

impl SpeakerStream {
    pub fn sample_rate(&self) -> u32 {
        self.actual_sample_rate.load(Ordering::Relaxed)
    }

    pub fn sample_rate_atomic(&self) -> Arc<AtomicU32> {
        Arc::clone(&self.actual_sample_rate)
    }

    pub fn take_consumer(&mut self) -> Option<HeapCons<f32>> {
        self.consumer.take()
    }
}

// Helper to find device by ID
fn find_device_by_id(direction: &Direction, device_id: &str) -> Option<wasapi::Device> {
    let collection = DeviceCollection::new(direction).ok()?;
    let count = collection.get_nbr_devices().ok()?;

    for i in 0..count {
        if let Ok(device) = collection.get_device_at_index(i) {
            if let Ok(id) = device.get_id() {
                if id == device_id {
                    return Some(device);
                }
            }
        }
    }
    None
}

pub fn list_output_devices() -> Result<Vec<(String, String)>> {
    // Ensure COM is initialized on calling thread
    unsafe { let _ = CoInitializeEx(None, COINIT_MULTITHREADED); }
    let collection = DeviceCollection::new(&Direction::Render).map_err(|e| anyhow::anyhow!("{}", e))?;
    let count = collection.get_nbr_devices().map_err(|e| anyhow::anyhow!("{}", e))?;
    let mut list = Vec::new();

    for i in 0..count {
        if let Ok(device) = collection.get_device_at_index(i) {
            let id = device.get_id().unwrap_or_default();
            let name = device.get_friendlyname().unwrap_or_default();
            if !id.is_empty() {
                list.push((id, name));
            }
        }
    }
    Ok(list)
}

impl SpeakerInput {
    pub fn new(device_id: Option<String>) -> Result<Self> {
        let device_id = device_id.filter(|id| !id.is_empty() && id != "default");
        Ok(Self { device_id })
    }

    pub fn stream(self) -> SpeakerStream {
        // Create ring buffer
        let rb = HeapRb::<f32>::new(131072); // 128KB buffer equivalent (approx 8s of mono 16khz float)
        let (producer, consumer) = rb.split();

        let waker_state = Arc::new(Mutex::new(WakerState {
            shutdown: false,
        }));
        
        let (init_tx, init_rx) = std::sync::mpsc::channel();
        let actual_sample_rate = Arc::new(AtomicU32::new(48000));
        let rate_clone = Arc::clone(&actual_sample_rate);

        let waker_clone = waker_state.clone();
        let device_id = self.device_id;

        let capture_thread = thread::spawn(move || {
            if let Err(e) = Self::capture_audio_loop(producer, waker_clone, init_tx, rate_clone, device_id) {
                eprintln!("[SpeakerStream] Audio capture loop failed: {}", e);
            }
        });

        let initial_rate = match init_rx.recv_timeout(Duration::from_secs(5)) {
            Ok(Ok(rate)) => rate,
            Ok(Err(e)) => {
                eprintln!("[SpeakerStream] Audio initialization failed: {}", e);
                48000
            }
            Err(_) => {
                eprintln!("[SpeakerStream] Audio initialization timeout");
                48000
            }
        };
        actual_sample_rate.store(initial_rate, Ordering::Relaxed);

        SpeakerStream {
            waker_state,
            capture_thread: Some(capture_thread),
            actual_sample_rate,
            consumer: Some(consumer),
        }
    }

    fn capture_audio_loop(
        mut producer: HeapProd<f32>,
        waker_state: Arc<Mutex<WakerState>>,
        init_tx: std::sync::mpsc::Sender<Result<u32>>,
        sample_rate_atomic: Arc<AtomicU32>,
        device_id: Option<String>,
    ) -> Result<()> {
        // COM must be initialized on this thread for WASAPI
        unsafe { CoInitializeEx(None, COINIT_MULTITHREADED).ok().unwrap_or_default(); }

        fn try_init_loopback_on_device(device: &wasapi::Device) -> Result<LoopbackEndpoint> {
            let dev_id = device.get_id().unwrap_or_default();
            let device_name = device.get_friendlyname().unwrap_or_else(|_| "Unknown".to_string());
            println!("[SpeakerStream] Trying device: {}", device_name);

            let mut audio_client = device.get_iaudioclient().map_err(|e| anyhow::anyhow!("{}", e))?;
            let device_format = audio_client.get_mixformat().map_err(|e| anyhow::anyhow!("{}", e))?;
            let actual_rate = device_format.get_samplespersec();
            let (def_time, _min_time) = audio_client.get_periods().map_err(|e| anyhow::anyhow!("{}", e))?;

            let mut active_format = device_format;
            if let Err(err) = audio_client.initialize_client(
                &active_format,
                def_time,
                &Direction::Capture,
                &ShareMode::Shared,
                true,
            ) {
                println!("[SpeakerStream]   ✗ Strategy A failed: {}", err);
                let channels = active_format.get_nchannels() as usize;
                audio_client = device.get_iaudioclient().map_err(|e| anyhow::anyhow!("{}", e))?;
                let custom_format = WaveFormat::new(32, 32, &SampleType::Float, actual_rate as usize, channels, None);
                audio_client.initialize_client(
                    &custom_format,
                    def_time,
                    &Direction::Capture,
                    &ShareMode::Shared,
                    true,
                ).map_err(|e| {
                    println!("[SpeakerStream]   ✗ Strategy B also failed: {}", e);
                    anyhow::anyhow!("Device '{}' cannot do loopback: {}", device_name, e)
                })?;
                active_format = custom_format;
                println!("[SpeakerStream]   ✓ Strategy B succeeded (32-bit float)");
            } else {
                println!(
                    "[SpeakerStream]   ✓ Strategy A succeeded ({}Hz, {}ch, {}bit, {:?})",
                    actual_rate,
                    active_format.get_nchannels(),
                    active_format.get_bitspersample(),
                    active_format.get_subformat().unwrap_or(SampleType::Float)
                );
            }

            let h_event = audio_client.set_get_eventhandle().map_err(|e| anyhow::anyhow!("{}", e))?;
            let capture_client = audio_client.get_audiocaptureclient().map_err(|e| anyhow::anyhow!("{}", e))?;
            audio_client.start_stream().map_err(|e| anyhow::anyhow!("{}", e))?;

            let channels = (active_format.get_nchannels() as usize).max(1);
            let block_align = (active_format.get_blockalign() as usize).max(channels * 2);
            let bits_per_sample = active_format.get_bitspersample();
            let sample_type = active_format.get_subformat().unwrap_or(SampleType::Float);
            let sample_rate = active_format.get_samplespersec();

            println!(
                "[SpeakerStream] ✓ Loopback capture started on '{}' ({}Hz, {}ch, align={})",
                device_name, sample_rate, channels, block_align
            );
            Ok(LoopbackEndpoint {
                h_event,
                capture_client,
                sample_rate,
                channels,
                block_align,
                bits_per_sample,
                sample_type,
                device_id: dev_id,
                device_name,
            })
        }

        fn init_loopback(requested_device_id: &Option<String>) -> Result<LoopbackEndpoint> {
            let default_device = match requested_device_id {
                Some(ref id) => match find_device_by_id(&Direction::Render, id) {
                    Some(d) => d,
                    None => get_default_device(&Direction::Render).map_err(|e| anyhow::anyhow!("{}", e))?,
                },
                None => get_default_device(&Direction::Render).map_err(|e| anyhow::anyhow!("{}", e))?,
            };

            let default_id = default_device.get_id().unwrap_or_default();
            if let Ok(endpoint) = try_init_loopback_on_device(&default_device) {
                return Ok(endpoint);
            }

            let collection = DeviceCollection::new(&Direction::Render).map_err(|e| anyhow::anyhow!("{}", e))?;
            let count = collection.get_nbr_devices().map_err(|e| anyhow::anyhow!("{}", e))?;
            let mut last_err = anyhow::anyhow!("No devices available");

            for i in 0..count {
                if let Ok(dev) = collection.get_device_at_index(i) {
                    let dev_id = dev.get_id().unwrap_or_default();
                    if dev_id == default_id {
                        continue;
                    }
                    match try_init_loopback_on_device(&dev) {
                        Ok(endpoint) => return Ok(endpoint),
                        Err(e) => {
                            last_err = e;
                        }
                    }
                }
            }

            Err(anyhow::anyhow!(
                "All {} render devices failed loopback init. Last error: {}",
                count,
                last_err
            ))
        }

        match init_loopback(&device_id) {
            Ok(mut endpoint) => {
                sample_rate_atomic.store(endpoint.sample_rate, Ordering::Relaxed);
                let _ = init_tx.send(Ok(endpoint.sample_rate));

                let mut total_samples: u64 = 0;
                let mut consecutive_errors: u32 = 0;
                let mut last_default_check = Instant::now();
                let mut temp_queue = std::collections::VecDeque::new();
                let mut frame_scratch: Vec<u8> = Vec::with_capacity(endpoint.block_align);

                loop {
                    {
                        let state = waker_state.lock().unwrap();
                        if state.shutdown {
                            break;
                        }
                    }

                    // Check if Windows changed the default render device (Bluetooth/AirPods/headset plug)
                    let mut should_rebind = consecutive_errors >= 5;
                    if !should_rebind && device_id.is_none() && last_default_check.elapsed() >= Duration::from_millis(1500) {
                        last_default_check = Instant::now();
                        if let Ok(default_dev) = get_default_device(&Direction::Render) {
                            if let Ok(current_default_id) = default_dev.get_id() {
                                if !current_default_id.is_empty() && current_default_id != endpoint.device_id {
                                    println!("[SpeakerStream] Default output device changed; rebinding loopback...");
                                    should_rebind = true;
                                }
                            }
                        }
                    }

                    if should_rebind {
                        match init_loopback(&device_id) {
                            Ok(next_endpoint) => {
                                endpoint = next_endpoint;
                                sample_rate_atomic.store(endpoint.sample_rate, Ordering::Relaxed);
                                consecutive_errors = 0;
                                temp_queue.clear();
                                println!(
                                    "[SpeakerStream] Rebound loopback to '{}' ({}Hz, {}ch)",
                                    endpoint.device_name, endpoint.sample_rate, endpoint.channels
                                );
                            }
                            Err(e) => {
                                eprintln!("[SpeakerStream] Rebind failed (will retry): {}", e);
                                thread::sleep(Duration::from_millis(250));
                                continue;
                            }
                        }
                    }

                    if endpoint.h_event.wait_for_event(100).is_err() {
                        continue;
                    }

                    temp_queue.clear();
                    loop {
                        let packet_size = match endpoint.capture_client.get_next_nbr_frames() {
                            Ok(s) => {
                                consecutive_errors = 0;
                                s
                            }
                            Err(e) => {
                                consecutive_errors = consecutive_errors.saturating_add(1);
                                if consecutive_errors <= 2 {
                                    eprintln!("[SpeakerStream] Failed to get packet size: {}", e);
                                }
                                break;
                            }
                        };

                        match packet_size {
                            Some(0) | None => break,
                            Some(_) => {}
                        };

                        if let Err(e) = endpoint.capture_client.read_from_device_to_deque(endpoint.block_align, &mut temp_queue) {
                            consecutive_errors = consecutive_errors.saturating_add(1);
                            if consecutive_errors <= 2 {
                                eprintln!("[SpeakerStream] Failed to read audio data: {}", e);
                            }
                            break;
                        }
                        consecutive_errors = 0;
                    }

                    if temp_queue.is_empty() {
                        continue;
                    }

                    frame_scratch.resize(endpoint.block_align, 0);
                    while temp_queue.len() >= endpoint.block_align {
                        for byte in frame_scratch.iter_mut() {
                            *byte = temp_queue.pop_front().unwrap_or(0);
                        }
                        let sample = decode_frame_mono(
                            &frame_scratch,
                            endpoint.channels,
                            endpoint.bits_per_sample,
                            &endpoint.sample_type,
                        );
                        let _ = producer.try_push(sample);
                        total_samples += 1;
                    }

                    if total_samples > 0 && total_samples % (endpoint.sample_rate as u64 * 5) < 480 {
                        println!("[SpeakerStream] Captured {} total samples", total_samples);
                    }
                }
            }
            Err(e) => {
                let _ = init_tx.send(Err(e));
            }
        }
        Ok(())
    }
}

fn decode_frame_mono(frame: &[u8], channels: usize, bits_per_sample: u16, sample_type: &SampleType) -> f32 {
    if channels == 0 {
        return 0.0;
    }
    let bytes_per_sample = (bits_per_sample as usize / 8).max(1);
    if frame.len() < channels * bytes_per_sample {
        return 0.0;
    }

    let mut sum = 0.0f32;
    for ch in 0..channels {
        let start = ch * bytes_per_sample;
        let sample = match (sample_type, bits_per_sample) {
            (SampleType::Float, 32) => {
                let v = f32::from_le_bytes([frame[start], frame[start + 1], frame[start + 2], frame[start + 3]]);
                if v.is_finite() { v } else { 0.0 }
            }
            (SampleType::Int, 16) => {
                let v = i16::from_le_bytes([frame[start], frame[start + 1]]);
                v as f32 / 32768.0
            }
            (SampleType::Int, 24) => {
                let raw = (frame[start] as i32)
                    | ((frame[start + 1] as i32) << 8)
                    | ((frame[start + 2] as i32) << 16);
                let signed = if (raw & 0x800000) != 0 { raw | !0xFFFFFF } else { raw };
                signed as f32 / 8388608.0
            }
            (SampleType::Int, 32) => {
                let v = i32::from_le_bytes([frame[start], frame[start + 1], frame[start + 2], frame[start + 3]]);
                v as f32 / 2147483648.0
            }
            _ => {
                if bytes_per_sample >= 4 {
                    let v = f32::from_le_bytes([frame[start], frame[start + 1], frame[start + 2], frame[start + 3]]);
                    if v.is_finite() { v } else { 0.0 }
                } else {
                    0.0
                }
            }
        };
        sum += sample;
    }

    sum / channels as f32
}

impl Drop for SpeakerStream {
    fn drop(&mut self) {
        if let Ok(mut state) = self.waker_state.lock() {
            state.shutdown = true;
        }
        if let Some(handle) = self.capture_thread.take() {
             let _ = handle.join();
        }
    }
}
