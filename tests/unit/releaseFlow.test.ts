import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const projectRoot = path.resolve(__dirname, '..', '..');
const readRepoFile = (...parts: string[]) => fs.readFileSync(path.join(projectRoot, ...parts), 'utf8');

describe('public website download and automated release flow', () => {
  it('points docs/index.html directly to the permanent latest .exe release and keeps copy accurate', () => {
    const html = readRepoFile('docs', 'index.html');
    expect(html).toContain('https://github.com/lazylabsai/Ghost_Writer/releases/latest/download/Ghost.Writer.Setup.exe');
    expect(html).toContain('https://raw.githubusercontent.com/lazylabsai/Ghost_Writer/main/install.ps1');
    expect(html).toContain('local LLMs');
    expect(html).not.toContain('href="https://github.com/lazylabsai/Ghost_Writer/releases"');
    expect(html).not.toContain('All Releases');
    expect(html.toLowerCase()).not.toContain('ollama');
    expect(html.toLowerCase()).not.toContain('no account required');
    expect(html.toLowerCase()).not.toContain('4-digit pin');
  });

  it('installs the packaged Windows .exe via install.ps1 with SHA-256 verification and zero Node/Git prerequisites', () => {
    const ps1 = readRepoFile('install.ps1');
    expect(ps1).toContain('https://github.com/$RepoOwner/$RepoName/releases/latest/download/$InstallerName');
    expect(ps1).toContain('Get-FileHash');
    expect(ps1).toContain('checksums.txt');
    expect(ps1).not.toMatch(/git\s+clone/i);
    expect(ps1).not.toMatch(/npm\s+install/i);
    expect(ps1).not.toMatch(/npm\s+start/i);
  });

  it('publishes both versioned and stable .exe assets automatically on v* tag pushes', () => {
    const workflow = readRepoFile('.github', 'workflows', 'release.yml');
    const collectScript = readRepoFile('scripts', 'collect_release_artifacts.js');

    expect(workflow).toContain('- "v*"');
    expect(workflow).toContain('CSC_IDENTITY_AUTO_DISCOVERY=false');
    expect(workflow).toContain('node scripts/check_packaged_app.js');
    expect(workflow).toContain('node scripts/collect_release_artifacts.js');
    expect(workflow).toContain('"latest.yml"');
    expect(workflow).toContain('Get-ChildItem artifacts -Filter "*.exe"');
    expect(workflow).toContain('--latest');
    expect(workflow).toContain('config/launch-config.json');
    expect(workflow.indexOf('node scripts/check_packaged_app.js')).toBeLessThan(
      workflow.indexOf('node scripts/collect_release_artifacts.js')
    );

    expect(collectScript).toContain('launchConfig.release.windowsInstallerName');
    expect(collectScript).toContain('getLatestDownloadUrl');
  });

  it('pins Rust 1.93.1, pre-creates ort-sys nested build dirs, and uses pinned napi CLI across all Windows workflows', () => {
    const ciWorkflow = readRepoFile('.github', 'workflows', 'ci.yml');
    const releaseWorkflow = readRepoFile('.github', 'workflows', 'release.yml');
    const storeWorkflow = readRepoFile('.github', 'workflows', 'microsoft-store.yml');

    for (const wf of [ciWorkflow, releaseWorkflow, storeWorkflow]) {
      expect(wf).toContain('toolchain: "1.93.1"');
      expect(wf).toContain('target\\x86_64-pc-windows-msvc\\debug\\build\\examples');
      expect(wf).toContain('target\\x86_64-pc-windows-msvc\\release\\build\\examples');
      expect(wf).toContain('..\\..\\node_modules\\.bin\\napi.cmd');
      expect(wf).not.toContain('npx @napi-rs/cli');
      expect(wf.indexOf('target\\x86_64-pc-windows-msvc\\debug\\build\\examples')).toBeLessThan(
        wf.indexOf('cargo check --locked --target x86_64-pc-windows-msvc')
      );
    }
  });
});
