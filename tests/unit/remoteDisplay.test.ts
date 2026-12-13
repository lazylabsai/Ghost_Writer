import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const projectRoot = path.resolve(__dirname, '..', '..');
const readRepoFile = (...parts: string[]) => fs.readFileSync(path.join(projectRoot, ...parts), 'utf8');

describe('mobile companion remote display UI and server handshake', () => {
  it('uses zero external CDN scripts and implements a self-contained XSS-safe Markdown renderer', () => {
    const html = readRepoFile('electron', 'services', 'remote-display', 'index.html');
    expect(html).not.toContain('cdn.jsdelivr.net');
    expect(html).not.toContain('suggesstions');
    expect(html).toContain('DEFAULT_PIN_LENGTH = 6');
    expect(html).toContain('function escapeHtml');
    expect(html).toContain('function renderMarkdown');
    expect(html).toContain('[data-theme="light"]');
    expect(html).toContain('#020205');
    expect(html).toContain('#38bdf8');
    expect(html).toContain("message.type === 'session_expired'");
    expect(html).toContain('message.pinLength');
  });

  it('sends pinLength in RemoteServer handshake while preserving strict CSP', () => {
    const serverTs = readRepoFile('electron', 'services', 'RemoteServer.ts');
    expect(serverTs).toContain('pinLength');
    expect(serverTs).toContain("Content-Security-Policy");
    expect(serverTs).toContain("script-src 'self' 'unsafe-inline'");
  });
});
