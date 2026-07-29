// electron/rag/LocalEmbeddingManager.ts
// Dependency-free local embedding generation.
// Uses a normalized 384-dimensional feature-hashing vector so local document
// retrieval does not require a large bundled ML runtime or a network request.

export class LocalEmbeddingManager {
    private static instance: LocalEmbeddingManager;
    private initialized = false;
    private readonly dimensions = 384;

    private constructor() { }

    public static getInstance(): LocalEmbeddingManager {
        if (!LocalEmbeddingManager.instance) {
            LocalEmbeddingManager.instance = new LocalEmbeddingManager();
        }
        return LocalEmbeddingManager.instance;
    }

    /**
     * Initialize the embedding pipeline
     */
    public async initialize(): Promise<void> {
        this.initialized = true;
    }

    /**
     * Generate embedding for text
     * Returns 384-dimensional vector
     */
    public async getEmbedding(text: string): Promise<number[]> {
        if (!this.initialized) {
            await this.initialize();
        }

        const vector = new Array<number>(this.dimensions).fill(0);
        const normalized = text
            .normalize('NFKC')
            .toLocaleLowerCase('en-US')
            .replace(/[^\p{L}\p{N}+#.-]+/gu, ' ')
            .trim();

        if (!normalized) {
            return vector;
        }

        const words = normalized.split(/\s+/).filter(Boolean);
        const features = [
            ...words.map((word) => `w:${word}`),
            ...words.slice(0, -1).map((word, index) => `b:${word}_${words[index + 1]}`),
            ...words.flatMap((word) => {
                const padded = `^${word}$`;
                return Array.from(
                    { length: Math.max(0, padded.length - 2) },
                    (_, index) => `c:${padded.slice(index, index + 3)}`,
                );
            }),
        ];

        for (const feature of features) {
            const hash = this.hashFeature(feature);
            const index = hash % this.dimensions;
            const sign = (hash & 0x80000000) === 0 ? 1 : -1;
            vector[index] += sign;
        }

        const magnitude = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
        return magnitude > 0 ? vector.map((value) => value / magnitude) : vector;
    }

    private hashFeature(feature: string): number {
        let hash = 0x811c9dc5;
        for (let index = 0; index < feature.length; index += 1) {
            hash ^= feature.charCodeAt(index);
            hash = Math.imul(hash, 0x01000193);
        }
        return hash >>> 0;
    }

    /**
     * Check if model is loaded
     */
    public isReady(): boolean {
        return this.initialized;
    }
}
