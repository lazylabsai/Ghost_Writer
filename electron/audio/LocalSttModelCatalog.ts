export type LocalSttEngineType =
    | 'whisper'
    | 'parakeet'
    | 'moonshine'
    | 'moonshine-streaming'
    | 'sense-voice'
    | 'gigaam'
    | 'canary'
    | 'cohere';

export type LocalSttDownloadState = 'not-downloaded' | 'downloading' | 'downloaded' | 'error';

export interface LocalSttBenchmarkResult {
    elapsedMs: number;
    testedAt: string;
    acceleratorKey: string;
    audioSeconds?: number;
    textPreview?: string;
    error?: string;
}

export interface LocalSttModelInfo {
    id: string;
    name: string;
    description: string;
    filename: string;
    url: string;
    sha256?: string;
    sizeMb: number;
    isDirectory: boolean;
    engineType: LocalSttEngineType;
    accuracyScore: number;
    speedScore: number;
    supportsTranslation: boolean;
    isRecommended: boolean;
    supportedLanguages: string[];
    supportsLanguageSelection: boolean;
    acceleratorSupport: string[];
}

export interface LocalSttModelStatus extends LocalSttModelInfo {
    isDownloaded: boolean;
    isDownloading: boolean;
    partialSize: number;
    downloadedBytes: number;
    totalBytes: number;
    downloadSpeedMbps?: number;
    progress: number;
    state: LocalSttDownloadState;
    selected: boolean;
    localPath: string;
    error?: string;
    benchmark?: LocalSttBenchmarkResult;
}

const WHISPER_LANGUAGES = [
    'auto', 'en', 'zh', 'de', 'es', 'ru', 'ko', 'fr', 'ja', 'pt', 'tr', 'pl', 'ca', 'nl', 'ar',
    'sv', 'it', 'id', 'hi', 'fi', 'vi', 'he', 'uk', 'el', 'ms', 'cs', 'ro', 'da', 'hu', 'ta',
    'no', 'th', 'ur', 'hr', 'bg', 'lt', 'la', 'mi', 'ml', 'cy', 'sk', 'te', 'fa', 'lv', 'bn',
    'sr', 'az', 'sl', 'kn', 'et', 'mk', 'br', 'eu', 'is', 'hy', 'ne', 'mn', 'bs', 'kk', 'sq',
    'sw', 'gl', 'mr', 'pa', 'si', 'km', 'sn', 'yo', 'so', 'af', 'oc', 'ka', 'be', 'tg', 'sd',
    'gu', 'am', 'yi', 'lo', 'uz', 'fo', 'ht', 'ps', 'tk', 'nn', 'mt', 'sa', 'lb', 'my', 'bo',
    'tl', 'mg', 'as', 'tt', 'haw', 'ln', 'ha', 'ba', 'jw', 'su',
];

const PARAKEET_V3_LANGUAGES = [
    'bg', 'hr', 'cs', 'da', 'nl', 'en', 'et', 'fi', 'fr', 'de', 'el', 'hu', 'it', 'lv',
    'lt', 'mt', 'pl', 'pt', 'ro', 'sk', 'sl', 'es', 'sv', 'ru', 'uk',
];

const CANARY_1B_LANGUAGES = PARAKEET_V3_LANGUAGES;

export const LOCAL_STT_MODEL_CATALOG: LocalSttModelInfo[] = [
    {
        id: 'small',
        name: 'Whisper Small',
        description: 'Fast and fairly accurate multilingual Whisper model.',
        filename: 'ggml-small.bin',
        url: 'https://blob.handy.computer/ggml-small.bin',
        sha256: '1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b',
        sizeMb: 465,
        isDirectory: false,
        engineType: 'whisper',
        accuracyScore: 0.60,
        speedScore: 0.85,
        supportsTranslation: true,
        isRecommended: false,
        supportedLanguages: WHISPER_LANGUAGES,
        supportsLanguageSelection: true,
        acceleratorSupport: ['cpu', 'gpu', 'metal', 'vulkan'],
    },
    {
        id: 'medium',
        name: 'Whisper Medium',
        description: 'Good accuracy, medium speed.',
        filename: 'whisper-medium-q4_1.bin',
        url: 'https://blob.handy.computer/whisper-medium-q4_1.bin',
        sha256: '79283fc1f9fe12ca3248543fbd54b73292164d8df5a16e095e2bceeaaabddf57',
        sizeMb: 469,
        isDirectory: false,
        engineType: 'whisper',
        accuracyScore: 0.75,
        speedScore: 0.60,
        supportsTranslation: true,
        isRecommended: false,
        supportedLanguages: WHISPER_LANGUAGES,
        supportsLanguageSelection: true,
        acceleratorSupport: ['cpu', 'gpu', 'metal', 'vulkan'],
    },
    {
        id: 'turbo',
        name: 'Whisper Turbo',
        description: 'Balanced accuracy and speed for modern devices.',
        filename: 'ggml-large-v3-turbo.bin',
        url: 'https://blob.handy.computer/ggml-large-v3-turbo.bin',
        sha256: '1fc70f774d38eb169993ac391eea357ef47c88757ef72ee5943879b7e8e2bc69',
        sizeMb: 1549,
        isDirectory: false,
        engineType: 'whisper',
        accuracyScore: 0.80,
        speedScore: 0.40,
        supportsTranslation: false,
        isRecommended: false,
        supportedLanguages: WHISPER_LANGUAGES,
        supportsLanguageSelection: true,
        acceleratorSupport: ['cpu', 'gpu', 'metal', 'vulkan'],
    },
    {
        id: 'large',
        name: 'Whisper Large',
        description: 'Higher accuracy, slower local inference.',
        filename: 'ggml-large-v3-q5_0.bin',
        url: 'https://blob.handy.computer/ggml-large-v3-q5_0.bin',
        sha256: 'd75795ecff3f83b5faa89d1900604ad8c780abd5739fae406de19f23ecd98ad1',
        sizeMb: 1031,
        isDirectory: false,
        engineType: 'whisper',
        accuracyScore: 0.85,
        speedScore: 0.30,
        supportsTranslation: true,
        isRecommended: false,
        supportedLanguages: WHISPER_LANGUAGES,
        supportsLanguageSelection: true,
        acceleratorSupport: ['cpu', 'gpu', 'metal', 'vulkan'],
    },
    {
        id: 'breeze-asr',
        name: 'Breeze ASR',
        description: 'Optimized for Taiwanese Mandarin and code-switching.',
        filename: 'breeze-asr-q5_k.bin',
        url: 'https://blob.handy.computer/breeze-asr-q5_k.bin',
        sha256: '8efbf0ce8a3f50fe332b7617da787fb81354b358c288b008d3bdef8359df64c6',
        sizeMb: 1030,
        isDirectory: false,
        engineType: 'whisper',
        accuracyScore: 0.85,
        speedScore: 0.35,
        supportsTranslation: false,
        isRecommended: false,
        supportedLanguages: WHISPER_LANGUAGES,
        supportsLanguageSelection: true,
        acceleratorSupport: ['cpu', 'gpu', 'metal', 'vulkan'],
    },
    {
        id: 'parakeet-tdt-0.6b-v2',
        name: 'Parakeet V2',
        description: 'English only. Strong balance of quality and speed.',
        filename: 'parakeet-tdt-0.6b-v2-int8',
        url: 'https://blob.handy.computer/parakeet-v2-int8.tar.gz',
        sha256: 'ac9b9429984dd565b25097337a887bb7f0f8ac393573661c651f0e7d31563991',
        sizeMb: 451,
        isDirectory: true,
        engineType: 'parakeet',
        accuracyScore: 0.85,
        speedScore: 0.85,
        supportsTranslation: false,
        isRecommended: false,
        supportedLanguages: ['en'],
        supportsLanguageSelection: false,
        acceleratorSupport: ['cpu', 'directml', 'cuda', 'rocm'],
    },
    {
        id: 'parakeet-tdt-0.6b-v3',
        name: 'Parakeet V3',
        description: 'Fast and accurate multilingual Parakeet model.',
        filename: 'parakeet-tdt-0.6b-v3-int8',
        url: 'https://blob.handy.computer/parakeet-v3-int8.tar.gz',
        sizeMb: 456,
        isDirectory: true,
        engineType: 'parakeet',
        accuracyScore: 0.80,
        speedScore: 0.85,
        supportsTranslation: false,
        isRecommended: true,
        supportedLanguages: PARAKEET_V3_LANGUAGES,
        supportsLanguageSelection: false,
        acceleratorSupport: ['cpu', 'directml', 'cuda', 'rocm'],
    },
    {
        id: 'moonshine-base',
        name: 'Moonshine Base',
        description: 'Very fast English STT with good accent handling.',
        filename: 'moonshine-base',
        url: 'https://blob.handy.computer/moonshine-base.tar.gz',
        sizeMb: 55,
        isDirectory: true,
        engineType: 'moonshine',
        accuracyScore: 0.70,
        speedScore: 0.90,
        supportsTranslation: false,
        isRecommended: false,
        supportedLanguages: ['en'],
        supportsLanguageSelection: false,
        acceleratorSupport: ['cpu', 'directml', 'cuda', 'rocm'],
    },
    {
        id: 'moonshine-tiny-streaming-en',
        name: 'Moonshine V2 Tiny',
        description: 'Ultra-fast English streaming model.',
        filename: 'moonshine-tiny-streaming-en',
        url: 'https://blob.handy.computer/moonshine-tiny-streaming-en.tar.gz',
        sizeMb: 31,
        isDirectory: true,
        engineType: 'moonshine-streaming',
        accuracyScore: 0.55,
        speedScore: 0.95,
        supportsTranslation: false,
        isRecommended: false,
        supportedLanguages: ['en'],
        supportsLanguageSelection: false,
        acceleratorSupport: ['cpu', 'directml', 'cuda', 'rocm'],
    },
    {
        id: 'moonshine-small-streaming-en',
        name: 'Moonshine V2 Small',
        description: 'Fast English model with a better speed/quality balance.',
        filename: 'moonshine-small-streaming-en',
        url: 'https://blob.handy.computer/moonshine-small-streaming-en.tar.gz',
        sizeMb: 99,
        isDirectory: true,
        engineType: 'moonshine-streaming',
        accuracyScore: 0.65,
        speedScore: 0.90,
        supportsTranslation: false,
        isRecommended: false,
        supportedLanguages: ['en'],
        supportsLanguageSelection: false,
        acceleratorSupport: ['cpu', 'directml', 'cuda', 'rocm'],
    },
    {
        id: 'moonshine-medium-streaming-en',
        name: 'Moonshine V2 Medium',
        description: 'Higher quality English streaming model.',
        filename: 'moonshine-medium-streaming-en',
        url: 'https://blob.handy.computer/moonshine-medium-streaming-en.tar.gz',
        sizeMb: 192,
        isDirectory: true,
        engineType: 'moonshine-streaming',
        accuracyScore: 0.75,
        speedScore: 0.80,
        supportsTranslation: false,
        isRecommended: false,
        supportedLanguages: ['en'],
        supportsLanguageSelection: false,
        acceleratorSupport: ['cpu', 'directml', 'cuda', 'rocm'],
    },
    {
        id: 'sense-voice-int8',
        name: 'SenseVoice',
        description: 'Very fast Chinese, English, Japanese, Korean, and Cantonese STT.',
        filename: 'sense-voice-int8',
        url: 'https://blob.handy.computer/sense-voice-int8.tar.gz',
        sha256: '171d611fe5d353a50bbb741b6f3ef42559b1565685684e9aa888ef563ba3e8a4',
        sizeMb: 152,
        isDirectory: true,
        engineType: 'sense-voice',
        accuracyScore: 0.65,
        speedScore: 0.95,
        supportsTranslation: false,
        isRecommended: false,
        supportedLanguages: ['zh', 'zh-Hans', 'zh-Hant', 'en', 'yue', 'ja', 'ko'],
        supportsLanguageSelection: true,
        acceleratorSupport: ['cpu', 'directml', 'cuda', 'rocm'],
    },
    {
        id: 'gigaam-v3-e2e-ctc',
        name: 'GigaAM v3',
        description: 'Fast and accurate Russian speech recognition.',
        filename: 'giga-am-v3-int8',
        url: 'https://blob.handy.computer/giga-am-v3-int8.tar.gz',
        sha256: 'd872462268430db140b69b72e0fc4b787b194c1dbe51b58de39444d55b6da45b',
        sizeMb: 151,
        isDirectory: true,
        engineType: 'gigaam',
        accuracyScore: 0.85,
        speedScore: 0.75,
        supportsTranslation: false,
        isRecommended: false,
        supportedLanguages: ['ru'],
        supportsLanguageSelection: false,
        acceleratorSupport: ['cpu', 'directml', 'cuda', 'rocm'],
    },
    {
        id: 'canary-180m-flash',
        name: 'Canary 180M Flash',
        description: 'Very fast English, German, Spanish, and French STT with translation.',
        filename: 'canary-180m-flash',
        url: 'https://blob.handy.computer/canary-180m-flash.tar.gz',
        sha256: '6d9cfca6118b296e196eaedc1c8fa9788305a7b0f1feafdb6dc91932ab6e53f7',
        sizeMb: 146,
        isDirectory: true,
        engineType: 'canary',
        accuracyScore: 0.75,
        speedScore: 0.85,
        supportsTranslation: true,
        isRecommended: false,
        supportedLanguages: ['en', 'de', 'es', 'fr'],
        supportsLanguageSelection: true,
        acceleratorSupport: ['cpu', 'directml', 'cuda', 'rocm'],
    },
    {
        id: 'canary-1b-v2',
        name: 'Canary 1B v2',
        description: 'Accurate multilingual STT with translation support.',
        filename: 'canary-1b-v2',
        url: 'https://blob.handy.computer/canary-1b-v2.tar.gz',
        sha256: '02305b2a25f9cf3e7deaffa7f94df00efa44f442cd55c101c2cb9c000f904666',
        sizeMb: 691,
        isDirectory: true,
        engineType: 'canary',
        accuracyScore: 0.85,
        speedScore: 0.70,
        supportsTranslation: true,
        isRecommended: false,
        supportedLanguages: CANARY_1B_LANGUAGES,
        supportsLanguageSelection: true,
        acceleratorSupport: ['cpu', 'directml', 'cuda', 'rocm'],
    },
    {
        id: 'cohere-int8',
        name: 'Cohere',
        description: 'Large, slower, highly accurate multilingual model.',
        filename: 'cohere-int8',
        url: 'https://blob.handy.computer/cohere-int8.tar.gz',
        sha256: 'ea2257d52434f3644574f187dcdcf666e302cd11b92866116ab8e14cd9c887f0',
        sizeMb: 1708,
        isDirectory: true,
        engineType: 'cohere',
        accuracyScore: 0.90,
        speedScore: 0.60,
        supportsTranslation: false,
        isRecommended: false,
        supportedLanguages: ['en', 'fr', 'de', 'it', 'es', 'pt', 'el', 'nl', 'pl', 'zh', 'zh-Hans', 'zh-Hant', 'ja', 'ko', 'vi', 'ar'],
        supportsLanguageSelection: true,
        acceleratorSupport: ['cpu', 'directml', 'cuda', 'rocm'],
    },
];

export function getLocalSttModelInfo(modelId: string): LocalSttModelInfo | undefined {
    return LOCAL_STT_MODEL_CATALOG.find((model) => model.id === modelId);
}

export function getRecommendedLocalSttModel(profile: 'fastest' | 'balanced' | 'accurate' = 'balanced'): LocalSttModelInfo {
    const downloadedPreferred = LOCAL_STT_MODEL_CATALOG.find((model) => model.isRecommended);
    if (profile === 'fastest') {
        return [...LOCAL_STT_MODEL_CATALOG].sort((a, b) => b.speedScore - a.speedScore)[0];
    }
    if (profile === 'accurate') {
        return [...LOCAL_STT_MODEL_CATALOG].sort((a, b) => b.accuracyScore - a.accuracyScore)[0];
    }
    return downloadedPreferred || getLocalSttModelInfo('parakeet-tdt-0.6b-v3') || LOCAL_STT_MODEL_CATALOG[0];
}
