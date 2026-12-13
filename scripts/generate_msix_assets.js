const fs = require('node:fs');
const path = require('node:path');
const { createCanvas, loadImage } = require('@napi-rs/canvas');

const ROOT = path.resolve(__dirname, '..');
const SOURCE_ICON = path.join(ROOT, 'assets', 'icons', 'mac', 'icon.png');
const OUTPUT_DIR = path.join(ROOT, 'assets', 'appx');

const MSIX_ASSETS = [
    { filename: 'StoreLogo.png', width: 50, height: 50, background: null },
    { filename: 'Square44x44Logo.png', width: 44, height: 44, background: null },
    { filename: 'Square150x150Logo.png', width: 150, height: 150, background: null },
    { filename: 'Wide310x150Logo.png', width: 310, height: 150, background: '#020205' },
];

async function generateAssets() {
    if (!fs.existsSync(SOURCE_ICON)) {
        throw new Error(`Source icon not found: ${SOURCE_ICON}`);
    }

    fs.mkdirSync(OUTPUT_DIR, { recursive: true });
    const icon = await loadImage(SOURCE_ICON);

    for (const spec of MSIX_ASSETS) {
        const canvas = createCanvas(spec.width, spec.height);
        const ctx = canvas.getContext('2d');

        if (spec.background) {
            ctx.fillStyle = spec.background;
            ctx.fillRect(0, 0, spec.width, spec.height);
            const padding = Math.round(spec.height * 0.14);
            const drawSize = spec.height - padding * 2;
            const drawX = Math.round((spec.width - drawSize) / 2);
            const drawY = Math.round((spec.height - drawSize) / 2);
            ctx.drawImage(icon, drawX, drawY, drawSize, drawSize);
        } else {
            ctx.drawImage(icon, 0, 0, spec.width, spec.height);
        }

        const outPath = path.join(OUTPUT_DIR, spec.filename);
        fs.writeFileSync(outPath, canvas.toBuffer('image/png'));
        console.log(`[msix-assets] Wrote ${spec.filename} (${spec.width}x${spec.height})`);
    }
}

if (require.main === module) {
    generateAssets().catch((err) => {
        console.error('[msix-assets] Failed:', err instanceof Error ? err.message : err);
        process.exit(1);
    });
}

module.exports = {
    MSIX_ASSETS,
    generateAssets,
};
