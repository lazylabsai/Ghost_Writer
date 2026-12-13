import { describe, expect, it } from 'vitest';
import {
    canProceedFromDiagnosis,
    getConfiguredAiBrainSummary,
    hasConfiguredAiBrain,
    isLocalSttOperational,
    type SetupWizardSystemInfo,
} from '../../src/components/setupWizardState';

describe('setupWizardState helpers', () => {
    it('detects configured AI brains across cloud keys, active provider, and local Ollama', () => {
        expect(hasConfiguredAiBrain({ credentials: {}, ollama: null, activeProvider: 'none' })).toBe(false);
        expect(hasConfiguredAiBrain({ credentials: { hasGeminiKey: true }, ollama: null, activeProvider: 'none' })).toBe(true);
        expect(hasConfiguredAiBrain({ credentials: { hasGroqKey: true }, ollama: null, activeProvider: 'none' })).toBe(true);
        expect(hasConfiguredAiBrain({
            credentials: {},
            ollama: { success: true, running: true, models: [{ name: 'qwen2.5:7b' }] },
            activeProvider: null,
        })).toBe(true);

        expect(getConfiguredAiBrainSummary({
            credentials: { hasGeminiKey: true },
            activeProvider: 'gemini',
            activeModel: 'gemini-3-flash-preview',
        })).toBe('gemini (gemini-3-flash-preview)');
    });

    it('keeps local STT and Full Privacy diagnosis gating accurate', () => {
        const readySystem: SetupWizardSystemInfo = {
            gpu: { success: true, info: { name: 'RTX 4070', vramGB: 12 } },
            ollama: { success: true, running: true, models: [{ name: 'qwen2.5:7b' }] },
            localStt: {
                selectedModelId: 'parakeet-tdt-0.6b-v3',
                selectedModel: {
                    id: 'parakeet-tdt-0.6b-v3',
                    name: 'Parakeet TDT',
                    isDownloaded: true,
                    isDownloading: false,
                },
                models: [],
                isDownloading: false,
                downloadingModel: null,
            },
            fullPrivacy: {
                enabled: false,
                activeSttProvider: 'local-native',
                localNativeReady: true,
                localNativeModelReady: true,
                localSttReady: true,
                localSttModelReady: true,
                localSttDownloading: false,
                ollamaReachable: true,
                localTextModelReady: true,
                localVisionModelReady: false,
                activeOllamaModel: 'qwen2.5:7b',
                errors: [],
            },
        };

        expect(isLocalSttOperational('local-native', readySystem.localStt)).toBe(true);
        expect(canProceedFromDiagnosis(readySystem)).toBe(true);
    });
});
