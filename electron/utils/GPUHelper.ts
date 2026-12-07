import { execFile } from 'child_process';
import { promisify } from 'util';
import { logger } from './logger';
const log = logger.createChild('GPUHelper');

const execFileAsync = promisify(execFile);
const GIB = 1024 ** 3;

export interface GPUInfo {
    name: string;
    vramGB: number;
    isNvidia: boolean;
    tier: 'low' | 'medium' | 'high';
    memoryType: 'dedicated' | 'unified' | 'shared' | 'unknown';
    source: 'nvidia-smi' | 'windows-registry' | 'windows-cim' | 'macos-system-profiler' | 'system-memory' | 'unknown';
    platform: NodeJS.Platform;
}

interface DetectedAdapter {
    name: string;
    memoryBytes: number;
}

function toGiB(bytes: number): number {
    return Math.round((bytes / GIB) * 10) / 10;
}

function parseMemoryText(value: string): number {
    const match = value.match(/(\d+(?:\.\d+)?)\s*(TB|GB|MB)/i);
    if (!match) return 0;
    const amount = Number(match[1]);
    const unit = match[2].toUpperCase();
    if (unit === 'TB') return amount * 1024 * GIB;
    if (unit === 'GB') return amount * GIB;
    return amount * 1024 ** 2;
}

export class GPUHelper {
    private static cachedGpu: GPUInfo | null = null;
    private static pendingDetect: Promise<GPUInfo> | null = null;

    public static clearCache(): void {
        this.cachedGpu = null;
        this.pendingDetect = null;
    }

    public static async detectGPU(forceRefresh = false): Promise<GPUInfo> {
        if (!forceRefresh && this.cachedGpu) {
            return this.cachedGpu;
        }
        if (!forceRefresh && this.pendingDetect) {
            return this.pendingDetect;
        }

        const detectPromise = (async (): Promise<GPUInfo> => {
            if (process.platform === 'win32') {
                return this.detectWindowsGpu();
            }
            if (process.platform === 'darwin') {
                return this.detectMacGpu();
            }
            if (process.platform === 'linux') {
                return this.detectLinuxGpu();
            }
            return this.unknownGpu();
        })();

        this.pendingDetect = detectPromise;
        try {
            const info = await detectPromise;
            this.cachedGpu = info;
            return info;
        } finally {
            if (this.pendingDetect === detectPromise) {
                this.pendingDetect = null;
            }
        }
    }

    private static async detectWindowsGpu(): Promise<GPUInfo> {
        const nvidia = await this.detectNvidia();
        if (nvidia) return nvidia;

        const registryScript = [
            "$ErrorActionPreference='SilentlyContinue'",
            "$items = Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Video' | ForEach-Object {",
            "  Get-ChildItem $_.PSPath | ForEach-Object {",
            "    $p = Get-ItemProperty $_.PSPath",
            "    $name = $p.'HardwareInformation.AdapterString'",
            "    $memory = $p.'HardwareInformation.qwMemorySize'",
            "    if ($name) { [PSCustomObject]@{ Name=[string]$name; Memory=[string]$memory } }",
            "  }",
            "}",
            "$items | ConvertTo-Json -Compress",
        ].join('; ');

        try {
            const { stdout } = await execFileAsync(
                'powershell.exe',
                ['-NoProfile', '-NonInteractive', '-Command', registryScript],
                { timeout: 5000, windowsHide: true }
            );
            const parsed = stdout.trim() ? JSON.parse(stdout.trim()) : [];
            const rows = Array.isArray(parsed) ? parsed : [parsed];
            const adapters: DetectedAdapter[] = rows
                .map((row: { Name?: unknown; Memory?: unknown }) => ({
                    name: String(row?.Name || '').trim(),
                    memoryBytes: Number(row?.Memory || 0),
                }))
                .filter((row: DetectedAdapter) =>
                    row.name &&
                    !/microsoft basic|remote display|virtual/i.test(row.name)
                );
            const best = adapters.sort((a, b) => b.memoryBytes - a.memoryBytes)[0];
            if (best) {
                const vramGB = best.memoryBytes > 0 ? toGiB(best.memoryBytes) : 0;
                return this.createInfo(best.name, vramGB, /nvidia/i.test(best.name), 'dedicated', 'windows-registry');
            }
        } catch (error) {
            log.warn('Windows registry GPU detection failed:', error);
        }

        try {
            const cimScript = "Get-CimInstance Win32_VideoController | Where-Object { $_.Name -notmatch 'Microsoft Basic|Remote Display|Virtual' } | Select-Object Name,AdapterRAM | ConvertTo-Json -Compress";
            const { stdout } = await execFileAsync(
                'powershell.exe',
                ['-NoProfile', '-NonInteractive', '-Command', cimScript],
                { timeout: 5000, windowsHide: true }
            );
            const parsed = stdout.trim() ? JSON.parse(stdout.trim()) : [];
            const rows = Array.isArray(parsed) ? parsed : [parsed];
            const best = rows
                .map((row: { Name?: unknown; AdapterRAM?: unknown }) => ({ name: String(row?.Name || '').trim(), memoryBytes: Number(row?.AdapterRAM || 0) }))
                .filter((row: DetectedAdapter) => row.name)
                .sort((a: DetectedAdapter, b: DetectedAdapter) => b.memoryBytes - a.memoryBytes)[0];
            if (best) {
                const vramGB = best.memoryBytes > 0 ? toGiB(best.memoryBytes) : 0;
                return this.createInfo(best.name, vramGB, /nvidia/i.test(best.name), vramGB > 0 ? 'dedicated' : 'unknown', 'windows-cim');
            }
        } catch (error) {
            log.warn('Windows CIM GPU detection failed:', error);
        }

        return this.unknownGpu();
    }

    private static async detectMacGpu(): Promise<GPUInfo> {
        try {
            const [{ stdout: hardwareJson }, { stdout: memoryText }] = await Promise.all([
                execFileAsync('system_profiler', ['SPHardwareDataType', '-json'], { timeout: 7000 }),
                execFileAsync('sysctl', ['-n', 'hw.memsize'], { timeout: 3000 }),
            ]);
            const hardware = JSON.parse(hardwareJson);
            const item = hardware?.SPHardwareDataType?.[0] || {};
            const chipName = String(item.chip_type || item.cpu_type || '').trim();
            const unifiedBytes = Number(memoryText.trim() || 0);
            if (/Apple\s+M/i.test(chipName) || process.arch === 'arm64') {
                const vramGB = unifiedBytes > 0 ? toGiB(unifiedBytes) : 0;
                return this.createInfo(chipName || 'Apple Silicon', vramGB, false, 'unified', 'system-memory');
            }
        } catch (error) {
            log.warn('Apple Silicon detection failed:', error);
        }

        try {
            const { stdout } = await execFileAsync('system_profiler', ['SPDisplaysDataType', '-json'], { timeout: 7000 });
            const displays = JSON.parse(stdout)?.SPDisplaysDataType || [];
            const adapters: DetectedAdapter[] = displays.map((item: {
                _spdisplays_vram?: unknown;
                _spdisplays_vram_shared?: unknown;
                spdisplays_vram?: unknown;
                sppci_model?: unknown;
                _name?: unknown;
            }) => {
                const memoryText = String(
                    item?._spdisplays_vram ||
                    item?._spdisplays_vram_shared ||
                    item?.spdisplays_vram ||
                    ''
                );
                return {
                    name: String(item?.sppci_model || item?._name || 'Mac GPU'),
                    memoryBytes: parseMemoryText(memoryText),
                };
            });
            const best = adapters.sort((a, b) => b.memoryBytes - a.memoryBytes)[0];
            if (best) {
                const vramGB = best.memoryBytes > 0 ? toGiB(best.memoryBytes) : 0;
                return this.createInfo(best.name, vramGB, /nvidia/i.test(best.name), vramGB > 0 ? 'dedicated' : 'shared', 'macos-system-profiler');
            }
        } catch (error) {
            log.warn('macOS display detection failed:', error);
        }

        return this.unknownGpu();
    }

    private static async detectLinuxGpu(): Promise<GPUInfo> {
        return (await this.detectNvidia()) || this.unknownGpu();
    }

    private static async detectNvidia(): Promise<GPUInfo | null> {
        try {
            const { stdout } = await execFileAsync(
                'nvidia-smi',
                ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'],
                { timeout: 5000, windowsHide: true }
            );
            const adapters = stdout
                .trim()
                .split(/\r?\n/)
                .map(line => {
                    const separator = line.lastIndexOf(',');
                    if (separator < 0) return null;
                    const name = line.slice(0, separator).trim();
                    const memoryMiB = Number(line.slice(separator + 1).trim());
                    return name && Number.isFinite(memoryMiB)
                        ? { name, memoryBytes: memoryMiB * 1024 ** 2 }
                        : null;
                })
                .filter((adapter): adapter is DetectedAdapter => adapter !== null)
                .sort((a, b) => b.memoryBytes - a.memoryBytes);
            const best = adapters[0];
            if (!best) return null;
            return this.createInfo(best.name, toGiB(best.memoryBytes), true, 'dedicated', 'nvidia-smi');
        } catch {
            return null;
        }
    }

    private static createInfo(
        name: string,
        vramGB: number,
        isNvidia: boolean,
        memoryType: GPUInfo['memoryType'],
        source: GPUInfo['source']
    ): GPUInfo {
        return {
            name,
            vramGB,
            isNvidia,
            tier: this.calculateTier(vramGB, name),
            memoryType,
            source,
            platform: process.platform,
        };
    }

    private static unknownGpu(): GPUInfo {
        return this.createInfo('GPU memory unavailable', 0, false, 'unknown', 'unknown');
    }

    private static calculateTier(vramGB: number, name?: string): 'low' | 'medium' | 'high' {
        if (!name) {
            if (vramGB >= 16) return 'high';
            if (vramGB >= 8) return 'medium';
            return 'low';
        }

        const lowerName = name.toLowerCase();

        // Match high-end chips (x80, x90, Titans, xx70 Ti, Pro/Max/Ultra Apples)
        if (
            /(4090|4080|4070 ti|3090|3080|3080 ti|5090|5080|5070|rtx a[4-6]000|a100|h100|rx 7900|rx 7800|rx 6900|rx 6800|m[1-4] (pro|max|ultra))/i.test(lowerName)
        ) {
            return 'high';
        }

        // Match mid-range chips (x60, x70, etc.)
        if (
            /(4070|4060|4050|3070|3060|2080|2070|2060|1080|rx 7700|rx 7600|rx 6700|rx 6600|m[1-4]|apple m)/i.test(lowerName) ||
            vramGB >= 12
        ) {
            return 'medium';
        }

        if (vramGB >= 8) return 'medium';
        return 'low';
    }
}
