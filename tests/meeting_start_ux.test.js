const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

const modalSource = read('src/components/MeetingStartModal.tsx');
const settingsSource = read('src/components/SettingsOverlay.tsx');
const launcherSource = read('src/components/Launcher.tsx');
const appSource = read('src/App.tsx');
const mainSource = read('electron/main.ts');
const preloadSource = read('electron/preload.ts');

assert.ok(
  modalSource.includes('Where is the meeting audio playing?')
    && modalSource.includes('This PC')
    && modalSource.includes('Another device')
    && !modalSource.includes('Interview Mode'),
  'Meeting startup should ask only where the meeting audio is playing.',
);

assert.ok(
  modalSource.includes('window.electronAPI.getAppSettings()')
    && modalSource.includes('setDiarizationMode(settings.diarizationMode)')
    && !modalSource.includes("onClick={() => setDiarizationMode('cloud')}")
    && !modalSource.includes("onClick={() => setDiarizationMode('local')}"),
  'The start modal should read the saved diarization preference without asking again.',
);

assert.ok(
  settingsSource.includes('updateAppSettings({ diarizationMode: mode })')
    && settingsSource.includes('Speaker processing')
    && settingsSource.includes('Cloud')
    && settingsSource.includes('Local'),
  'Cloud/local speaker processing must be configured in Audio I/O settings.',
);

const preparedStart = launcherSource.slice(
  launcherSource.indexOf('const handleStartPreparedMeeting'),
  launcherSource.indexOf('if (!window.electronAPI)'),
);
assert.ok(
  preparedStart.includes('onStartMeeting({')
    && !preparedStart.includes("invoke('start-meeting'"),
  'Prepared calendar meetings must go through the shared meeting-start dialog.',
);

const calendarStart = mainSource.slice(
  mainSource.indexOf("calMgr.on('start-meeting-requested'"),
  mainSource.indexOf("calMgr.on('open-requested'"),
);
assert.ok(
  calendarStart.includes("webContents.send('meeting-start-requested'")
    && !calendarStart.includes('appState.startMeeting('),
  'Calendar notifications must request renderer setup instead of starting capture directly.',
);

assert.ok(
  preloadSource.includes('onMeetingStartRequested')
    && preloadSource.includes('takePendingMeetingStartRequest')
    && appSource.includes('onMeetingStartRequested(()')
    && appSource.includes('takePendingMeetingStartRequest()')
    && appSource.includes('pendingMeetingMetadata'),
  'Calendar metadata must reach the shared meeting-start dialog and final start request.',
);

assert.ok(
  modalSource.includes("audioMode === 'room-mic' && (readinessLoading || !roomReady)")
    && !modalSource.includes('disabled={readinessLoading || !roomReady}'),
  'This-PC meetings must not wait for room-microphone readiness checks.',
);

console.log('[meeting-start-ux] simplified and unified meeting-start flow passed.');
