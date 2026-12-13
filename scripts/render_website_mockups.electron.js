const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'docs', 'images');

function buildMainMockupHtml() {
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1560px;
    height: 900px;
    overflow: hidden;
    font-family: 'Segoe UI', 'Inter', -apple-system, sans-serif;
    background:
      radial-gradient(circle at 18% 18%, rgba(56, 189, 248, 0.16), transparent 45%),
      radial-gradient(circle at 82% 22%, rgba(139, 92, 246, 0.16), transparent 45%),
      radial-gradient(circle at 50% 88%, rgba(16, 185, 129, 0.09), transparent 50%),
      #04050a;
    color: #f8fafc;
    position: relative;
  }

  /* Subtle Windows 11 Desktop Video Call Backdrop */
  .desktop-call-window {
    position: absolute;
    top: 30px;
    left: 40px;
    width: 1090px;
    height: 740px;
    border-radius: 16px;
    background: rgba(14, 16, 24, 0.92);
    border: 1px solid rgba(255, 255, 255, 0.08);
    box-shadow: 0 32px 90px rgba(0, 0, 0, 0.72);
    overflow: hidden;
  }
  .win-titlebar {
    height: 40px;
    background: rgba(20, 22, 32, 0.96);
    border-bottom: 1px solid rgba(255, 255, 255, 0.06);
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 16px;
    font-size: 12px;
    color: #94a3b8;
  }
  .win-call-title {
    display: flex;
    align-items: center;
    gap: 10px;
    font-weight: 600;
    color: #cbd5e1;
  }
  .rec-dot {
    width: 8px;
    height: 8px;
    border-radius: 999px;
    background: #10b981;
    box-shadow: 0 0 8px rgba(16, 185, 129, 0.8);
  }
  .win-controls {
    display: flex;
    gap: 18px;
    font-size: 13px;
    color: #94a3b8;
  }
  .call-grid {
    padding: 20px;
    display: grid;
    grid-template-columns: 1fr 1fr;
    grid-template-rows: 1fr 1fr;
    gap: 14px;
    height: 640px;
  }
  .participant-tile {
    border-radius: 12px;
    background: linear-gradient(145deg, rgba(30, 35, 52, 0.85), rgba(16, 19, 29, 0.95));
    border: 1px solid rgba(255, 255, 255, 0.06);
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
  }
  .participant-tile.speaking {
    border-color: rgba(56, 189, 248, 0.45);
    box-shadow: inset 0 0 0 1px rgba(56, 189, 248, 0.25);
  }
  .avatar {
    width: 78px;
    height: 78px;
    border-radius: 999px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 24px;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: #e2e8f0;
  }
  .av-blue { background: linear-gradient(135deg, #0284c7, #1e40af); }
  .av-purple { background: linear-gradient(135deg, #7c3aed, #4338ca); }
  .av-teal { background: linear-gradient(135deg, #0d9488, #0369a1); }
  .av-slate { background: linear-gradient(135deg, #334155, #1e293b); }
  .tile-name {
    position: absolute;
    left: 12px;
    bottom: 12px;
    font-size: 12px;
    font-weight: 500;
    color: #cbd5e1;
    background: rgba(2, 6, 23, 0.72);
    padding: 4px 10px;
    border-radius: 6px;
    border: 1px solid rgba(255, 255, 255, 0.08);
  }
  .call-toolbar {
    height: 78px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 14px;
    border-top: 1px solid rgba(255, 255, 255, 0.05);
    background: rgba(11, 13, 20, 0.9);
  }
  .call-btn {
    padding: 9px 16px;
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(255, 255, 255, 0.08);
    color: #94a3b8;
    font-size: 12px;
    font-weight: 600;
  }
  .call-btn.leave {
    background: rgba(239, 68, 68, 0.22);
    border-color: rgba(239, 68, 68, 0.35);
    color: #fca5a5;
  }

  /* Ghost Writer Floating Overlay (Authentic v1.2.0) */
  .gw-overlay {
    position: absolute;
    top: 56px;
    left: 88px;
    width: 970px;
    border-radius: 22px;
    background: rgba(10, 12, 20, 0.92);
    backdrop-filter: blur(28px);
    border: 1px solid rgba(255, 255, 255, 0.14);
    box-shadow:
      0 35px 90px -15px rgba(0, 0, 0, 0.9),
      0 0 40px -10px rgba(56, 189, 248, 0.22);
    overflow: hidden;
  }
  .gw-toppill {
    padding: 13px 18px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    border-bottom: 1px solid rgba(255, 255, 255, 0.07);
    background: rgba(18, 20, 30, 0.85);
  }
  .gw-brand {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .gw-logo {
    width: 26px;
    height: 26px;
    border-radius: 8px;
    background: linear-gradient(135deg, #38bdf8, #6366f1);
    display: flex;
    align-items: center;
    justify-content: center;
    font-weight: 800;
    font-size: 13px;
    color: #020617;
  }
  .gw-title {
    font-weight: 700;
    font-size: 14px;
    letter-spacing: -0.01em;
    color: #ffffff;
  }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
  }
  .pill-live {
    background: rgba(16, 185, 129, 0.14);
    border: 1px solid rgba(16, 185, 129, 0.3);
    color: #6ee7b7;
  }
  .pill-mode {
    background: rgba(56, 189, 248, 0.14);
    border: 1px solid rgba(56, 189, 248, 0.3);
    color: #7dd3fc;
  }
  .pill-model {
    background: rgba(255, 255, 255, 0.05);
    border: 1px solid rgba(255, 255, 255, 0.1);
    color: #cbd5e1;
  }
  .gw-top-right {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .kbd-hint {
    font-family: ui-monospace, Consolas, monospace;
    font-size: 10px;
    color: #64748b;
    padding: 3px 7px;
    border-radius: 6px;
    border: 1px solid rgba(255, 255, 255, 0.08);
    background: rgba(255, 255, 255, 0.03);
  }

  .gw-split {
    display: grid;
    grid-template-columns: 38% 62%;
    min-height: 365px;
  }
  .gw-pane-left {
    padding: 18px;
    border-right: 1px solid rgba(255, 255, 255, 0.06);
    background: rgba(6, 8, 14, 0.45);
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .gw-pane-right {
    padding: 18px 22px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .pane-label {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: #64748b;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .transcript-bubble {
    padding: 11px 13px;
    border-radius: 12px;
    font-size: 13px;
    line-height: 1.48;
  }
  .bubble-other {
    background: rgba(255, 255, 255, 0.04);
    border: 1px solid rgba(255, 255, 255, 0.07);
    color: #e2e8f0;
  }
  .bubble-you {
    background: rgba(56, 189, 248, 0.08);
    border: 1px solid rgba(56, 189, 248, 0.2);
    color: #bae6fd;
  }
  .speaker-tag {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 10px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    margin-bottom: 5px;
    color: #94a3b8;
  }
  .speaker-tag.you { color: #38bdf8; }

  .answer-card {
    background: rgba(255, 255, 255, 0.03);
    border: 1px solid rgba(255, 255, 255, 0.09);
    border-radius: 14px;
    padding: 16px 18px;
  }
  .answer-heading {
    font-size: 11px;
    font-weight: 700;
    color: #38bdf8;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    margin-bottom: 10px;
  }
  .answer-body {
    font-size: 14px;
    line-height: 1.62;
    color: #e2e8f0;
  }
  .answer-body strong {
    color: #ffffff;
    font-weight: 700;
  }
  .answer-bullets {
    margin-top: 10px;
    padding-left: 18px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 13px;
    color: #cbd5e1;
  }
  .source-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 13px;
  }
  .source-badge {
    font-size: 10px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    padding: 4px 9px;
    border-radius: 6px;
    background: rgba(16, 185, 129, 0.12);
    border: 1px solid rgba(16, 185, 129, 0.28);
    color: #34d399;
  }

  /* Open My Notes Scratchpad Drawer */
  .scratchpad-drawer {
    border-top: 1px solid rgba(255, 255, 255, 0.06);
    background: rgba(4, 6, 12, 0.65);
    padding: 11px 18px;
  }
  .scratchpad-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 7px;
  }
  .scratchpad-label {
    font-size: 10px;
    font-family: ui-monospace, Consolas, monospace;
    text-transform: uppercase;
    letter-spacing: 0.12em;
    color: #94a3b8;
  }
  .template-pill {
    font-size: 10px;
    font-weight: 600;
    color: #cbd5e1;
    background: #12121a;
    border: 1px solid rgba(255, 255, 255, 0.12);
    padding: 3px 9px;
    border-radius: 7px;
  }
  .scratchpad-box {
    background: rgba(255, 255, 255, 0.03);
    border: 1px solid rgba(56, 189, 248, 0.22);
    border-radius: 10px;
    padding: 9px 12px;
    font-size: 12px;
    color: #cbd5e1;
    line-height: 1.5;
  }

  .gw-actions {
    border-top: 1px solid rgba(255, 255, 255, 0.06);
    padding: 11px 18px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    background: rgba(12, 14, 22, 0.9);
  }
  .action-pill {
    padding: 6px 13px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    background: rgba(255, 255, 255, 0.05);
    border: 1px solid rgba(255, 255, 255, 0.08);
    color: #94a3b8;
  }
  .action-pill.primary {
    background: rgba(255, 255, 255, 0.09);
    color: #f8fafc;
  }
  .action-pill.active {
    background: rgba(56, 189, 248, 0.16);
    border-color: rgba(56, 189, 248, 0.38);
    color: #38bdf8;
  }

  /* Mobile Companion Phone (Authentic remote-display/index.html) */
  .phone-frame {
    position: absolute;
    top: 62px;
    right: 40px;
    width: 382px;
    height: 710px;
    border-radius: 46px;
    background: #020205;
    border: 4px solid rgba(255, 255, 255, 0.16);
    box-shadow:
      0 35px 90px rgba(0, 0, 0, 0.9),
      0 0 50px -10px rgba(56, 189, 248, 0.25);
    padding: 14px;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .phone-notch {
    width: 110px;
    height: 22px;
    background: #0b0c12;
    border-radius: 999px;
    margin: 2px auto 12px;
    border: 1px solid rgba(255, 255, 255, 0.06);
  }
  .phone-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 10px 14px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  }
  .phone-brand {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 14px;
    font-weight: 700;
    color: #ffffff;
  }
  .phone-controls {
    display: flex;
    gap: 6px;
    align-items: center;
  }
  .mini-btn {
    padding: 4px 8px;
    border-radius: 7px;
    font-size: 10px;
    font-weight: 700;
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(255, 255, 255, 0.1);
    color: #cbd5e1;
  }
  .phone-content {
    flex: 1;
    padding: 16px 8px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .phone-card {
    background: #12121a;
    border: 1px solid rgba(255, 255, 255, 0.1);
    border-radius: 16px;
    padding: 16px;
  }
  .phone-card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 10px;
  }
  .copy-pill {
    padding: 4px 10px;
    border-radius: 8px;
    font-size: 11px;
    font-weight: 600;
    background: rgba(56, 189, 248, 0.14);
    border: 1px solid rgba(56, 189, 248, 0.3);
    color: #38bdf8;
  }
  .phone-text {
    font-size: 14.5px;
    line-height: 1.58;
    color: #e2e8f0;
  }
  .phone-text strong { color: #ffffff; }
  .phone-subcard {
    background: rgba(255, 255, 255, 0.03);
    border: 1px solid rgba(255, 255, 255, 0.07);
    border-radius: 14px;
    padding: 13px 15px;
    font-size: 12px;
    line-height: 1.5;
    color: #94a3b8;
  }
  .phone-footer {
    padding: 10px 8px 6px;
    border-top: 1px solid rgba(255, 255, 255, 0.08);
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 11px;
    color: #64748b;
  }
</style>
</head>
<body>
  <!-- Background Windows Call App -->
  <div class="desktop-call-window">
    <div class="win-titlebar">
      <div class="win-call-title">
        <span class="rec-dot"></span>
        <span>Weekly Storage Architecture &amp; Budget Sync</span>
      </div>
      <div class="win-controls">
        <span>—</span>
        <span>□</span>
        <span>×</span>
      </div>
    </div>
    <div class="call-grid">
      <div class="participant-tile speaking">
        <div class="avatar av-blue">SC</div>
        <div class="tile-name">Sam Chen · Engineering</div>
      </div>
      <div class="participant-tile">
        <div class="avatar av-purple">MP</div>
        <div class="tile-name">Maya Patel · Infra</div>
      </div>
      <div class="participant-tile">
        <div class="avatar av-teal">DL</div>
        <div class="tile-name">David Lee · Finance</div>
      </div>
      <div class="participant-tile">
        <div class="avatar av-slate">You</div>
        <div class="tile-name">You (Local Mic + System Loopback)</div>
      </div>
    </div>
    <div class="call-toolbar">
      <div class="call-btn">Mic On</div>
      <div class="call-btn">Camera On</div>
      <div class="call-btn">Participants (4)</div>
      <div class="call-btn leave">Leave</div>
    </div>
  </div>

  <!-- Foreground Ghost Writer v1.2.0 Desktop Overlay -->
  <div class="gw-overlay">
    <div class="gw-toppill">
      <div class="gw-brand">
        <div class="gw-logo">G</div>
        <span class="gw-title">Ghost Writer</span>
        <span class="pill pill-live"><span class="rec-dot"></span>Listening</span>
        <span class="pill pill-mode">Meeting Mode</span>
      </div>
      <div class="gw-top-right">
        <span class="pill pill-model">Gemini 3 Flash</span>
        <span class="kbd-hint">Ctrl+B Hide</span>
        <span class="kbd-hint">Ctrl+J Answer</span>
      </div>
    </div>

    <div class="gw-split">
      <div class="gw-pane-left">
        <div class="pane-label">
          <span>Live Transcript</span>
          <span>WASAPI Loopback</span>
        </div>
        <div class="transcript-bubble bubble-other">
          <div class="speaker-tag"><span>Sam Chen</span><span>10:14 AM</span></div>
          Did we lock in the Q1 GPU spend cap and who owns the storage cutover latency benchmark?
        </div>
        <div class="transcript-bubble bubble-you">
          <div class="speaker-tag you"><span>You</span><span>10:14 AM</span></div>
          Let me pull up what we agreed on during last week's planning call.
        </div>
        <div class="transcript-bubble bubble-other">
          <div class="speaker-tag"><span>Maya Patel</span><span>10:15 AM</span></div>
          Also need to confirm whether local SQLite embeddings stay enabled for offline searches.
        </div>
      </div>

      <div class="gw-pane-right">
        <div class="pane-label">
          <span>Live Answer + Cross-Meeting Memory</span>
          <span>240ms RAG Recall</span>
        </div>
        <div class="answer-card">
          <div class="answer-heading">Suggested Response</div>
          <div class="answer-body">
            From last week's <strong>Q1 Budget Planning</strong> sync, we capped monthly cloud GPU spend at <strong>$4,500</strong> and aligned on keeping local SQLite vector search on CPU.
            <ul class="answer-bullets">
              <li><strong>Owner:</strong> Sam Chen owns the p99 tail-latency benchmark ahead of Friday's cutover.</li>
              <li><strong>Local Embeddings:</strong> All-MiniLM 384-dim search stays local on PC with zero transcript uploads.</li>
            </ul>
            <div class="source-row">
              <span class="source-badge">Past Meeting: Q1 Budget Planning</span>
              <span class="source-badge">Project Docs</span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="scratchpad-drawer">
      <div class="scratchpad-head">
        <span class="scratchpad-label">My Notes (Merged into Summary on Stop)</span>
        <span class="template-pill">Template: Tech Review</span>
      </div>
      <div class="scratchpad-box">
        • Confirm $4,500/mo GPU cap stays fixed for Q1 &nbsp;·&nbsp; • Sam to share p99 benchmark numbers Wednesday &nbsp;·&nbsp; • Export notes to Slack
      </div>
    </div>

    <div class="gw-actions">
      <span class="action-pill primary">What to answer?</span>
      <span class="action-pill">Shorten</span>
      <span class="action-pill">Recap</span>
      <span class="action-pill">Follow Up Question</span>
      <span class="action-pill active">My Notes •</span>
      <span class="action-pill">Voice Prompt</span>
    </div>
  </div>

  <!-- Right Mobile Companion Mockup -->
  <div class="phone-frame">
    <div class="phone-notch"></div>
    <div class="phone-header">
      <div class="phone-brand">
        <span class="rec-dot"></span>
        <span>Ghost Writer</span>
      </div>
      <div class="phone-controls">
        <span class="mini-btn">A-</span>
        <span class="mini-btn">A+</span>
        <span class="mini-btn">Theme</span>
      </div>
    </div>
    <div class="phone-content">
      <div class="phone-card">
        <div class="phone-card-head">
          <span class="pill pill-live" style="font-size:10px;padding:3px 8px;">Live Answer · 1/3</span>
          <span class="copy-pill">Copy</span>
        </div>
        <div class="phone-text">
          From <strong>Q1 Budget Planning</strong> (Dec 01), cloud GPU spend is capped at <strong>$4,500/mo</strong> and Sam Chen owns the p99 latency benchmark before Friday's storage cutover.
        </div>
      </div>
      <div class="phone-subcard">
        <div style="color:#38bdf8;font-weight:700;font-size:11px;margin-bottom:5px;">LIVE QUESTION</div>
        "Did we lock in the Q1 GPU spend cap and who owns the latency benchmark?"
      </div>
      <div class="phone-subcard">
        <div style="color:#34d399;font-weight:700;font-size:11px;margin-bottom:5px;">SESSION SECURITY</div>
        Paired via 6-digit PIN · Local Wi-Fi only · Expiring token
      </div>
    </div>
    <div class="phone-footer">
      <span>← Prev</span>
      <span>192.168.1.42:4004</span>
      <span>Next →</span>
    </div>
  </div>
</body>
</html>`;
}

function buildCodingMockupHtml() {
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1440px;
    height: 900px;
    overflow: hidden;
    font-family: 'Segoe UI', 'Inter', -apple-system, sans-serif;
    background: #0d1017;
    color: #e2e8f0;
    position: relative;
  }

  /* Windows 11 VS Code Window */
  .vscode-shell {
    width: 1440px;
    height: 900px;
    display: flex;
    flex-direction: column;
    background: #11131a;
  }
  .vscode-titlebar {
    height: 36px;
    background: #181a24;
    border-bottom: 1px solid rgba(255, 255, 255, 0.06);
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 14px;
    font-size: 12px;
    color: #94a3b8;
  }
  .vscode-search {
    background: rgba(255, 255, 255, 0.05);
    border: 1px solid rgba(255, 255, 255, 0.08);
    border-radius: 6px;
    padding: 3px 90px;
    font-size: 11px;
    color: #cbd5e1;
  }
  .win-controls {
    display: flex;
    gap: 18px;
    font-size: 13px;
    color: #94a3b8;
  }
  .vscode-main {
    flex: 1;
    display: flex;
    min-height: 0;
  }
  .vscode-activity {
    width: 48px;
    background: #14161f;
    border-right: 1px solid rgba(255, 255, 255, 0.05);
    display: flex;
    flex-direction: column;
    align-items: center;
    padding-top: 14px;
    gap: 18px;
    color: #64748b;
    font-size: 14px;
    font-weight: 700;
  }
  .vscode-sidebar {
    width: 230px;
    background: #14161f;
    border-right: 1px solid rgba(255, 255, 255, 0.06);
    padding: 14px 12px;
    font-size: 12px;
    color: #94a3b8;
  }
  .side-hdr {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.12em;
    color: #64748b;
    margin-bottom: 10px;
  }
  .side-item {
    padding: 5px 8px;
    border-radius: 6px;
    margin-bottom: 2px;
  }
  .side-item.active {
    background: rgba(56, 189, 248, 0.12);
    color: #e2e8f0;
  }
  .vscode-editor {
    flex: 1;
    display: flex;
    flex-direction: column;
    background: #11131a;
  }
  .editor-tabs {
    height: 36px;
    background: #161822;
    border-bottom: 1px solid rgba(255, 255, 255, 0.06);
    display: flex;
    align-items: center;
  }
  .editor-tab {
    padding: 0 18px;
    height: 36px;
    display: flex;
    align-items: center;
    font-size: 12px;
    border-right: 1px solid rgba(255, 255, 255, 0.05);
    color: #64748b;
  }
  .editor-tab.active {
    background: #11131a;
    color: #ffffff;
    border-top: 2px solid #38bdf8;
  }
  .editor-code {
    padding: 20px 26px;
    font-family: 'Cascadia Code', Consolas, ui-monospace, monospace;
    font-size: 13.5px;
    line-height: 1.65;
    color: #cbd5e1;
    white-space: pre;
  }
  .vscode-status {
    height: 24px;
    background: #161822;
    border-top: 1px solid rgba(255, 255, 255, 0.06);
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 14px;
    font-size: 11px;
    color: #64748b;
  }

  /* Syntax tokens */
  .kw { color: #c084fc; }
  .fn { color: #38bdf8; }
  .ty { color: #34d399; }
  .cm { color: #64748b; }
  .st { color: #fbbf24; }
  .nb { color: #fb923c; }

  /* Floating Ghost Writer Coding Copilot Window */
  .gw-coding-overlay {
    position: absolute;
    top: 90px;
    left: 220px;
    right: 52px;
    bottom: 34px;
    border-radius: 22px;
    background: rgba(9, 11, 18, 0.95);
    backdrop-filter: blur(28px);
    border: 1px solid rgba(139, 92, 246, 0.42);
    box-shadow:
      0 40px 100px rgba(0, 0, 0, 0.92),
      0 0 60px -15px rgba(56, 189, 248, 0.28);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .gw-header {
    padding: 13px 20px;
    background: rgba(18, 20, 30, 0.92);
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .gw-left {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .gw-logo {
    width: 26px;
    height: 26px;
    border-radius: 8px;
    background: linear-gradient(135deg, #38bdf8, #8b5cf6);
    display: flex;
    align-items: center;
    justify-content: center;
    font-weight: 800;
    font-size: 13px;
    color: #020617;
  }
  .badge {
    padding: 4px 10px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
  }
  .badge-interview {
    background: rgba(139, 92, 246, 0.16);
    border: 1px solid rgba(139, 92, 246, 0.35);
    color: #c4b5fd;
  }
  .badge-screen {
    background: rgba(56, 189, 248, 0.14);
    border: 1px solid rgba(56, 189, 248, 0.32);
    color: #7dd3fc;
  }
  .badge-model {
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(255, 255, 255, 0.1);
    color: #cbd5e1;
  }

  .gw-body {
    flex: 1;
    padding: 14px 22px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-height: 0;
  }
  .step-card {
    background: rgba(255, 255, 255, 0.03);
    border: 1px solid rgba(255, 255, 255, 0.08);
    border-radius: 12px;
    padding: 10px 15px;
    flex-shrink: 0;
  }
  .step-title {
    font-size: 12.5px;
    font-weight: 700;
    color: #ffffff;
    margin-bottom: 4px;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .complexity-pill {
    font-family: ui-monospace, Consolas, monospace;
    font-size: 10.5px;
    padding: 3px 8px;
    border-radius: 6px;
    background: rgba(16, 185, 129, 0.12);
    border: 1px solid rgba(16, 185, 129, 0.25);
    color: #34d399;
  }
  .step-desc {
    font-size: 12.5px;
    line-height: 1.44;
    color: #cbd5e1;
  }

  .code-window {
    background: #070910;
    border: 1px solid rgba(255, 255, 255, 0.1);
    border-radius: 12px;
    overflow: hidden;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .code-window-head {
    padding: 8px 14px;
    background: rgba(255, 255, 255, 0.04);
    border-bottom: 1px solid rgba(255, 255, 255, 0.07);
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 11px;
    color: #94a3b8;
    flex-shrink: 0;
  }
  .copy-code-btn {
    padding: 4px 10px;
    border-radius: 7px;
    background: rgba(56, 189, 248, 0.14);
    border: 1px solid rgba(56, 189, 248, 0.3);
    color: #7dd3fc;
    font-size: 11px;
    font-weight: 600;
  }
  .code-pre {
    padding: 9px 15px;
    font-family: 'Cascadia Code', Consolas, ui-monospace, monospace;
    font-size: 11.4px;
    line-height: 1.32;
    color: #e2e8f0;
    white-space: pre;
  }

  .gw-footer {
    padding: 10px 20px;
    border-top: 1px solid rgba(255, 255, 255, 0.07);
    background: rgba(14, 16, 25, 0.92);
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-shrink: 0;
  }
  .action-group {
    display: flex;
    gap: 8px;
  }
  .action-pill {
    padding: 6px 12px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    background: rgba(255, 255, 255, 0.05);
    border: 1px solid rgba(255, 255, 255, 0.08);
    color: #94a3b8;
  }
  .action-pill.primary {
    color: #f8fafc;
    background: rgba(255, 255, 255, 0.1);
  }
</style>
</head>
<body>
  <div class="vscode-shell">
    <div class="vscode-titlebar">
      <div style="font-weight:600;color:#cbd5e1;">Ghost Writer Interview Workspace</div>
      <div class="vscode-search">rate_limiter.py</div>
      <div class="win-controls">
        <span>—</span>
        <span>□</span>
        <span>×</span>
      </div>
    </div>

    <div class="vscode-main">
      <div class="vscode-activity">
        <span style="color:#e2e8f0;">[]</span>
        <span>?</span>
        <span>Y</span>
        <span>D</span>
      </div>

      <div class="vscode-sidebar">
        <div class="side-hdr">INTERVIEW_PREP</div>
        <div class="side-item">src/</div>
        <div class="side-item active">&nbsp;&nbsp;rate_limiter.py</div>
        <div class="side-item">&nbsp;&nbsp;token_store.py</div>
        <div class="side-item">tests/</div>
        <div class="side-item">&nbsp;&nbsp;test_limiter.py</div>
        <div class="side-item">README.md</div>
      </div>

      <div class="vscode-editor">
        <div class="editor-tabs">
          <div class="editor-tab active">rate_limiter.py</div>
          <div class="editor-tab">test_limiter.py</div>
        </div>
        <div class="editor-code"><span class="kw">import</span> time
<span class="kw">from</span> dataclasses <span class="kw">import</span> dataclass

<span class="cm"># Prompt: Implement an O(1) per-user API rate limiter with burst support.</span>
<span class="cm"># allow_request(user_id: str, now: float | None = None) -&gt; bool</span>

<span class="kw">class</span> <span class="ty">TokenBucketRateLimiter</span>:
    <span class="kw">def</span> <span class="fn">__init__</span>(<span class="nb">self</span>, capacity: <span class="ty">int</span>, refill_rate_per_sec: <span class="ty">float</span>) -&gt; <span class="kw">None</span>:
        <span class="kw">pass</span>

    <span class="kw">def</span> <span class="fn">allow_request</span>(<span class="nb">self</span>, user_id: <span class="ty">str</span>, now: <span class="ty">float</span> | <span class="kw">None</span> = <span class="kw">None</span>) -&gt; <span class="ty">bool</span>:
        <span class="kw">pass</span></div>
      </div>
    </div>

    <div class="vscode-status">
      <span>main* · Python 3.12 · 0 Errors</span>
      <span>Ln 12, Col 13 · UTF-8</span>
    </div>
  </div>

  <!-- Foreground Ghost Writer Coding Copilot -->
  <div class="gw-coding-overlay">
    <div class="gw-header">
      <div class="gw-left">
        <div class="gw-logo">G</div>
        <span style="font-weight:700;font-size:14px;color:#fff;">Ghost Writer</span>
        <span class="badge badge-interview">Interview Mode · Coding</span>
        <span class="badge badge-screen">Ctrl+H Screen Context</span>
      </div>
      <span class="badge badge-model">Gemini 3 Flash</span>
    </div>

    <div class="gw-body">
      <div class="step-card">
        <div class="step-title">
          <span>Step 4 · Brute Force Approach (Sliding Window Log)</span>
          <span class="complexity-pill">Time O(N) · Space O(N)</span>
        </div>
        <div class="step-desc">
          Start simple out loud: store each user's request timestamps in a deque, pop timestamps older than 1 second, and reject if <code>len(deque) &gt;= capacity</code>. It gets bloated under burst traffic, so we optimize with Token Bucket.
        </div>
      </div>

      <div class="step-card">
        <div class="step-title">
          <span>Step 5 · Optimized Approach (Lazy Token Bucket)</span>
          <span class="complexity-pill">Time O(1) · Space O(U)</span>
        </div>
        <div class="step-desc">
          Track only <code>(tokens, last_refill)</code> per user and refill lazily on each request—no background timers needed.
        </div>
      </div>

      <div class="code-window">
        <div class="code-window-head">
          <span>Python · Matches active signature in rate_limiter.py</span>
          <span class="copy-code-btn">Copy code</span>
        </div>
        <div class="code-pre"><span class="kw">from</span> dataclasses <span class="kw">import</span> dataclass
<span class="kw">import</span> time

@dataclass
<span class="kw">class</span> <span class="ty">_Bucket</span>:
    tokens: <span class="ty">float</span>
    last_refill: <span class="ty">float</span>

<span class="kw">class</span> <span class="ty">TokenBucketRateLimiter</span>:
    <span class="kw">def</span> <span class="fn">__init__</span>(<span class="nb">self</span>, capacity: <span class="ty">int</span>, refill_rate_per_sec: <span class="ty">float</span>) -&gt; <span class="kw">None</span>:
        <span class="nb">self</span>.capacity = <span class="ty">float</span>(capacity)
        <span class="nb">self</span>.refill_rate = refill_rate_per_sec
        <span class="nb">self</span>._buckets: <span class="ty">dict</span>[<span class="ty">str</span>, <span class="ty">_Bucket</span>] = {}

    <span class="kw">def</span> <span class="fn">allow_request</span>(<span class="nb">self</span>, user_id: <span class="ty">str</span>, now: <span class="ty">float</span> | <span class="kw">None</span> = <span class="kw">None</span>) -&gt; <span class="ty">bool</span>:
        ts = time.monotonic() <span class="kw">if</span> now <span class="kw">is</span> <span class="kw">None</span> <span class="kw">else</span> now
        bucket = <span class="nb">self</span>._buckets.get(user_id)
        <span class="kw">if</span> bucket <span class="kw">is</span> <span class="kw">None</span>:
            <span class="nb">self</span>._buckets[user_id] = <span class="ty">_Bucket</span>(<span class="nb">self</span>.capacity - <span class="nb">1.0</span>, ts)
            <span class="kw">return</span> <span class="kw">True</span>
        elapsed = <span class="fn">max</span>(<span class="nb">0.0</span>, ts - bucket.last_refill)
        bucket.tokens = <span class="fn">min</span>(<span class="nb">self</span>.capacity, bucket.tokens + elapsed * <span class="nb">self</span>.refill_rate)
        bucket.last_refill = ts
        <span class="kw">if</span> bucket.tokens &lt; <span class="nb">1.0</span>:
            <span class="kw">return</span> <span class="kw">False</span>
        bucket.tokens -= <span class="nb">1.0</span>
        <span class="kw">return</span> <span class="kw">True</span></div>
      </div>
    </div>

    <div class="gw-footer">
      <div class="action-group">
        <span class="action-pill primary">What to answer?</span>
        <span class="action-pill">Shorten</span>
        <span class="action-pill">Recap</span>
        <span class="action-pill">Follow Up Question</span>
      </div>
      <span style="font-family:ui-monospace,Consolas,monospace;font-size:11px;color:#64748b;">
        Step 6 Dry Run ready · Ctrl+J
      </span>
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
        await captureHtmlToPng(buildMainMockupHtml(), 1560, 900, path.join(OUT_DIR, 'mockup.png'));
        await captureHtmlToPng(buildCodingMockupHtml(), 1440, 900, path.join(OUT_DIR, 'coding_mockup.png'));
        app.exit(0);
    })
    .catch((err) => {
        console.error('[mockups] Failed:', err instanceof Error ? err.message : err);
        app.exit(1);
    });
