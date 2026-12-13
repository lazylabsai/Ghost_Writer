// STT (Speech-to-Text) & Audio IPC Handlers
// Handles STT provider management, Whisper setup, audio devices, and connection testing

import { ipcMain } from "electron";
import type { AppState } from "../main";
import { AudioDevices } from "../audio/AudioDevices";
import {
  clampLocalSttChunkIntervalMs,
  DEFAULT_LOCAL_STT_CHUNK_INTERVAL_MS,
  MAX_LOCAL_STT_CHUNK_INTERVAL_MS,
  MIN_LOCAL_STT_CHUNK_INTERVAL_MS,
  resolveLocalSttChunkIntervalMs,
} from "../utils/localSttTiming";
import { getErrorMessage } from "../../shared/errorUtils";
import { logger } from '../utils/logger';
const log = logger.createChild('sttHandlers');

let sttHandlersInitialized = false;

export function registerSTTHandlers(appState: AppState): void {
  if (sttHandlersInitialized) return;
  sttHandlersInitialized = true;

  // ==========================================
  // STT Provider Management
  // ==========================================

  ipcMain.handle("set-stt-provider", async (_, provider: 'groq' | 'openai' | 'deepgram' | 'elevenlabs' | 'azure' | 'ibmwatson' | 'local-native') => {
    const { CredentialsManager } = require('../services/CredentialsManager');
    const creds = CredentialsManager.getInstance();
    const previousProvider = creds.getSttProvider();
    try {
      if (creds.getAirGapMode() && provider !== 'local-native') {
        return { success: false, error: "Full Privacy Mode is enabled. Disable it before choosing a cloud STT provider." };
      }

      creds.setSttProvider(provider);
      await appState.reconfigureSttProvider();
      appState.prewarmMeetingPipeline();
      return { success: true };
    } catch (error: unknown) {
      log.error("Error setting STT provider:", error);
      try {
        creds.setSttProvider(previousProvider);
      } catch (rollbackErr) {
        log.error("Failed to roll back STT provider:", rollbackErr);
      }
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle("get-stt-provider", async () => {
    try {
      const { CredentialsManager } = require('../services/CredentialsManager');
      return CredentialsManager.getInstance().getSttProvider();
    } catch {
      return 'deepgram';
    }
  });

  // ==========================================
  // Native Local STT Model Management
  // ==========================================

  ipcMain.handle("list-local-stt-models", async () => {
    const { LocalSttModelManager } = require('../audio/LocalSttModelManager');
    return LocalSttModelManager.getInstance().listModels();
  });

  ipcMain.handle("get-local-stt-model-status", async () => {
    const { LocalSttModelManager } = require('../audio/LocalSttModelManager');
    return LocalSttModelManager.getInstance().getStatus();
  });

  ipcMain.handle("download-local-stt-model", async (_, modelId: string, source?: { url?: string; mirrorBaseUrl?: string }) => {
    try {
      const { LocalSttModelManager } = require('../audio/LocalSttModelManager');
      const manager = LocalSttModelManager.getInstance();
      const status = await manager.downloadModel(modelId, source);
      return { success: true, status };
    } catch (error: unknown) {
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle("cancel-local-stt-model-download", async (_, modelId: string) => {
    try {
      const { LocalSttModelManager } = require('../audio/LocalSttModelManager');
      const status = LocalSttModelManager.getInstance().cancelDownload(modelId);
      return { success: true, status };
    } catch (error: unknown) {
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle("delete-local-stt-model", async (_, modelId: string) => {
    try {
      const { LocalSttModelManager } = require('../audio/LocalSttModelManager');
      const status = LocalSttModelManager.getInstance().deleteModel(modelId);
      await appState.reconfigureSttProvider();
      return { success: true, status };
    } catch (error: unknown) {
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle("set-local-stt-model", async (_, modelId: string) => {
    try {
      const { LocalSttModelManager } = require('../audio/LocalSttModelManager');
      const manager = LocalSttModelManager.getInstance();
      const status = manager.setSelectedModel(modelId);
      await appState.reconfigureSttProvider();
      appState.prewarmMeetingPipeline();
      return { success: true, status };
    } catch (error: unknown) {
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle("get-available-stt-accelerators", async () => {
    const { LocalSttModelManager } = require('../audio/LocalSttModelManager');
    return LocalSttModelManager.getInstance().getAvailableAccelerators();
  });

  ipcMain.handle("set-stt-accelerator", async (_, settings: { whisper?: string; ort?: string; gpuDevice?: number }) => {
    try {
      const { LocalSttModelManager } = require('../audio/LocalSttModelManager');
      LocalSttModelManager.getInstance().setAccelerator(settings);
      await appState.reconfigureSttProvider();
      appState.prewarmMeetingPipeline();
      return { success: true };
    } catch (error: unknown) {
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle("benchmark-local-stt-models", async (_, modelIds?: string[]) => {
    try {
      const { LocalSttModelManager } = require('../audio/LocalSttModelManager');
      const results = await LocalSttModelManager.getInstance().benchmarkModels(modelIds);
      return { success: true, results };
    } catch (error: unknown) {
      return { success: false, error: getErrorMessage(error) };
    }
  });

  // ==========================================
  // STT API Key Setters
  // ==========================================

  ipcMain.handle("set-groq-stt-api-key", async (_, apiKey: string) => {
    try {
      const { CredentialsManager } = require('../services/CredentialsManager');
      CredentialsManager.getInstance().setGroqSttApiKey(apiKey);
      return { success: true };
    } catch (error: unknown) {
      log.error("Error saving Groq STT API key:", error);
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle("set-openai-stt-api-key", async (_, apiKey: string) => {
    try {
      const { CredentialsManager } = require('../services/CredentialsManager');
      CredentialsManager.getInstance().setOpenAiSttApiKey(apiKey);
      return { success: true };
    } catch (error: unknown) {
      log.error("Error saving OpenAI STT API key:", error);
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle("set-deepgram-api-key", async (_, apiKey: string) => {
    try {
      const { CredentialsManager } = require('../services/CredentialsManager');
      CredentialsManager.getInstance().setDeepgramApiKey(apiKey);
      return { success: true };
    } catch (error: unknown) {
      log.error("Error saving Deepgram API key:", error);
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle("set-groq-stt-model", async (_, model: string) => {
    try {
      const { CredentialsManager } = require('../services/CredentialsManager');
      CredentialsManager.getInstance().setGroqSttModel(model);
      await appState.reconfigureSttProvider();
      return { success: true };
    } catch (error: unknown) {
      log.error("Error setting Groq STT model:", error);
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle("set-elevenlabs-api-key", async (_, apiKey: string) => {
    try {
      const { CredentialsManager } = require('../services/CredentialsManager');
      CredentialsManager.getInstance().setElevenLabsApiKey(apiKey);
      return { success: true };
    } catch (error: unknown) {
      log.error("Error saving ElevenLabs API key:", error);
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle("set-azure-api-key", async (_, apiKey: string) => {
    try {
      const { CredentialsManager } = require('../services/CredentialsManager');
      CredentialsManager.getInstance().setAzureApiKey(apiKey);
      return { success: true };
    } catch (error: unknown) {
      log.error("Error saving Azure API key:", error);
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle("set-azure-region", async (_, region: string) => {
    try {
      const { CredentialsManager } = require('../services/CredentialsManager');
      CredentialsManager.getInstance().setAzureRegion(region);
      await appState.reconfigureSttProvider();
      return { success: true };
    } catch (error: unknown) {
      log.error("Error setting Azure region:", error);
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle("set-ibmwatson-api-key", async (_, apiKey: string) => {
    try {
      const { CredentialsManager } = require('../services/CredentialsManager');
      CredentialsManager.getInstance().setIbmWatsonApiKey(apiKey);
      return { success: true };
    } catch (error: unknown) {
      log.error("Error saving IBM Watson API key:", error);
      return { success: false, error: getErrorMessage(error) };
    }
  });

  // ==========================================
  // STT Connection Testing
  // ==========================================

  ipcMain.handle("test-stt-connection", async (_, provider: 'groq' | 'openai' | 'deepgram' | 'elevenlabs' | 'azure' | 'ibmwatson', apiKey: string, region?: string) => {
    try {
      if (provider === 'deepgram') {
        const WebSocket = require('ws');
        return await new Promise<{ success: boolean; error?: string }>((resolve) => {
          const url = 'wss://api.deepgram.com/v1/listen?model=nova-3&encoding=linear16&sample_rate=16000&channels=1';
          const ws = new WebSocket(url, {
            headers: { Authorization: `Token ${apiKey}` },
          });

          const timeout = setTimeout(() => {
            ws.close();
            resolve({ success: false, error: 'Connection timed out' });
          }, 15000);

          ws.on('open', () => {
            clearTimeout(timeout);
            try { ws.send(JSON.stringify({ type: 'CloseStream' })); } catch { }
            ws.close();
            resolve({ success: true });
          });

          ws.on('error', (err: unknown) => {
            clearTimeout(timeout);
            resolve({ success: false, error: getErrorMessage(err, 'Connection failed') });
          });
        });
      }

      const axios = require('axios');
      const FormData = require('form-data');

      // Generate a tiny silent WAV (0.5s of silence at 16kHz mono 16-bit)
      const numSamples = 8000;
      const pcmData = Buffer.alloc(numSamples * 2);
      const wavHeader = Buffer.alloc(44);
      wavHeader.write('RIFF', 0);
      wavHeader.writeUInt32LE(36 + pcmData.length, 4);
      wavHeader.write('WAVE', 8);
      wavHeader.write('fmt ', 12);
      wavHeader.writeUInt32LE(16, 16);
      wavHeader.writeUInt16LE(1, 20);
      wavHeader.writeUInt16LE(1, 22);
      wavHeader.writeUInt32LE(16000, 24);
      wavHeader.writeUInt32LE(32000, 28);
      wavHeader.writeUInt16LE(2, 32);
      wavHeader.writeUInt16LE(16, 34);
      wavHeader.write('data', 36);
      wavHeader.writeUInt32LE(pcmData.length, 40);
      const testWav = Buffer.concat([wavHeader, pcmData]);

      if (provider === 'elevenlabs') {
        const form = new FormData();
        form.append('file', testWav, { filename: 'test.wav', contentType: 'audio/wav' });
        form.append('model_id', 'scribe_v1');
        await axios.post('https://api.elevenlabs.io/v1/speech-to-text', form, {
          headers: { 'xi-api-key': apiKey, ...form.getHeaders() },
          timeout: 15000,
        });
      } else if (provider === 'azure') {
        const azureRegion = region || 'eastus';
        await axios.post(
          `https://${azureRegion}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=en-US`,
          testWav,
          {
            headers: { 'Ocp-Apim-Subscription-Key': apiKey, 'Content-Type': 'audio/wav' },
            timeout: 15000,
          }
        );
      } else if (provider === 'ibmwatson') {
        const ibmRegion = region || 'us-south';
        await axios.post(
          `https://api.${ibmRegion}.speech-to-text.watson.cloud.ibm.com/v1/recognize`,
          testWav,
          {
            headers: {
              Authorization: `Basic ${Buffer.from(`apikey:${apiKey}`).toString('base64')}`,
              'Content-Type': 'audio/wav',
            },
            timeout: 15000,
          }
        );
      } else {
        // Groq / OpenAI
        const endpoint = provider === 'groq'
          ? 'https://api.groq.com/openai/v1/audio/transcriptions'
          : 'https://api.openai.com/v1/audio/transcriptions';
        const model = provider === 'groq' ? 'whisper-large-v3-turbo' : 'whisper-1';

        const form = new FormData();
        form.append('file', testWav, { filename: 'test.wav', contentType: 'audio/wav' });
        form.append('model', model);

        await axios.post(endpoint, form, {
          headers: {
            Authorization: `Bearer ${apiKey}`,
            ...form.getHeaders(),
          },
          timeout: 15000,
        });
      }

      return { success: true };
    } catch (error: unknown) {
      const axiosResp = (error as { response?: { data?: { error?: { message?: string }; message?: string } } })?.response;
      const msg = axiosResp?.data?.error?.message || axiosResp?.data?.message || getErrorMessage(error, 'Connection failed');
      log.error("STT connection test failed:", msg);
      return { success: false, error: msg };
    }
  });

  // ==========================================
  // Local STT chunk tuning
  // ==========================================

  ipcMain.handle("get-local-stt-chunk-interval", async () => {
    return {
      intervalMs: resolveLocalSttChunkIntervalMs(),
      minMs: MIN_LOCAL_STT_CHUNK_INTERVAL_MS,
      maxMs: MAX_LOCAL_STT_CHUNK_INTERVAL_MS,
      defaultMs: DEFAULT_LOCAL_STT_CHUNK_INTERVAL_MS,
    };
  });

  ipcMain.handle("set-local-stt-chunk-interval", async (_, intervalMs: number) => {
    const { CredentialsManager } = require('../services/CredentialsManager');
    const creds = CredentialsManager.getInstance();
    const clamped = clampLocalSttChunkIntervalMs(intervalMs);
    creds.setLocalSttChunkIntervalMs(clamped);

    const provider = creds.getSttProvider();
    if (provider === 'local-native') {
      await appState.reconfigureSttProvider();
    }

    return { success: true, intervalMs: clamped };
  });

  // ==========================================
  // Room microphone speaker identity
  // ==========================================

  ipcMain.handle("get-diarization-model-status", async () => {
    const { DiarizationModelManager } = require('../audio/DiarizationModelManager');
    return DiarizationModelManager.getInstance().getStatus();
  });

  ipcMain.handle("download-diarization-model", async () => {
    try {
      const { DiarizationModelManager } = require('../audio/DiarizationModelManager');
      return { success: true, status: await DiarizationModelManager.getInstance().download() };
    } catch (error: unknown) {
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle("cancel-diarization-model-download", async () => {
    const { DiarizationModelManager } = require('../audio/DiarizationModelManager');
    return { success: true, status: DiarizationModelManager.getInstance().cancelDownload() };
  });

  ipcMain.handle("delete-diarization-model", async () => {
    try {
      const { DiarizationModelManager } = require('../audio/DiarizationModelManager');
      const { SpeakerIdentityService } = require('../audio/SpeakerIdentityService');
      new SpeakerIdentityService().deleteProfile();
      return { success: true, status: DiarizationModelManager.getInstance().delete() };
    } catch (error: unknown) {
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle("get-voice-enrollment-profile", async () => {
    const { CredentialsManager } = require('../services/CredentialsManager');
    return CredentialsManager.getInstance().getVoiceEnrollmentProfile();
  });

  ipcMain.handle("capture-voice-enrollment-sample", async (_, deviceId?: string, durationMs?: number) => {
    try {
      return {
        success: true,
        ...(await appState.captureVoiceEnrollmentSample(deviceId, durationMs)),
      };
    } catch (error: unknown) {
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle("complete-voice-enrollment", async (_, name?: string) => {
    try {
      return { success: true, profile: await appState.completeVoiceEnrollment(name) };
    } catch (error: unknown) {
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle("reset-voice-enrollment", async () => {
    appState.resetVoiceEnrollmentSamples();
    const { SpeakerIdentityService } = require('../audio/SpeakerIdentityService');
    new SpeakerIdentityService().deleteProfile();
    return { success: true };
  });

  ipcMain.handle("get-meeting-audio-health", async () => appState.getAudioHealth());

  ipcMain.handle("prewarm-meeting-pipeline", async () => {
    appState.prewarmMeetingPipeline();
  });

  // ==========================================
  // Audio Device Handlers
  // ==========================================

  ipcMain.handle("get-input-devices", async () => {
    return AudioDevices.getInputDevices();
  });

  ipcMain.handle("get-output-devices", async () => {
    return AudioDevices.getOutputDevices();
  });

  ipcMain.handle("start-audio-test", async (event, deviceId?: string) => {
    appState.startAudioTest(deviceId);
    return { success: true };
  });

  ipcMain.handle("stop-audio-test", async () => {
    appState.stopAudioTest();
    return { success: true };
  });

  ipcMain.handle("set-recognition-language", async (_, key: string) => {
    appState.setRecognitionLanguage(key);
    return { success: true };
  });

  // ==========================================
  // Web Audio Fallback IPC
  // ==========================================

  ipcMain.handle("raw-audio-frame", (_event, frame: {
    source: 'system' | 'microphone';
    pcm: Uint8Array | Buffer;
    sampleRate?: number;
    capturedAt?: number;
    captureId?: string;
    sequence?: number;
  }) => {
    return appState.routeRawAudioFrame(frame);
  });

  ipcMain.handle("report-audio-fallback-issue", (_event, source: 'system' | 'microphone', message: string) => {
    appState.reportAudioFallbackIssue(source, message);
  });
}
