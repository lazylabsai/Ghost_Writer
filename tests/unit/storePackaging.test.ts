import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    buildElectronBuilderStoreArgs,
    resolveStoreConfig,
    TEST_PREVIEW_CONFIG,
} from '../../scripts/build_msix_store.js';

const ROOT = path.resolve(__dirname, '../..');

function readPngDimensions(filePath: string): { width: number; height: number } {
    const buffer = fs.readFileSync(filePath);
    // PNG signature (8 bytes) + IHDR length/type (8 bytes) => width at offset 16, height at offset 20
    expect(buffer.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    return {
        width: buffer.readUInt32BE(16),
        height: buffer.readUInt32BE(20),
    };
}

describe('Microsoft Store MSIX packaging readiness', () => {
    it('provides all four mandatory Store logos with exact Partner Center pixel dimensions', () => {
        const expectedSizes: Record<string, { width: number; height: number }> = {
            'StoreLogo.png': { width: 50, height: 50 },
            'Square44x44Logo.png': { width: 44, height: 44 },
            'Square150x150Logo.png': { width: 150, height: 150 },
            'Wide310x150Logo.png': { width: 310, height: 150 },
        };

        for (const [filename, expected] of Object.entries(expectedSizes)) {
            const fullPath = path.join(ROOT, 'assets', 'appx', filename);
            expect(fs.existsSync(fullPath)).toBe(true);
            expect(readPngDimensions(fullPath)).toEqual(expected);
        }
    });

    it('resolves Store identity config safely and validates CN= publisher prefix', () => {
        expect(() =>
            resolveStoreConfig({
                env: {},
                configFile: path.join(ROOT, 'config', 'nonexistent-ms-store.json'),
                allowTestIdentity: false,
            })
        ).toThrow(/Missing Microsoft Store identity/);

        const preview = resolveStoreConfig({
            env: {},
            configFile: path.join(ROOT, 'config', 'nonexistent-ms-store.json'),
            allowTestIdentity: true,
        });
        expect(preview.isPreviewIdentity).toBe(true);
        expect(preview.identityName).toBe(TEST_PREVIEW_CONFIG.identityName);

        expect(() =>
            resolveStoreConfig({
                env: {
                    MS_STORE_IDENTITY_NAME: 'LaZyLabs.GhostWriter',
                    MS_STORE_PUBLISHER: 'INVALID-NO-CN',
                },
                configFile: '',
            })
        ).toThrow(/CN=/);

        const resolved = resolveStoreConfig({
            env: {
                MS_STORE_IDENTITY_NAME: 'LaZyLabs.GhostWriter',
                MS_STORE_PUBLISHER: 'CN=12345678-ABCD-1234-ABCD-1234567890AB',
                MS_STORE_PUBLISHER_DISPLAY_NAME: 'LaZy Labs',
            },
            configFile: '',
        });

        const args = buildElectronBuilderStoreArgs(resolved);
        expect(args).toContain('appx');
        expect(args).toContain('-c.appx.identityName=LaZyLabs.GhostWriter');
        expect(args).toContain('-c.appx.publisher=CN=12345678-ABCD-1234-ABCD-1234567890AB');
        expect(args).toContain('-c.appx.electronUpdaterAware=false');
        expect(args).toContain('-c.win.artifactName=Ghost.Writer.Store.${version}.${ext}');
    });

    it('disables GitHub electron-updater when running as a Windows Store package', () => {
        const mainTs = fs.readFileSync(path.join(ROOT, 'electron', 'main.ts'), 'utf8');
        expect(mainTs).toContain('isWindowsStoreBuild()');
        expect(mainTs).toContain('windowsStore');
        expect(mainTs).toContain('skipping GitHub auto-updater');
    });
});
