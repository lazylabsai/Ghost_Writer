import { EventEmitter } from 'events';
import { DeepgramStreamingSTT } from './DeepgramStreamingSTT';
import { RestSTT, RestSttProvider } from './RestSTT';
import { LocalNativeSTT } from './LocalNativeSTT';
import { LocalSttModelManager } from './LocalSttModelManager';
import { CredentialsManager } from '../services/CredentialsManager';
import { logger } from '../utils/logger';
const log = logger.createChild('STTFactory');

export interface ISTT extends EventEmitter {
    start(): void | Promise<void>;
    stop(): void | Promise<void>;
    write(audioData: Buffer): void;
    readonly prefersUtteranceInput?: boolean;
    writeUtterance?(audioData: Buffer, metadata: {
        segmentId: string;
        start: number;
        end: number;
        capturedAt: number;
    }): void | Promise<void>;
    recover?(): void | Promise<void>;
    setRecognitionLanguage?(key: string): void;
    setSampleRate?(rate: number): void;
    setAudioChannelCount?(count: number): void;
    setCredentials?(keyFilePath: string): void;
}

export class STTFactory {
    /**
     * Create an STT instance based on the provider and availability.
     * Implements an intelligent fallback mechanism.
     */
    public static async createSTT(speakerType: 'user' | 'interviewer'): Promise<ISTT> {
        const creds = CredentialsManager.getInstance();
        const fullPrivacyMode = creds.getAirGapMode();
        let sttProvider = creds.getSttProvider();

        if (fullPrivacyMode && sttProvider !== 'local-native') {
            sttProvider = 'local-native';
        }

        log.info(`Creating STT for ${speakerType} (Requested Provider: ${sttProvider})`);

        // Native in-process local STT is the only supported local STT path.
        if (sttProvider === 'local-native') {
            const modelManager = LocalSttModelManager.getInstance();
            if (modelManager.isReady()) {
                const nativeStt = new LocalNativeSTT();
                const health = await nativeStt.checkHealth();
                if (health.success) {
                    return nativeStt as ISTT;
                }
                if (fullPrivacyMode) {
                    throw new Error(`Full Privacy Mode is enabled, but Local Native STT failed its health check: ${health.error}`);
                }
                log.warn(`Local Native STT health check failed: ${health.error}.`);
            } else {
                if (fullPrivacyMode) {
                    throw new Error("Full Privacy Mode is enabled, but Local Native STT is not operational. Download and select a local model before continuing.");
                }
                log.warn("Local Native STT is not operational.");
            }
            throw new Error("Local Native STT is unavailable. Download a local STT model or select a configured cloud provider.");
        }

        // 2. Deepgram (High Priority for cloud)
        if (sttProvider === 'deepgram') {
            const apiKey = creds.getDeepgramApiKey();
            if (apiKey) {
                return new DeepgramStreamingSTT(apiKey) as ISTT;
            }
            throw new Error("Deepgram is selected, but no Deepgram API key is configured.");
        }

        // 3. REST Providers (Groq, OpenAI, etc.)
        if (['groq', 'openai', 'elevenlabs', 'azure', 'ibmwatson'].includes(sttProvider)) {
            const restProvider = sttProvider as RestSttProvider;
            let apiKey: string | undefined;
            let region: string | undefined;
            let modelOverride: string | undefined;

            if (restProvider === 'groq') {
                apiKey = creds.getGroqSttApiKey();
                modelOverride = creds.getGroqSttModel();
            } else if (restProvider === 'openai') {
                apiKey = creds.getOpenAiSttApiKey();
            } else if (restProvider === 'elevenlabs') {
                apiKey = creds.getElevenLabsApiKey();
            } else if (restProvider === 'azure') {
                apiKey = creds.getAzureApiKey();
                region = creds.getAzureRegion();
            } else if (restProvider === 'ibmwatson') {
                apiKey = creds.getIbmWatsonApiKey();
                region = creds.getIbmWatsonRegion();
            }

            if (apiKey) {
                return new RestSTT(restProvider, apiKey, modelOverride, region) as ISTT;
            }
            throw new Error(`${sttProvider} is selected, but its API key is not configured.`);
        }

        if (fullPrivacyMode) {
            throw new Error("Full Privacy Mode is enabled, so cloud STT providers are blocked. Configure Local Native STT before continuing.");
        }
        throw new Error(`Unsupported STT provider: ${sttProvider}`);
    }
}
