const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'docs', 'images');
const LOGO_PATH = path.join(ROOT, 'assets', 'icons', 'mac', 'icon.iconset', 'icon_128x128.png');

function loadLogoDataUri() {
    const buffer = fs.readFileSync(LOGO_PATH);
    return `data:image/png;base64,${buffer.toString('base64')}`;
}

const SHARED_BASE_CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1440px;
    height: 860px;
    overflow: hidden;
    font-family: 'Segoe UI', 'Inter', -apple-system, sans-serif;
    background: #060608;
    color: #f4f4f6;
    -webkit-font-smoothing: antialiased;
    position: relative;
  }
  .mono { font-family: ui-monospace, 'Cascadia Code', Consolas, monospace; }
`;

function svgIcon(pathD, size = 14, stroke = 'currentColor') {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${pathD}</svg>`;
}

const ICONS = {
    search: svgIcon('<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>', 13, '#71717a'),
    gear: svgIcon('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>', 14, '#a1a1aa'),
    eye: svgIcon('<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>', 12, '#09090b'),
    ghost: svgIcon('<path d="M9 10h.01"/><path d="M15 10h.01"/><path d="M12 2a8 8 0 0 0-8 8v12l3-3 2.5 2.5L12 19l2.5 2.5L17 19l3 3V10a8 8 0 0 0-8-8z"/>', 12, '#a1a1aa'),
    refresh: svgIcon('<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>', 14, '#a1a1aa'),
    grid: svgIcon('<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>', 13, '#ffffff'),
    users: svgIcon('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>', 13, 'currentColor'),
    user: svgIcon('<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>', 13, 'currentColor'),
    briefcase: svgIcon('<rect width="20" height="14" x="2" y="7" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>', 18, 'currentColor'),
    mic: svgIcon('<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/>', 13, 'currentColor'),
    sparkles: svgIcon('<path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/>', 13, 'currentColor'),
    camera: svgIcon('<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>', 14, '#a1a1aa'),
    notes: svgIcon('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" x2="8" y1="13" y2="13"/><line x1="16" x2="8" y1="17" y2="17"/>', 12, 'currentColor'),
    shield: svgIcon('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10"/>', 13, '#10b981'),
    globe: svgIcon('<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>', 14, '#71717a'),
    monitor: svgIcon('<rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/>', 14, 'currentColor'),
    cpu: svgIcon('<rect width="16" height="16" x="4" y="4" rx="2"/><rect width="6" height="6" x="9" y="9" rx="1"/>', 14, 'currentColor'),
    sliders: svgIcon('<line x1="4" x2="4" y1="21" y2="14"/><line x1="4" x2="4" y1="10" y2="3"/><line x1="12" x2="12" y1="21" y2="12"/><line x1="12" x2="12" y1="8" y2="3"/><line x1="20" x2="20" y1="21" y2="16"/><line x1="20" x2="20" y1="12" y2="3"/>', 13, '#a1a1aa'),
};

function buildOverlayWindowHtml(logoUri) {
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  ${SHARED_BASE_CSS}
  body {
    background:
      radial-gradient(circle at 18% 20%, rgba(59, 130, 246, 0.14), transparent 46%),
      radial-gradient(circle at 84% 24%, rgba(16, 185, 129, 0.11), transparent 46%),
      #040406;
  }

  /* Subtle dark desktop meeting backdrop */
  .call-backdrop {
    position: absolute;
    top: 32px;
    left: 36px;
    width: 1010px;
    height: 796px;
    border-radius: 16px;
    background: #08090c;
    border: 1px solid rgba(255, 255, 255, 0.08);
    overflow: hidden;
    box-shadow: 0 32px 90px rgba(0, 0, 0, 0.85);
  }
  .call-topbar {
    height: 44px;
    background: #0d0e13;
    border-bottom: 1px solid rgba(255, 255, 255, 0.07);
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 18px;
    font-size: 12px;
    color: #9ca3af;
  }
  .call-title {
    display: flex;
    align-items: center;
    gap: 10px;
    font-weight: 600;
    color: #e4e4e7;
  }
  .live-dot {
    width: 8px;
    height: 8px;
    border-radius: 999px;
    background: #10b981;
    box-shadow: 0 0 8px rgba(16, 185, 129, 0.8);
  }
  .call-grid {
    padding: 18px;
    display: grid;
    grid-template-columns: 1fr 1fr;
    grid-template-rows: 1fr 1fr;
    gap: 14px;
    height: 696px;
    opacity: 0.42;
  }
  .tile {
    border-radius: 12px;
    background: #101218;
    border: 1px solid rgba(255, 255, 255, 0.06);
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .tile.speaking {
    border-color: rgba(59, 130, 246, 0.45);
  }
  .avatar {
    width: 68px;
    height: 68px;
    border-radius: 999px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 20px;
    font-weight: 700;
    color: #e4e4e7;
    background: #18181b;
    border: 1px solid rgba(255, 255, 255, 0.12);
  }
  .tile-name {
    position: absolute;
    left: 12px;
    bottom: 10px;
    font-size: 11px;
    padding: 3px 9px;
    border-radius: 6px;
    background: rgba(0, 0, 0, 0.7);
    color: #d4d4d8;
  }
  .call-dock {
    height: 56px;
    border-top: 1px solid rgba(255, 255, 255, 0.06);
    background: #0a0b0f;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
  }
  .dock-btn {
    padding: 7px 14px;
    border-radius: 8px;
    background: #16161b;
    border: 1px solid rgba(255, 255, 255, 0.08);
    color: #a1a1aa;
    font-size: 11px;
    font-weight: 600;
  }
  .dock-btn.leave {
    background: rgba(239, 68, 68, 0.18);
    border-color: rgba(239, 68, 68, 0.35);
    color: #fca5a5;
  }

  /* Authentic pitch-black Ghost Writer Overlay matching the real desktop app */
  .gw-pill-wrap {
    position: absolute;
    top: 86px;
    left: 540px;
    transform: translateX(-50%);
    z-index: 20;
    display: flex;
    flex-direction: column;
    align-items: center;
    width: 930px;
  }
  .gw-top-pill {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    padding: 7px 14px;
    border-radius: 999px;
    background: rgba(14, 14, 17, 0.94);
    backdrop-filter: blur(22px);
    border: 1px solid rgba(255, 255, 255, 0.14);
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.75);
    margin-bottom: 10px;
    font-size: 12px;
    font-weight: 600;
    color: #e4e4e7;
  }
  .gw-top-pill img {
    width: 18px;
    height: 18px;
    border-radius: 5px;
  }
  .gw-overlay-card {
    width: 100%;
    border-radius: 18px;
    background: rgba(10, 10, 13, 0.93);
    backdrop-filter: blur(28px);
    border: 1px solid rgba(255, 255, 255, 0.13);
    box-shadow: 0 28px 90px rgba(0, 0, 0, 0.88);
    overflow: hidden;
  }
  .gw-split {
    display: grid;
    grid-template-columns: 330px 1fr;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  }
  .gw-left-pane {
    padding: 16px 18px;
    border-right: 1px solid rgba(255, 255, 255, 0.08);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .pane-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.14em;
    color: #a1a1aa;
    text-transform: uppercase;
  }
  .blue-dot {
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: #60a5fa;
    display: inline-block;
    margin-right: 6px;
  }
  .tx-bubble {
    padding: 10px 12px;
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.035);
    border: 1px solid rgba(255, 255, 255, 0.07);
    font-size: 12px;
    line-height: 1.48;
    color: #d4d4d8;
  }
  .tx-bubble.user {
    background: rgba(59, 130, 246, 0.08);
    border-color: rgba(59, 130, 246, 0.24);
  }
  .tx-meta {
    display: flex;
    justify-content: space-between;
    font-size: 10px;
    font-weight: 700;
    color: #71717a;
    margin-bottom: 4px;
    letter-spacing: 0.05em;
  }
  .tx-bubble.user .tx-meta { color: #60a5fa; }

  .gw-right-pane {
    padding: 16px 20px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .ans-box {
    background: rgba(255, 255, 255, 0.03);
    border: 1px solid rgba(255, 255, 255, 0.09);
    border-radius: 12px;
    padding: 15px 16px;
  }
  .ans-title {
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.14em;
    color: #10b981;
    margin-bottom: 8px;
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .ans-text {
    font-size: 13.5px;
    line-height: 1.56;
    color: #f4f4f5;
  }
  .ans-bullets {
    margin-top: 9px;
    padding-left: 16px;
    display: flex;
    flex-direction: column;
    gap: 5px;
    font-size: 12.5px;
    color: #d4d4d8;
    line-height: 1.48;
  }
  .ans-bullets b { color: #ffffff; }
  .rag-chips {
    display: flex;
    gap: 8px;
    margin-top: 10px;
  }
  .rag-chip {
    font-size: 10px;
    font-weight: 600;
    color: #34d399;
    background: rgba(16, 185, 129, 0.1);
    border: 1px solid rgba(16, 185, 129, 0.28);
    border-radius: 6px;
    padding: 3px 8px;
  }

  .notes-strip {
    margin: 12px 16px 0;
    padding: 9px 14px;
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.025);
    border: 1px solid rgba(255, 255, 255, 0.08);
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 11.5px;
    color: #a1a1aa;
  }

  .action-pills {
    padding: 12px 16px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    flex-wrap: nowrap;
  }
  .action-pill {
    padding: 6px 13px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(255, 255, 255, 0.11);
    font-size: 11.5px;
    font-weight: 500;
    color: #e4e4e7;
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .action-pill.active {
    background: rgba(59, 130, 246, 0.15);
    border-color: rgba(59, 130, 246, 0.38);
    color: #93c5fd;
  }

  .prompt-bar {
    margin: 0 16px 12px;
    padding: 10px 14px;
    border-radius: 12px;
    background: rgba(255, 255, 255, 0.045);
    border: 1px solid rgba(255, 255, 255, 0.1);
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 12.5px;
    color: #71717a;
  }
  .kbd {
    padding: 2px 6px;
    border-radius: 5px;
    background: rgba(255, 255, 255, 0.08);
    border: 1px solid rgba(255, 255, 255, 0.14);
    color: #d4d4d8;
    font-size: 11px;
    margin: 0 2px;
  }
  .overlay-footer {
    padding: 0 16px 14px;
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .model-pill {
    padding: 6px 12px;
    border-radius: 8px;
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(255, 255, 255, 0.12);
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.05em;
    color: #e4e4e7;
  }

  /* Companion Phone Mockup on Right */
  .phone-frame {
    position: absolute;
    top: 44px;
    right: 34px;
    width: 344px;
    height: 772px;
    border-radius: 44px;
    background: #030305;
    border: 3px solid rgba(255, 255, 255, 0.16);
    box-shadow: 0 36px 90px rgba(0, 0, 0, 0.92);
    padding: 14px;
    display: flex;
    flex-direction: column;
    z-index: 25;
  }
  .phone-screen {
    flex: 1;
    border-radius: 32px;
    background: #08090c;
    border: 1px solid rgba(255, 255, 255, 0.07);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .phone-notch {
    width: 96px;
    height: 22px;
    border-radius: 999px;
    background: #000000;
    margin: 10px auto 6px;
    border: 1px solid rgba(255, 255, 255, 0.08);
  }
  .phone-head {
    padding: 10px 16px 12px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.07);
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .phone-brand {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    font-weight: 700;
    color: #ffffff;
  }
  .phone-card {
    margin: 14px 14px 0;
    padding: 14px;
    border-radius: 14px;
    background: rgba(255, 255, 255, 0.035);
    border: 1px solid rgba(255, 255, 255, 0.09);
  }
  .phone-footer {
    margin-top: auto;
    padding: 12px 16px;
    border-top: 1px solid rgba(255, 255, 255, 0.06);
    display: flex;
    justify-content: space-between;
    font-size: 11px;
    color: #71717a;
  }
</style>
</head>
<body>
  <div class="call-backdrop">
    <div class="call-topbar">
      <div class="call-title">
        <span class="live-dot"></span>
        Distributed Cache Architecture Review
      </div>
      <div style="font-size:11px; color:#71717a;">1080p · Audio Active</div>
    </div>
    <div class="call-grid">
      <div class="tile speaking">
        <div class="avatar" style="background:rgba(59,130,246,0.16); border-color:rgba(59,130,246,0.35);">AR</div>
        <div class="tile-name">Alex Rivera · Staff Eng</div>
      </div>
      <div class="tile">
        <div class="avatar">MC</div>
        <div class="tile-name">Maya Chen · SRE Lead</div>
      </div>
      <div class="tile">
        <div class="avatar">DL</div>
        <div class="tile-name">David Lin · Platform</div>
      </div>
      <div class="tile">
        <div class="avatar" style="background:rgba(16,185,129,0.14); border-color:rgba(16,185,129,0.35);">YOU</div>
        <div class="tile-name">You (Mic + Loopback)</div>
      </div>
    </div>
    <div class="call-dock">
      <div class="dock-btn">Mic On</div>
      <div class="dock-btn">Share Screen</div>
      <div class="dock-btn">Participants (4)</div>
      <div class="dock-btn leave">Leave</div>
    </div>
  </div>

  <div class="gw-pill-wrap">
    <div class="gw-top-pill">
      <img src="${logoUri}" alt="Ghost Writer" />
      <span>^ Hide</span>
      <span style="color:#52525b;">|</span>
      <span style="color:#a1a1aa;">—</span>
      <span style="color:#a1a1aa;">×</span>
    </div>

    <div class="gw-overlay-card">
      <div class="gw-split">
        <div class="gw-left-pane">
          <div class="pane-header">
            <span><span class="blue-dot"></span>LIVE TRANSCRIPT</span>
            <span style="color:#10b981;">LOCAL STT</span>
          </div>
          <div class="tx-bubble">
            <div class="tx-meta"><span>ALEX RIVERA</span><span>10:14 AM</span></div>
            Did we settle the Redis cluster sharding key and who owns the Friday cache cutover?
          </div>
          <div class="tx-bubble user">
            <div class="tx-meta"><span>YOU</span><span>10:14 AM</span></div>
            Let me pull up our decisions from last Tuesday's platform sync.
          </div>
          <div class="tx-bubble">
            <div class="tx-meta"><span>MAYA CHEN</span><span>10:15 AM</span></div>
            Also need to confirm the p99 latency budget stays under 18ms.
          </div>
        </div>

        <div class="gw-right-pane">
          <div class="pane-header">
            <span style="color:#d4d4d8;">LIVE ANSWER &amp; MEMORY RECALL</span>
            <span class="mono" style="color:#71717a;">Press Ctrl+B to hide · Ctrl+J to refresh</span>
          </div>
          <div class="ans-box">
            <div class="ans-title">
              <span>GROUNDED DRAFT</span>
              <span style="color:#71717a; font-weight:600;">220ms · Cross-Meeting RAG</span>
            </div>
            <div class="ans-text">
              In last week's <b>Cache Sharding Sync</b>, we finalized consistent hashing on <b>tenant_id</b> and locked the p99 read latency target at <b>18ms</b>.
            </div>
            <ul class="ans-bullets">
              <li><b>Cutover Owner:</b> Maya Chen owns Friday's staged canary rollout and rollback triggers.</li>
              <li><b>Memory Policy:</b> Max 64 GB per shard with LFU eviction enabled in staging.</li>
            </ul>
            <div class="rag-chips">
              <span class="rag-chip">Past Meeting: Platform Sync (Dec 8)</span>
              <span class="rag-chip">Doc: cache-runbook.md</span>
            </div>
          </div>
        </div>
      </div>

      <div class="notes-strip">
        <span><strong style="color:#e4e4e7;">My Notes:</strong> Confirm 18ms p99 alert threshold · Share canary dashboard link with Maya</span>
        <span style="color:#10b981; font-weight:600;">Template: Tech Review</span>
      </div>

      <div class="action-pills">
        <span class="action-pill active">What to answer?</span>
        <span class="action-pill">Shorten</span>
        <span class="action-pill">Recap</span>
        <span class="action-pill">Follow Up Question</span>
        <span class="action-pill">${ICONS.notes} My Notes</span>
        <span class="action-pill">${ICONS.mic} Voice Prompt</span>
      </div>

      <div class="prompt-bar">
        <span>Ask anything, or <span class="kbd">Ctrl</span> + <span class="kbd">H</span> for screenshot</span>
        <span>${ICONS.camera}</span>
      </div>

      <div class="overlay-footer">
        <div class="model-pill">LOCAL LLM ▾</div>
        <span>${ICONS.sliders}</span>
      </div>
    </div>
  </div>

  <div class="phone-frame">
    <div class="phone-screen">
      <div class="phone-notch"></div>
      <div class="phone-head">
        <div class="phone-brand">
          <span class="live-dot"></span>
          Ghost Writer
        </div>
        <span style="font-size:10px; color:#71717a; border:1px solid rgba(255,255,255,0.1); padding:3px 8px; border-radius:999px;">PIN Paired</span>
      </div>

      <div class="phone-card" style="border-color: rgba(16,185,129,0.3); background: rgba(16,185,129,0.06);">
        <div style="display:flex; justify-content:space-between; font-size:10px; font-weight:700; color:#34d399; margin-bottom:8px;">
          <span>LIVE ANSWER</span>
          <span>Copy</span>
        </div>
        <div style="font-size:13px; line-height:1.55; color:#f4f4f5;">
          We finalized consistent hashing on <b>tenant_id</b> with an <b>18ms</b> p99 target. <b>Maya Chen</b> owns Friday's canary cutover.
        </div>
      </div>

      <div class="phone-card">
        <div style="font-size:10px; font-weight:700; letter-spacing:0.12em; color:#60a5fa; margin-bottom:6px;">LIVE QUESTION</div>
        <div style="font-size:12px; line-height:1.5; color:#d4d4d8;">
          "Did we settle the Redis sharding key and who owns Friday's cache cutover?"
        </div>
      </div>

      <div class="phone-card">
        <div style="font-size:10px; font-weight:700; letter-spacing:0.12em; color:#71717a; margin-bottom:6px;">COMPANION DISPLAY</div>
        <div style="font-size:11.5px; line-height:1.45; color:#a1a1aa;">
          Local Wi-Fi · 6-digit PIN verified · Zero cloud sync
        </div>
      </div>

      <div class="phone-footer">
        <span>10.0.0.60:4004</span>
        <span style="color:#10b981;">Connected</span>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function buildLauncherMockupHtml(logoUri) {
    const sessions = [
        {
            dateGroup: 'Thu, Dec 10',
            title: 'Distributed Cache Architecture Review',
            kind: 'meeting',
            summary: 'Aligned on Redis cluster sharding by tenant_id, 18ms p99 latency targets, and Friday canary migration milestones...',
            time: '4:15 PM',
            duration: '28:00',
        },
        {
            dateGroup: 'Tue, Dec 8',
            title: 'Senior Systems Design Interview',
            kind: 'interview',
            summary: 'Technical architecture walkthrough covering multi-region rate limiting, idempotency keys, and active-active failover...',
            time: '11:00 AM',
            duration: '45:00',
        },
        {
            dateGroup: 'Fri, Dec 4',
            title: 'Q2 Product & API Roadmap Sync',
            kind: 'meeting',
            summary: 'Reviewed webhook cursor pagination timelines, client SDK deprecation dates, and automated integration test ownership...',
            time: '2:30 PM',
            duration: '19:00',
        },
        {
            dateGroup: 'Mon, Dec 1',
            title: 'Backend Latency Postmortem',
            kind: 'meeting',
            summary: 'Root-caused database pool exhaustion under burst traffic and assigned follow-up load test benchmarks for QA...',
            time: '9:45 AM',
            duration: '22:00',
        },
    ];

    const rowsHtml = sessions.map((s) => {
        const badge = s.kind === 'meeting'
            ? `<span style="display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:6px;background:rgba(59,130,246,0.14);color:#60a5fa;border:1px solid rgba(59,130,246,0.28);">${ICONS.users}</span>`
            : `<span style="display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:6px;background:rgba(16,185,129,0.14);color:#34d399;border:1px solid rgba(16,185,129,0.28);">${ICONS.user}</span>`;
        return `
          <div style="margin-bottom:20px;">
            <div style="font-size:13px;font-weight:500;color:#71717a;margin-bottom:9px;">${s.dateGroup}</div>
            <div style="display:flex;align-items:center;justify-content:space-between;padding:18px 22px;border-radius:14px;background:#09090c;border:1px solid rgba(255,255,255,0.09);">
              <div style="max-width:780px;">
                <div style="display:flex;align-items:center;gap:10px;margin-bottom:6px;">
                  <span style="font-size:15.5px;font-weight:700;color:#f4f4f5;">${s.title}</span>
                  ${badge}
                </div>
                <div style="font-size:13px;color:#71717a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${s.summary}</div>
              </div>
              <div style="text-align:right;display:flex;flex-direction:column;align-items:flex-end;gap:6px;">
                <span style="font-size:12px;font-weight:600;color:#d4d4d8;">${s.time}</span>
                <span style="font-size:11px;font-weight:600;color:#71717a;background:rgba(255,255,255,0.06);padding:3px 9px;border-radius:999px;">${s.duration}</span>
              </div>
            </div>
          </div>`;
    }).join('');

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  ${SHARED_BASE_CSS}
  .window-shell {
    width: 1440px;
    height: 860px;
    background: #040406;
    display: flex;
    flex-direction: column;
  }
  .titlebar {
    height: 58px;
    padding: 0 28px;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .nav-arrows {
    display: flex;
    gap: 16px;
    color: #52525b;
    font-size: 16px;
  }
  .search-pill {
    width: 390px;
    height: 36px;
    border-radius: 999px;
    background: #0d0d11;
    border: 1px solid rgba(255, 255, 255, 0.09);
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    font-size: 13px;
    color: #71717a;
  }
  .win-actions {
    display: flex;
    align-items: center;
    gap: 18px;
    color: #a1a1aa;
    font-size: 15px;
  }
  .container {
    width: 1020px;
    margin: 18px auto 0;
  }
  .hero-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 44px;
  }
  .brand-left {
    display: flex;
    align-items: center;
    gap: 16px;
  }
  .brand-logo {
    width: 48px;
    height: 48px;
    border-radius: 14px;
    background: #14161f;
    border: 1px solid rgba(255, 255, 255, 0.12);
    padding: 6px;
  }
  .mode-switch {
    display: inline-flex;
    align-items: center;
    padding: 4px;
    border-radius: 999px;
    background: #0b0b0e;
    border: 1px solid rgba(255, 255, 255, 0.12);
    gap: 4px;
  }
  .mode-pill {
    padding: 7px 14px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.08em;
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .mode-pill.active { background: #ffffff; color: #09090b; }
  .mode-pill.muted { color: #71717a; }
  .header-right {
    display: flex;
    align-items: center;
    gap: 18px;
  }
  .initiate-btn {
    padding: 12px 24px;
    border-radius: 12px;
    background: #ffffff;
    color: #09090b;
    font-size: 12px;
    font-weight: 800;
    letter-spacing: 0.14em;
    box-shadow: 0 0 28px rgba(255, 255, 255, 0.14);
  }
  .tabs-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 24px;
  }
  .tabs-center {
    display: flex;
    gap: 32px;
    margin: 0 auto;
  }
  .tab-item {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 11.5px;
    font-weight: 700;
    letter-spacing: 0.14em;
    color: #52525b;
    text-transform: uppercase;
  }
  .tab-item.active { color: #ffffff; }
</style>
</head>
<body>
  <div class="window-shell">
    <div class="titlebar">
      <div class="nav-arrows"><span>←</span><span>→</span></div>
      <div class="search-pill">${ICONS.search} <span>Search or ask anything...</span></div>
      <div class="win-actions">${ICONS.gear}<span>—</span><span>×</span></div>
    </div>

    <div class="container">
      <div class="hero-header">
        <div class="brand-left">
          <img class="brand-logo" src="${logoUri}" alt="Ghost Writer" />
          <div>
            <div style="font-size:21px;font-weight:700;letter-spacing:-0.02em;color:#ffffff;">Ghost Writer</div>
            <div style="font-size:11px;font-weight:600;letter-spacing:0.14em;color:#52525b;margin-top:2px;">PRODUCTION V1.2.0</div>
          </div>
        </div>

        <div class="mode-switch">
          <span class="mode-pill active">${ICONS.eye} VISIBLE</span>
          <span class="mode-pill muted">${ICONS.ghost} GHOST</span>
        </div>

        <div class="header-right">
          <span>${ICONS.refresh}</span>
          <div class="initiate-btn">▶ &nbsp;INITIATE</div>
        </div>
      </div>

      <div class="tabs-bar">
        <div style="width:90px;"></div>
        <div class="tabs-center">
          <div class="tab-item active">${ICONS.grid} ALL SESSIONS</div>
          <div class="tab-item">${ICONS.users} MEETINGS</div>
          <div class="tab-item">${ICONS.user} INTERVIEWS</div>
        </div>
        <div style="width:90px;text-align:right;font-size:11px;font-weight:700;letter-spacing:0.12em;color:#52525b;">18 RESULTS</div>
      </div>

      <div>${rowsHtml}</div>
    </div>
  </div>
</body>
</html>`;
}

function buildSessionModeMockupHtml(logoUri) {
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  ${SHARED_BASE_CSS}
  body { background: #040406; }
  .bg-blur {
    position: absolute;
    inset: 0;
    padding: 84px 210px;
    opacity: 0.16;
    filter: blur(5px);
  }
  .bg-card {
    height: 74px;
    border-radius: 14px;
    border: 1px solid rgba(255,255,255,0.12);
    background: #0d0d11;
    margin-bottom: 24px;
  }
  .modal {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: 820px;
    border-radius: 20px;
    background: #09090b;
    border: 1px solid rgba(255, 255, 255, 0.13);
    box-shadow: 0 40px 110px rgba(0, 0, 0, 0.94);
    padding: 32px;
  }
  .modal-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    margin-bottom: 24px;
  }
  .cards-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 18px;
    margin-bottom: 18px;
  }
  .mode-card {
    border-radius: 14px;
    padding: 22px;
    background: #0e0e12;
    border: 1px solid rgba(255, 255, 255, 0.09);
  }
  .mode-card.selected {
    background: rgba(16, 185, 129, 0.05);
    border: 1.5px solid #10b981;
    box-shadow: 0 0 36px rgba(16, 185, 129, 0.12);
  }
  .icon-box {
    width: 44px;
    height: 44px;
    border-radius: 12px;
    background: rgba(255, 255, 255, 0.06);
    color: #d4d4d8;
    display: flex;
    align-items: center;
    justify-content: center;
    margin-bottom: 16px;
  }
  .mode-card.selected .icon-box {
    background: #10b981;
    color: #052e16;
  }
  .ready-row {
    display: flex;
    justify-content: space-between;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.09em;
    color: #71717a;
    padding-top: 8px;
  }
  .ready-tag { color: #34d399; }
  .audio-strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 16px;
    border-radius: 12px;
    background: rgba(255, 255, 255, 0.03);
    border: 1px solid rgba(255, 255, 255, 0.08);
    margin-bottom: 16px;
  }
  .audio-opt {
    flex: 1;
    padding: 9px 12px;
    border-radius: 9px;
    border: 1px solid rgba(255, 255, 255, 0.08);
    font-size: 12px;
    color: #a1a1aa;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .audio-opt.active {
    background: rgba(16, 185, 129, 0.1);
    border-color: rgba(16, 185, 129, 0.35);
    color: #ecfdf5;
    font-weight: 600;
  }
  .status-banner {
    padding: 14px 18px;
    border-radius: 12px;
    background: rgba(16, 185, 129, 0.08);
    border: 1px solid rgba(16, 185, 129, 0.28);
    color: #6ee7b7;
    font-size: 13px;
    line-height: 1.5;
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 24px;
  }
  .modal-foot {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 18px;
  }
  .start-btn {
    padding: 12px 26px;
    border-radius: 12px;
    background: #10b981;
    color: #ffffff;
    font-size: 12.5px;
    font-weight: 800;
    letter-spacing: 0.1em;
    box-shadow: 0 8px 28px rgba(16, 185, 129, 0.28);
  }
</style>
</head>
<body>
  <div class="bg-blur">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:44px;">
      <div style="display:flex;align-items:center;gap:14px;">
        <img src="${logoUri}" style="width:44px;height:44px;" alt="" />
        <span style="font-size:20px;font-weight:700;">Ghost Writer</span>
      </div>
      <div style="width:130px;height:40px;border-radius:10px;background:#ffffff;"></div>
    </div>
    <div class="bg-card"></div>
    <div class="bg-card"></div>
    <div class="bg-card"></div>
    <div class="bg-card"></div>
  </div>

  <div class="modal">
    <div class="modal-head">
      <div>
        <div style="font-size:22px;font-weight:700;color:#ffffff;margin-bottom:4px;">Select Session Mode</div>
        <div style="font-size:13.5px;color:#71717a;">Ghost Writer works best when grounded in your context.</div>
      </div>
      <span style="font-size:20px;color:#71717a;">×</span>
    </div>

    <div class="cards-grid">
      <div class="mode-card">
        <div class="icon-box">${ICONS.briefcase}</div>
        <div style="font-size:17px;font-weight:700;color:#ffffff;margin-bottom:6px;">Interview Mode</div>
        <div style="font-size:12.5px;line-height:1.5;color:#71717a;margin-bottom:16px;">
          Optimized for job interviews. References your Resume and Job Description.
        </div>
        <div class="ready-row"><span>RESUME</span><span class="ready-tag">READY</span></div>
        <div class="ready-row"><span>JOB DESCRIPTION</span><span class="ready-tag">READY</span></div>
      </div>

      <div class="mode-card selected">
        <div class="icon-box">${ICONS.users}</div>
        <div style="font-size:17px;font-weight:700;color:#ffffff;margin-bottom:6px;">Meeting Mode</div>
        <div style="font-size:12.5px;line-height:1.5;color:#a1a1aa;margin-bottom:16px;">
          Collaborative teamwork. Uses Project Knowledge, Agenda, and Past Meeting Memory.
        </div>
        <div class="ready-row"><span>PROJECT CONTEXT</span><span class="ready-tag">READY</span></div>
        <div class="ready-row"><span>MEETING AGENDA</span><span class="ready-tag">READY</span></div>
      </div>
    </div>

    <div class="audio-strip">
      <div class="audio-opt active">${ICONS.monitor} Meeting on this PC (System + Mic)</div>
      <div class="audio-opt">${ICONS.mic} Room / External Device (Diarization)</div>
    </div>

    <div class="status-banner">
      <span>✓</span>
      <span>Perfect! You have all documents ready for this meeting. Ghost Writer will ground answers in your docs and past meeting memory.</span>
    </div>

    <div class="modal-foot">
      <span style="font-size:13px;font-weight:600;color:#a1a1aa;">Cancel</span>
      <div class="start-btn">START SESSION →</div>
    </div>
  </div>
</body>
</html>`;
}

function buildSettingsMockupHtml(logoUri) {
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  ${SHARED_BASE_CSS}
  body { background: #040406; padding: 36px 80px; }
  .settings-shell {
    width: 1280px;
    height: 788px;
    border-radius: 20px;
    background: #08080b;
    border: 1px solid rgba(255, 255, 255, 0.1);
    display: grid;
    grid-template-columns: 270px 1fr;
    overflow: hidden;
    box-shadow: 0 36px 96px rgba(0, 0, 0, 0.85);
  }
  .sidebar {
    background: #0b0b0e;
    border-right: 1px solid rgba(255, 255, 255, 0.08);
    padding: 24px 16px;
    display: flex;
    flex-direction: column;
  }
  .sb-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 8px 20px;
  }
  .sb-section {
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.14em;
    color: #52525b;
    padding: 14px 12px 6px;
    text-transform: uppercase;
  }
  .sb-item {
    padding: 10px 14px;
    border-radius: 10px;
    font-size: 11.5px;
    font-weight: 700;
    letter-spacing: 0.08em;
    color: #a1a1aa;
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 2px;
  }
  .sb-item.active {
    background: #ffffff;
    color: #09090b;
  }
  .sb-foot {
    margin-top: auto;
    padding: 14px 8px 0;
    border-top: 1px solid rgba(255, 255, 255, 0.07);
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .main-panel {
    padding: 28px 36px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .card {
    border-radius: 14px;
    background: #0c0c10;
    border: 1px solid rgba(255, 255, 255, 0.08);
    padding: 18px 22px;
  }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 0;
  }
  .row + .row { border-top: 1px solid rgba(255, 255, 255, 0.05); }
  .toggle {
    width: 40px;
    height: 22px;
    border-radius: 999px;
    background: #27272a;
    position: relative;
  }
  .toggle::after {
    content: '';
    position: absolute;
    top: 3px;
    left: 3px;
    width: 16px;
    height: 16px;
    border-radius: 999px;
    background: #ffffff;
  }
  .toggle.on { background: #38bdf8; }
  .toggle.on::after { left: 21px; }
  .btn-pill {
    padding: 8px 14px;
    border-radius: 9px;
    background: #16161b;
    border: 1px solid rgba(255, 255, 255, 0.12);
    font-size: 12px;
    font-weight: 600;
    color: #f4f4f5;
  }
  .meter-track {
    height: 7px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.08);
    overflow: hidden;
    margin-top: 8px;
  }
  .meter-fill {
    width: 68%;
    height: 100%;
    border-radius: 999px;
    background: linear-gradient(90deg, #10b981, #34d399);
  }
</style>
</head>
<body>
  <div class="settings-shell">
    <div class="sidebar">
      <div class="sb-top">
        <span style="font-size:15px;font-weight:700;display:flex;align-items:center;gap:8px;">${ICONS.gear} Settings</span>
        <span style="color:#71717a;font-size:14px;">— &nbsp;&nbsp;×</span>
      </div>
      <div class="sb-section">System Core</div>
      <div class="sb-item active">${ICONS.monitor} APPEARANCE</div>
      <div class="sb-item">${ICONS.sparkles} INTELLIGENCE</div>
      <div class="sb-item">${ICONS.cpu} MODEL ROUTING</div>
      <div class="sb-section">Active Context</div>
      <div class="sb-item">${ICONS.briefcase} INTERVIEWS</div>
      <div class="sb-item">${ICONS.users} MEETINGS</div>
      <div class="sb-section">Hardware</div>
      <div class="sb-item">${ICONS.mic} AUDIO I/O</div>
      <div class="sb-item">${ICONS.sliders} CONTROLS</div>
      <div class="sb-section">Stealth Sync</div>
      <div class="sb-item">${ICONS.monitor} REMOTE DISPLAY</div>

      <div class="sb-foot">
        <img src="${logoUri}" style="width:28px;height:28px;border-radius:7px;" alt="" />
        <div>
          <div style="font-size:12px;font-weight:700;color:#ffffff;">Ghost Writer</div>
          <div style="font-size:10px;color:#71717a;">v1.2.0 Desktop</div>
        </div>
      </div>
    </div>

    <div class="main-panel">
      <div class="card" style="display:flex;align-items:center;justify-content:space-between;">
        <div>
          <div style="font-size:14px;font-weight:700;color:#ffffff;margin-bottom:3px;">Visible Mode</div>
          <div style="font-size:12px;color:#71717a;">Ghost Writer is visible to screen-sharing and recordings.</div>
        </div>
        <div class="toggle"></div>
      </div>

      <div class="card">
        <div style="font-size:16px;font-weight:700;color:#ffffff;margin-bottom:2px;">General settings</div>
        <div style="font-size:12px;color:#71717a;margin-bottom:10px;">Customize how Ghost Writer runs on Windows</div>
        <div class="row">
          <div>
            <div style="font-size:13px;font-weight:600;color:#e4e4e7;">Open Ghost Writer when you log in</div>
            <div style="font-size:11.5px;color:#71717a;">Start automatically with Windows</div>
          </div>
          <div class="toggle"></div>
        </div>
        <div class="row">
          <div>
            <div style="font-size:13px;font-weight:600;color:#e4e4e7;">Live Speaker Transcript</div>
            <div style="font-size:11.5px;color:#71717a;">Stream real-time system audio &amp; microphone captions</div>
          </div>
          <div class="toggle on"></div>
        </div>
        <div class="row">
          <div>
            <div style="font-size:13px;font-weight:600;color:#e4e4e7;">Version</div>
            <div style="font-size:11.5px;color:#71717a;">You are currently using Ghost Writer version 1.2.0</div>
          </div>
          <div class="btn-pill">${ICONS.refresh} Check for updates</div>
        </div>
      </div>

      <div class="card" style="border-color:rgba(16,185,129,0.28);background:rgba(16,185,129,0.04);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <div>
            <div style="font-size:11.5px;font-weight:800;letter-spacing:0.12em;color:#34d399;">FULL PRIVACY MODE</div>
            <div style="font-size:12px;color:#a1a1aa;margin-top:2px;">Run offline Local Native STT and local LLMs with zero cloud calls.</div>
          </div>
          <div class="toggle"></div>
        </div>
        <div class="row" style="padding:8px 0;">
          <span style="font-size:12.5px;color:#d4d4d8;">Local Native STT runtime (Parakeet / Moonshine)</span>
          <span style="font-size:12px;font-weight:700;color:#34d399;">Ready</span>
        </div>
        <div class="row" style="padding:8px 0;">
          <span style="font-size:12.5px;color:#d4d4d8;">Local LLM routing (Ollama / llama.cpp / Custom HTTP)</span>
          <span style="font-size:12px;font-weight:700;color:#34d399;">Connected</span>
        </div>
        <div style="padding-top:8px;">
          <div style="display:flex;justify-content:space-between;font-size:11.5px;color:#a1a1aa;">
            <span>Audio Input Level · Studio USB Microphone</span>
            <span style="color:#34d399;">Signal Strong</span>
          </div>
          <div class="meter-track"><div class="meter-fill"></div></div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function buildCodingMockupHtml(logoUri) {
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  ${SHARED_BASE_CSS}
  body { background: #050507; }
  .ide {
    position: absolute;
    inset: 28px 36px;
    border-radius: 16px;
    background: #0a0b0e;
    border: 1px solid rgba(255, 255, 255, 0.08);
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }
  .ide-head {
    height: 42px;
    background: #0f1015;
    border-bottom: 1px solid rgba(255, 255, 255, 0.07);
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 18px;
    font-size: 12px;
    color: #9ca3af;
  }
  .ide-body {
    display: grid;
    grid-template-columns: 220px 1fr;
    flex: 1;
  }
  .ide-tree {
    border-right: 1px solid rgba(255, 255, 255, 0.06);
    padding: 18px 16px;
    font-size: 12px;
    color: #71717a;
    line-height: 2;
  }
  .ide-code {
    padding: 24px 28px;
    font-family: ui-monospace, 'Cascadia Code', Consolas, monospace;
    font-size: 13.5px;
    line-height: 1.75;
    color: #a1a1aa;
    opacity: 0.45;
    white-space: pre;
  }
  .kw { color: #c084fc; }
  .fn { color: #60a5fa; }
  .cm { color: #52525b; }
  .st { color: #34d399; }

  .gw-coding-overlay {
    position: absolute;
    top: 88px;
    right: 68px;
    width: 820px;
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .gw-top-pill {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    padding: 7px 14px;
    border-radius: 999px;
    background: rgba(14, 14, 17, 0.95);
    border: 1px solid rgba(255, 255, 255, 0.14);
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.78);
    margin-bottom: 10px;
    font-size: 12px;
    font-weight: 600;
    color: #e4e4e7;
  }
  .gw-top-pill img { width: 18px; height: 18px; border-radius: 5px; }
  .gw-card {
    width: 100%;
    border-radius: 18px;
    background: rgba(10, 10, 13, 0.94);
    backdrop-filter: blur(28px);
    border: 1px solid rgba(255, 255, 255, 0.14);
    box-shadow: 0 32px 96px rgba(0, 0, 0, 0.9);
    padding: 18px 20px;
  }
  .card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 14px;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.1em;
    color: #a1a1aa;
  }
  .ctx-chip {
    padding: 4px 10px;
    border-radius: 999px;
    background: rgba(59, 130, 246, 0.14);
    border: 1px solid rgba(59, 130, 246, 0.32);
    color: #93c5fd;
    font-size: 11px;
    letter-spacing: 0;
  }
  .step-box {
    padding: 12px 15px;
    border-radius: 11px;
    background: rgba(255, 255, 255, 0.03);
    border: 1px solid rgba(255, 255, 255, 0.08);
    margin-bottom: 10px;
  }
  .step-title {
    font-size: 10.5px;
    font-weight: 800;
    letter-spacing: 0.1em;
    color: #60a5fa;
    margin-bottom: 5px;
  }
  .code-panel {
    margin-top: 8px;
    padding: 13px 16px;
    border-radius: 10px;
    background: #050608;
    border: 1px solid rgba(255, 255, 255, 0.09);
    font-family: ui-monospace, 'Cascadia Code', Consolas, monospace;
    font-size: 12.5px;
    line-height: 1.6;
    color: #e4e4e7;
    white-space: pre;
  }
  .actions {
    display: flex;
    justify-content: center;
    gap: 8px;
    margin: 14px 0 12px;
  }
  .pill {
    padding: 6px 13px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(255, 255, 255, 0.11);
    font-size: 11.5px;
    color: #e4e4e7;
  }
  .pill.active {
    background: rgba(59, 130, 246, 0.16);
    border-color: rgba(59, 130, 246, 0.4);
    color: #93c5fd;
  }
  .prompt-row {
    padding: 9px 14px;
    border-radius: 11px;
    background: rgba(255, 255, 255, 0.04);
    border: 1px solid rgba(255, 255, 255, 0.09);
    display: flex;
    justify-content: space-between;
    font-size: 12px;
    color: #71717a;
  }
</style>
</head>
<body>
  <div class="ide">
    <div class="ide-head">
      <span>rate_limiter.py — Coding Workspace</span>
      <span>Python 3.12 · Technical Screen</span>
    </div>
    <div class="ide-body">
      <div class="ide-tree">
        <div style="color:#e4e4e7;font-weight:700;">WORKSPACE</div>
        <div style="color:#93c5fd;">▸ rate_limiter.py</div>
        <div>&nbsp;&nbsp;test_limiter.py</div>
        <div>&nbsp;&nbsp;README.md</div>
      </div>
      <div class="ide-code">
<span class="cm"># Design an API Rate Limiter allowing N requests per window W.</span>
<span class="kw">class</span> <span class="fn">RateLimiter</span>:
    <span class="kw">def</span> <span class="fn">__init__</span>(self, max_requests: int, window_sec: float):
        <span class="cm"># TODO: optimize for O(1) time &amp; space per user</span>
        <span class="kw">pass</span>

    <span class="kw">def</span> <span class="fn">allow_request</span>(self, user_id: str, now: float) -&gt; bool:
        <span class="kw">pass</span>
      </div>
    </div>
  </div>

  <div class="gw-coding-overlay">
    <div class="gw-top-pill">
      <img src="${logoUri}" alt="Ghost Writer" />
      <span>^ Hide</span>
      <span style="color:#52525b;">|</span>
      <span style="color:#a1a1aa;">—</span>
      <span style="color:#a1a1aa;">×</span>
    </div>

    <div class="gw-card">
      <div class="card-head">
        <span>INTERVIEW MODE · LIVE CODING WALKTHROUGH</span>
        <span class="ctx-chip">Ctrl+H Screenshot Grounded</span>
      </div>

      <div class="step-box">
        <div class="step-title">BRUTE FORCE → SLIDING WINDOW LOG · TIME O(K) · SPACE O(K)</div>
        <div style="font-size:12.5px;color:#d4d4d8;line-height:1.5;">
          Store each user's request timestamps in a deque, pop timestamps older than <span class="mono">now - window_sec</span>, and check queue length.
        </div>
      </div>

      <div class="step-box" style="border-color:rgba(16,185,129,0.28);background:rgba(16,185,129,0.04);">
        <div class="step-title" style="color:#34d399;">OPTIMIZED APPROACH → LAZY TOKEN BUCKET · TIME O(1) · SPACE O(1) / USER</div>
        <div style="font-size:12.5px;color:#d4d4d8;line-height:1.5;">
          Track only <span class="mono">(tokens, last_ts)</span> per user and refill lazily on arrival to match your <span class="mono">RateLimiter</span> signature:
        </div>
        <div class="code-panel"><span class="kw">def</span> <span class="fn">allow_request</span>(self, user_id: str, now: float) -&gt; bool:
    bucket = self.buckets.get(user_id)
    tokens = (
        self.cap <span class="kw">if</span> bucket <span class="kw">is</span> None
        <span class="kw">else</span> min(self.cap, bucket.tokens + (now - bucket.last_ts) * self.rate)
    )
    <span class="kw">if</span> tokens &lt; 1.0:
        self.buckets[user_id] = Bucket(tokens, now)
        <span class="kw">return</span> False
    self.buckets[user_id] = Bucket(tokens - 1.0, now)
    <span class="kw">return</span> True</div>
      </div>

      <div class="actions">
        <span class="pill active">What to answer?</span>
        <span class="pill">Shorten</span>
        <span class="pill">Dry Run Edge Cases</span>
        <span class="pill">Follow Up Question</span>
      </div>

      <div class="prompt-row">
        <span>Ask anything, or Ctrl + H for new screenshot · Step 6 Dry Run ready</span>
        <span style="color:#d4d4d8;font-weight:700;">LOCAL LLM ▾</span>
      </div>
    </div>
  </div>
</body>
</html>`;
}

async function captureHtmlToPng(html, width, height, outPath) {
    const tempHtmlPath = path.join(os.tmpdir(), `gw-mockup-${Date.now()}-${Math.random().toString(16).slice(2)}.html`);
    fs.writeFileSync(tempHtmlPath, html, 'utf8');

    const win = new BrowserWindow({
        width,
        height,
        useContentSize: true,
        show: false,
        frame: false,
        webPreferences: {
            offscreen: true,
            sandbox: true,
        },
    });

    try {
        await win.loadFile(tempHtmlPath);
        await new Promise((resolve) => setTimeout(resolve, 250));
        const image = await win.webContents.capturePage();
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, image.toPNG());
        console.log(`[mockups] Rendered ${path.basename(outPath)} (${width}x${height})`);
    } finally {
        win.destroy();
        try {
            fs.unlinkSync(tempHtmlPath);
        } catch {
            // Ignore cleanup errors.
        }
    }
}

app.on('window-all-closed', () => {
    // Keep app alive across sequential offscreen window captures until app.exit(0)
});

app.whenReady()
    .then(async () => {
        const logoUri = loadLogoDataUri();
        await captureHtmlToPng(buildOverlayWindowHtml(logoUri), 1440, 860, path.join(OUT_DIR, 'mockup.png'));
        await captureHtmlToPng(buildLauncherMockupHtml(logoUri), 1440, 860, path.join(OUT_DIR, 'demo_launcher.png'));
        await captureHtmlToPng(buildSessionModeMockupHtml(logoUri), 1440, 860, path.join(OUT_DIR, 'demo_session_mode.png'));
        await captureHtmlToPng(buildSettingsMockupHtml(logoUri), 1440, 860, path.join(OUT_DIR, 'demo_settings.png'));
        await captureHtmlToPng(buildCodingMockupHtml(logoUri), 1440, 860, path.join(OUT_DIR, 'coding_mockup.png'));
        app.exit(0);
    })
    .catch((err) => {
        console.error('[mockups] Failed:', err instanceof Error ? err.message : err);
        app.exit(1);
    });
