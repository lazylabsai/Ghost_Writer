const assert = require('node:assert/strict');

const {
    canProceedFromDiagnosis,
    getRecommendedLocalSttEngine,
    hasLocalOllamaModel,
    hasCompletedDiagnosis,
    isBlockedByFullPrivacy,
    isCloudOllamaModelName,
    isLocalSttOperational,
} = require('../src/components/setupWizardState.ts');

const baseSystemInfo = {
    gpu: {
        success: true,
        info: { name: 'Integrated GPU', vramGB: 0 }
    },
    ollama: {
        success: true,
        running: false,
        models: []
    },
    localStt: {
        selectedModelId: 'parakeet-tdt-0.6b-v3',
        selectedModel: {
            id: 'parakeet-tdt-0.6b-v3',
            name: 'Parakeet V3',
            isDownloaded: false,
            isDownloading: false,
        },
        models: [],
        isDownloading: false,
        downloadingModel: null,
    },
    fullPrivacy: {
        enabled: false,
        activeSttProvider: 'local-native',
        localNativeReady: false,
        localNativeModelReady: false,
        localSttReady: false,
        localSttModelReady: false,
        localSttDownloading: false,
        ollamaReachable: false,
        localTextModelReady: false,
        localVisionModelReady: false,
        activeOllamaModel: '',
        errors: []
    }
};

assert.equal(getRecommendedLocalSttEngine(0), 'local-native');
assert.equal(getRecommendedLocalSttEngine(8), 'local-native');
assert.equal(isLocalSttOperational('local-native', baseSystemInfo.localStt), false);
assert.equal(
    isLocalSttOperational('local-native', {
        ...baseSystemInfo.localStt,
        selectedModel: { ...baseSystemInfo.localStt.selectedModel, isDownloaded: true }
    }),
    true
);
assert.equal(isCloudOllamaModelName('minimax-m2:cloud'), true);
assert.equal(isCloudOllamaModelName('llama3.2:latest'), false);
assert.equal(hasLocalOllamaModel({ success: true, running: true, models: [{ name: 'qwen3.5:cloud' }] }), false);
assert.equal(hasLocalOllamaModel({ success: true, running: true, models: [{ name: 'qwen3.5:9b' }] }), true);

assert.equal(hasCompletedDiagnosis(baseSystemInfo), true);
assert.equal(hasCompletedDiagnosis({ ...baseSystemInfo, localStt: null }), false);

assert.equal(canProceedFromDiagnosis(baseSystemInfo), true);
assert.equal(isBlockedByFullPrivacy(baseSystemInfo), false);

const blockedFullPrivacy = {
    ...baseSystemInfo,
    fullPrivacy: {
        ...baseSystemInfo.fullPrivacy,
        enabled: true
    }
};

assert.equal(isBlockedByFullPrivacy(blockedFullPrivacy), true);
assert.equal(canProceedFromDiagnosis(blockedFullPrivacy), false);

const readyFullPrivacy = {
    ...baseSystemInfo,
    ollama: {
        success: true,
        running: true,
        models: [{ name: 'llama3.2' }]
    },
    localStt: {
        ...baseSystemInfo.localStt,
        selectedModel: { ...baseSystemInfo.localStt.selectedModel, isDownloaded: true },
    },
    fullPrivacy: {
        enabled: true,
        activeSttProvider: 'local-native',
        localNativeReady: true,
        localNativeModelReady: true,
        localSttReady: true,
        localSttModelReady: true,
        localSttDownloading: false,
        ollamaReachable: true,
        localTextModelReady: true,
        localVisionModelReady: false,
        activeOllamaModel: 'llama3.2',
        errors: ['missing_local_vision_model']
    }
};

assert.equal(isBlockedByFullPrivacy(readyFullPrivacy), false);
assert.equal(canProceedFromDiagnosis(readyFullPrivacy), true);

const downloadingFullPrivacy = {
    ...readyFullPrivacy,
    localStt: {
        ...readyFullPrivacy.localStt,
        isDownloading: true
    }
};

assert.equal(canProceedFromDiagnosis(downloadingFullPrivacy), false);

console.log('setup_wizard_state.test.ts: all assertions passed');
