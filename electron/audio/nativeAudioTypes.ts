import type { AvailableLocalSttAccelerators } from '../../shared/ipcTypes';

export interface NativeAudioDeviceInfo {
  id: string;
  name: string;
}

export interface NativeAudioMonitor {
  start: (onData: (chunk: Uint8Array) => void) => void;
  stop: () => void;
  getSampleRate?: () => number;
}

export interface NativeAudioMonitorConstructor {
  new (deviceId?: string | null): NativeAudioMonitor;
}

export interface NativeTranscriptionResult {
  text?: string;
  confidence?: number;
  elapsedMs?: number;
}

export interface NativeLocalTranscriptionEngine {
  loadModel: (config: {
    modelId: string;
    modelPath: string;
    engineType: string;
    whisperAccelerator?: string;
    ortAccelerator?: string;
    gpuDevice?: number;
  }) => void;
  loadModelAsync?: (config: {
    modelId: string;
    modelPath: string;
    engineType: string;
    whisperAccelerator?: string;
    ortAccelerator?: string;
    gpuDevice?: number;
  }) => Promise<void>;
  getLoadedModel?: () => string | null;
  setSttAccelerator?: (settings: {
    whisper?: string;
    ort?: string;
    gpuDevice?: number;
  }) => void;
  transcribePcm16: (
    audioBuffer: Buffer,
    options: { language: string; translate: boolean }
  ) => NativeTranscriptionResult;
  unloadModel: () => void;
  getAvailableAccelerators: () => AvailableLocalSttAccelerators;
}

export interface NativeLocalTranscriptionEngineConstructor {
  new (): NativeLocalTranscriptionEngine;
}

export interface NativeAudioModuleBindings {
  getInputDevices?: () => NativeAudioDeviceInfo[];
  getOutputDevices?: () => NativeAudioDeviceInfo[];
  MicrophoneCapture?: NativeAudioMonitorConstructor;
  SystemAudioCapture?: NativeAudioMonitorConstructor;
  LocalTranscriptionEngine?: NativeLocalTranscriptionEngineConstructor;
}
