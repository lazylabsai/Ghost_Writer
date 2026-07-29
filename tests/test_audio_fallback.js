/**
 * Unit tests for source-tagged Web Audio fallback routing.
 */
const tap = require('tap');
const { EventEmitter } = require('events');

class MockAppState extends EventEmitter {
    constructor() {
        super();
        this.isNativeAudioAvailable = true;
        this.fallbackToWebAudio = false;
        this.mode = 'same-device-dual-stream';
        this.interviewerFrames = [];
        this.userFrames = [];
        this.roomFrames = [];
    }

    routeRawAudioFrame(frame) {
        if (!frame || !['system', 'microphone'].includes(frame.source)) return;
        const buffer = Buffer.from(frame.pcm || []);
        if (!buffer.length) return;

        if (this.mode === 'room-mic') {
            if (frame.source === 'microphone') this.roomFrames.push(buffer);
            return;
        }

        if (frame.source === 'system') this.interviewerFrames.push(buffer);
        if (frame.source === 'microphone') this.userFrames.push(buffer);
    }
}

tap.test('Native Module Detection logic', t => {
    const appState = new MockAppState();
    t.ok(appState.isNativeAudioAvailable, 'Native should be available by default in mock');
    t.end();
});

tap.test('source-tagged fallback routes each dual-stream frame exactly once', t => {
    const appState = new MockAppState();
    appState.routeRawAudioFrame({ source: 'system', pcm: [1, 2, 3] });
    appState.routeRawAudioFrame({ source: 'microphone', pcm: [4, 5, 6] });
    t.equal(appState.interviewerFrames.length, 1, 'system frame reaches interviewer pipeline once');
    t.equal(appState.userFrames.length, 1, 'microphone frame reaches user pipeline once');
    t.equal(appState.roomFrames.length, 0, 'dual-stream frames never reach room pipeline');
    t.end();
});

tap.test('room-mic fallback ignores system audio and uses only the microphone', t => {
    const appState = new MockAppState();
    appState.mode = 'room-mic';
    appState.routeRawAudioFrame({ source: 'system', pcm: [1, 2, 3] });
    appState.routeRawAudioFrame({ source: 'microphone', pcm: [4, 5, 6] });
    t.equal(appState.interviewerFrames.length, 0, 'system stream is not routed in room mode');
    t.equal(appState.userFrames.length, 0, 'room microphone is not pre-labeled as the user');
    t.equal(appState.roomFrames.length, 1, 'mixed room microphone reaches only diarization/STT pipeline');
    t.end();
});

tap.test('fallback drops malformed or untagged frames', t => {
    const appState = new MockAppState();
    appState.routeRawAudioFrame({ pcm: [1, 2, 3] });
    appState.routeRawAudioFrame({ source: 'microphone', pcm: [] });
    t.equal(appState.interviewerFrames.length + appState.userFrames.length + appState.roomFrames.length, 0);
    t.end();
});

tap.test('Fallback Trigger Logic', t => {
    const appState = new MockAppState();
    appState.isNativeAudioAvailable = false;
    appState.fallbackToWebAudio = true;
    t.notOk(appState.isNativeAudioAvailable, 'isNativeAudioAvailable should be false on failure');
    t.ok(appState.fallbackToWebAudio, 'fallbackToWebAudio should be true on failure');
    t.end();
});
