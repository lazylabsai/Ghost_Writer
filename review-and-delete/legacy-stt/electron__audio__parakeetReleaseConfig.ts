import { launchConfig } from "../config/launchConfig";

export interface ParakeetBinaryUrls {
    cpu: string;
    cuda: string;
    macosCpu: string;
    macosMetal: string;
    linuxCpuX64: string;
    linuxCudaX64: string;
    linuxCpuArm64: string;
}

export interface ParakeetModelDefinition {
    fileName: string;
    size: string;
}

const DEFAULT_PARAKEET_CONFIG = {
    githubOwner: "mudler",
    githubRepo: "parakeet.cpp",
    fallbackVersion: "v0.3.2",
    minimumCompatibleVersion: "0.3.2",
    huggingFaceRepo: "mudler/parakeet-cpp-gguf",
    models: {
        small: { fileName: "rnnt-0.6b-q8_0.gguf", size: "640MB" },
        "small-v2": { fileName: "tdt-0.6b-v2-q8_0.gguf", size: "776MB" },
        "small-v3": { fileName: "tdt-0.6b-v3-q8_0.gguf", size: "813MB" },
        large: { fileName: "tdt-1.1b-q8_0.gguf", size: "1.5GB" },
    },
};

export function getParakeetReleaseSettings() {
    return launchConfig.localStt?.parakeet ?? DEFAULT_PARAKEET_CONFIG;
}

export function getParakeetGitHubReleaseApiUrl(): string {
    const settings = getParakeetReleaseSettings();
    return `https://api.github.com/repos/${settings.githubOwner}/${settings.githubRepo}/releases/latest`;
}

export function buildParakeetFallbackBinaryUrls(version: string = getParakeetReleaseSettings().fallbackVersion): ParakeetBinaryUrls {
    const settings = getParakeetReleaseSettings();
    const base = `https://github.com/${settings.githubOwner}/${settings.githubRepo}/releases/download/${version}`;
    return {
        cpu: `${base}/parakeet-${version}-bin-win-cpu-x64.zip`,
        cuda: `${base}/parakeet-${version}-bin-win-cuda-x64.zip`,
        macosCpu: `${base}/parakeet-${version}-bin-macos-cpu-x64.tar.gz`,
        macosMetal: `${base}/parakeet-${version}-bin-macos-metal-arm64.tar.gz`,
        linuxCpuX64: `${base}/parakeet-${version}-bin-linux-cpu-x64.tar.gz`,
        linuxCudaX64: `${base}/parakeet-${version}-bin-linux-cuda-x64.tar.gz`,
        linuxCpuArm64: `${base}/parakeet-${version}-bin-linux-cpu-arm64.tar.gz`,
    };
}

export function buildParakeetModelUrl(modelKey: string): string | null {
    const settings = getParakeetReleaseSettings();
    const model = settings.models[modelKey as keyof typeof settings.models];
    if (!model) {
        return null;
    }

    return `https://huggingface.co/${settings.huggingFaceRepo}/resolve/main/${model.fileName}`;
}

export function getParakeetModelCatalog(): Record<string, ParakeetModelDefinition> {
    return getParakeetReleaseSettings().models;
}

export function getDefaultParakeetModelKey(): string {
    return "small";
}

export function isParakeetSupportedPlatform(platform: NodeJS.Platform = process.platform): boolean {
    return platform === "win32" || platform === "darwin" || platform === "linux";
}

export function parseParakeetVersion(output: string): string | null {
    const match = output.match(/parakeet(?:\.cpp)?\s+v?(\d+\.\d+\.\d+)/i)
        || output.match(/version[:=\s]+v?(\d+\.\d+\.\d+)/i);
    return match?.[1] ?? null;
}

export function isParakeetVersionCompatible(detectedVersion: string | null, minimumVersion: string): boolean {
    if (!detectedVersion) {
        return true;
    }

    const toParts = (value: string) =>
        value.replace(/^v/i, "").split(".").map((part) => Number.parseInt(part, 10) || 0);

    const detected = toParts(detectedVersion);
    const minimum = toParts(minimumVersion);

    for (let index = 0; index < Math.max(detected.length, minimum.length); index += 1) {
        const left = detected[index] ?? 0;
        const right = minimum[index] ?? 0;
        if (left > right) return true;
        if (left < right) return false;
    }

    return true;
}
