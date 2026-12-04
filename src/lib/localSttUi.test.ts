import { describe, expect, it } from 'vitest';
import {
  acceleratorLabel,
  adjustModelSpeedScores,
  backendText,
  filterLocalSttModels,
  formatMb,
  getBenchmarkDescription,
  getDownloadProgressText,
  getLocalSttModelFamily,
  getLocalSttModelLanguages,
  getRecommendations,
  shouldWarnOnnxCpu,
  usesOrtAccelerator,
  type LocalSttModelStatus,
} from './localSttUi';

const model = (patch: Partial<LocalSttModelStatus>): LocalSttModelStatus => ({
  id: 'model',
  name: 'Model',
  description: 'Test model',
  engineType: 'whisper',
  sizeMb: 100,
  isDirectory: false,
  accuracyScore: 0.5,
  speedScore: 0.5,
  supportsTranslation: false,
  supportedLanguages: ['en'],
  isDownloaded: false,
  isDownloading: false,
  partialSize: 0,
  downloadedBytes: 0,
  totalBytes: 0,
  progress: 0,
  selected: false,
  ...patch,
});

describe('localSttUi', () => {
  it('routes ONNX model families to the ONNX backend', () => {
    for (const engineType of ['parakeet', 'moonshine', 'sense-voice']) {
      expect(usesOrtAccelerator(model({ engineType }))).toBe(true);
    }

    expect(usesOrtAccelerator(model({ engineType: 'whisper' }))).toBe(false);
  });

  it('labels accelerator backends clearly', () => {
    expect(acceleratorLabel('directml', 'ort')).toBe('GPU (DirectML)');
    expect(acceleratorLabel('cuda', 'ort')).toBe('GPU (CUDA)');
    expect(acceleratorLabel('cpu', 'whisper')).toBe('CPU');
  });

  it('describes the active backend by model family', () => {
    expect(backendText(model({ name: 'Whisper Small', engineType: 'whisper' }), { whisper: 'gpu' }))
      .toBe('Whisper Small uses Whisper: GPU');
    expect(backendText(model({ name: 'Parakeet V3', engineType: 'parakeet' }), { ort: 'directml' }))
      .toBe('Parakeet V3 uses ONNX: GPU (DirectML)');
  });

  it('warns when an ONNX model is forced to CPU while DirectML is available', () => {
    const parakeet = model({ engineType: 'parakeet' });
    expect(shouldWarnOnnxCpu(parakeet, { ort: 'cpu' }, { ort: ['auto', 'cpu', 'directml'] })).toBe(true);
    expect(shouldWarnOnnxCpu(parakeet, { ort: 'auto' }, { ort: ['auto', 'cpu', 'directml'] })).toBe(false);
    expect(shouldWarnOnnxCpu(model({ engineType: 'whisper' }), { ort: 'cpu' }, { ort: ['directml'] })).toBe(false);
  });

  it('keeps recommended and selected states independent', () => {
    const recommended = model({ id: 'parakeet-v3', name: 'Parakeet V3', isRecommended: true, selected: false, isDownloaded: false });
    const active = model({ id: 'moonshine', name: 'Moonshine', selected: true, isDownloaded: true });
    const recommendations = getRecommendations([recommended, active]);

    expect(recommendations.balanced?.id).toBe('parakeet-v3');
    expect(recommendations.balanced?.selected).toBe(false);
    expect(active.selected && active.isDownloaded).toBe(true);
  });

  it('formats download progress with and without measured speed', () => {
    expect(formatMb(1024 * 1024)).toBe('1.0MB');
    expect(getDownloadProgressText(model({
      downloadedBytes: 25 * 1024 * 1024,
      totalBytes: 100 * 1024 * 1024,
      downloadSpeedMbps: 8.25,
    }))).toBe('25.0MB / 100.0MB at 8.3MB/s');
  });

  it('shows benchmark metadata only from benchmark results', () => {
    expect(getBenchmarkDescription(model({ benchmark: undefined }))).not.toContain('Last audio');
    expect(getBenchmarkDescription(model({ benchmark: { elapsedMs: 250, audioSeconds: 2.5 } }))).toContain('Last audio: 2.5s.');
  });

  it('adjusts estimated speed without replacing measured benchmark latency', () => {
    const base = model({ id: 'large', sizeMb: 1700, speedScore: 0.6, benchmark: { elapsedMs: 1234 } });
    const adjusted = adjustModelSpeedScores(
      [base],
      { ort: 'cpu', whisper: 'cpu' },
      { ort: ['auto', 'cpu'] },
      null,
      { platform: 'Win32', hardwareConcurrency: 4 },
    )[0];

    expect(adjusted.speedScore).toBeLessThan(base.speedScore);
    expect(adjusted.benchmark?.elapsedMs).toBe(1234);
  });

  it('labels and filters the local model catalog for the compact library UI', () => {
    const whisper = model({
      id: 'whisper',
      name: 'Whisper Small',
      engineType: 'whisper',
      supportedLanguages: ['en', 'es', 'fr'],
    });
    const parakeet = model({
      id: 'parakeet',
      name: 'Parakeet V3',
      engineType: 'parakeet',
      supportedLanguages: ['en'],
      isDownloaded: true,
    });

    expect(getLocalSttModelFamily(parakeet)).toBe('Parakeet');
    expect(getLocalSttModelLanguages(whisper)).toBe('EN, ES, FR');
    expect(filterLocalSttModels([whisper, parakeet], 'parakeet', 'all')).toEqual([parakeet]);
    expect(filterLocalSttModels([whisper, parakeet], '', 'ready')).toEqual([parakeet]);
    expect(filterLocalSttModels([whisper, parakeet], '', 'multilingual')).toEqual([whisper]);
  });
});
