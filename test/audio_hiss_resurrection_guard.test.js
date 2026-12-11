// Audio hiss resurrection guard — permanent regression test.
//
// Root cause this guards: on tab-hide AudioCore used to only SUSPEND the
// context. Every voice/raw loop stayed wired to the master gain, so the
// first tap back on the tab resumed the context and all background loops
// burst back to life (constant hiss behind the UI, "autoplay on tab
// switch"). Also: getMasterOutput() unmuted the master on ANY connection
// (build-time wiring, prewarm, spatial init), resurrecting sound after
// Stop/hide even when nothing was intentionally playing.
//
// Permanently: hide = FULL STOP (voices + raw sources stopped, master
// physically disconnected); connection while hidden must not unmute or
// reconnect; only a fresh user gesture re-arms (reconnect + resume), and
// sounds require an explicit new play (createVoice) after that.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const audioCorePath = path.join(__dirname, '..', 'android/app/src/main/assets/web/modules/audio/audio_core.js');
const src = fs.readFileSync(audioCorePath, 'utf8');

function makeMockCtx(sampleRate = 44100) {
  function makeParam() {
    return {
      value: 1, __ramps: [],
      setValueAtTime() {}, linearRampToValueAtTime(v) { this.__ramps.push(v); },
      exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {},
    };
  }
  function makeNode(type) {
    const n = {
      type, __connects: 0, __disconnects: 0, onended: null, __started: 0, __stopped: 0,
      connect() { this.__connects++; return this; },
      disconnect() { this.__disconnects++; },
    };
    if (type === 'GainNode') n.gain = makeParam();
    if (type === 'DynamicsCompressorNode') { n.threshold = makeParam(); n.knee = makeParam(); n.ratio = makeParam(); n.attack = makeParam(); n.release = makeParam(); }
    if (type === 'BiquadFilterNode') { n.frequency = makeParam(); n.Q = makeParam(); }
    if (type === 'AnalyserNode') n.fftSize = 64;
    return n;
  }
  function createBuffer(ch, len, sr) {
    const arrays = []; for (let i = 0; i < ch; i++) arrays.push(new Float32Array(len));
    return { numberOfChannels: ch, length: len, sampleRate: sr, getChannelData: (c) => arrays[c] };
  }
  const gains = [];
  return {
    sampleRate, currentTime: 0, state: 'suspended', destination: {}, __gains: gains,
    createGain: () => { const g = makeNode('GainNode'); gains.push(g); return g; },
    createDynamicsCompressor: () => makeNode('DynamicsCompressorNode'),
    createBiquadFilter: () => makeNode('BiquadFilterNode'),
    createAnalyser: () => makeNode('AnalyserNode'),
    createBuffer,
    createBufferSource: () => { const n = makeNode('BufferSourceNode'); n.start = function () { this.__started++; }; n.stop = function () { this.__stopped++; }; return n; },
    createOscillator: () => { const n = makeNode('OscillatorNode'); n.frequency = makeParam(); n.start = function () { this.__started++; }; n.stop = function () { this.__stopped++; }; return n; },
    resume() { this.state = 'running'; return Promise.resolve(); },
    suspend() { this.state = 'suspended'; return Promise.resolve(); },
  };
}

const handlers = {};
const doc = {
  hidden: false,
  addEventListener: (ev, fn) => { (handlers[ev] = handlers[ev] || []).push(fn); },
  removeEventListener() {},
};
const win = { document: doc };
let theCtx = null;
win.AudioContext = function () { theCtx = makeMockCtx(); return theCtx; };
win.webkitAudioContext = win.AudioContext;
const mod = { exports: {} };
new Function('module', 'exports', 'window', 'document', 'navigator', src)(mod, mod.exports, win, doc, undefined);
const AudioCore = mod.exports;
const fire = (ev) => (handlers[ev] || []).forEach((h) => h({}));

// resumeContext must be exported as the single gated resume funnel.
assert.strictEqual(typeof AudioCore.resumeContext, 'function', 'resumeContext must be exported');

// Arm via gesture, create context, start a voice + a raw loop.
fire('pointerdown');
const ctx = AudioCore.getContext();
assert.ok(ctx && theCtx === ctx);
ctx.state = 'running';
const masterGain = ctx.__gains[0]; // first gain built = masterGain
assert.ok(masterGain && masterGain.type === 'GainNode');
const MASTER_OPEN = 0.7 * AudioCore.LIMITER_LINEAR;

const buf = AudioCore.createSeamlessBuffer(ctx, 2, AudioCore.generateBrownNoise, 1, { crossfade: true });
const voice = AudioCore.createVoice(buf, true);
assert.ok(voice && voice.source.__started === 1, 'voice must start after gesture');
const rawSrc = ctx.createBufferSource();
rawSrc.buffer = ctx.createBuffer(1, 2048, ctx.sampleRate); rawSrc.loop = true;
rawSrc.start();
assert.strictEqual(rawSrc.__started, 1);
assert.ok(AudioCore.getTrackedSourceCount() >= 1);

// 1. Hide = FULL STOP: voice + raw stopped, master disconnected, disarmed.
const masterDisconnectsBefore = masterGain.__disconnects;
doc.hidden = true; fire('visibilitychange');
assert.strictEqual(AudioCore.isGestureReceived(), false, 'hide must disarm gesture');
assert.ok(voice.source.__stopped >= 1, 'hide must STOP voices, not merely suspend');
assert.ok(rawSrc.__stopped >= 1, 'hide must STOP raw loops, not merely suspend');
assert.ok(masterGain.__disconnects > masterDisconnectsBefore, 'hide must disconnect master from limiter chain');
assert.strictEqual(AudioCore.getTrackedSourceCount(), 0, 'no source may remain tracked after hide-stop');

// 2. Connection while hidden must NOT unmute or reconnect the master.
const rampsBefore = masterGain.gain.__ramps.length;
const connectsBefore = masterGain.__connects;
AudioCore.getMasterOutput();
assert.strictEqual(masterGain.gain.__ramps.length, rampsBefore, 'getMasterOutput while hidden must not ramp master open');
assert.strictEqual(masterGain.__connects, connectsBefore, 'getMasterOutput while hidden must not reconnect master');
assert.ok(!masterGain.gain.__ramps.slice(rampsBefore).includes(MASTER_OPEN));

// 3. resumeContext while hidden: no resume, no reconnect, still disarmed.
AudioCore.resumeContext();
assert.strictEqual(ctx.state, 'suspended', 'resumeContext while hidden must not resume');
assert.strictEqual(masterGain.__connects, connectsBefore, 'resumeContext while hidden must not reconnect');

// 4. Visible again but NO gesture: still silent (no autoplay on tab switch back).
doc.hidden = false;
AudioCore.resumeContext();
assert.strictEqual(ctx.state, 'suspended', 'no resume without a fresh gesture after hide');
assert.strictEqual(masterGain.__connects, connectsBefore, 'no reconnect without a fresh gesture after hide');

// 5. Fresh gesture re-arms: reconnect + resume. Old sources stay stopped.
fire('pointerdown');
assert.strictEqual(AudioCore.isGestureReceived(), true);
assert.ok(masterGain.__connects > connectsBefore, 'gesture must reconnect master chain');
assert.strictEqual(ctx.state, 'running', 'gesture must resume context');

// 6. Explicit new play works (reliable nature sounds after tab switch).
const voice2 = AudioCore.createVoice(buf, true);
assert.ok(voice2 && voice2.source.__started === 1, 'explicit play after re-arm must sound');
assert.ok(masterGain.gain.__ramps.includes(MASTER_OPEN), 'play after re-arm must re-open master at user volume');

// 7. Instant Stop still covers the new voice and leaves master closed.
AudioCore.stopAllVoices();
assert.ok(voice2.source.__stopped >= 1, 'stopAllVoices must stop post-rearm voice');
assert.strictEqual(AudioCore.getActiveVoices().length, 0);

// 8. pagehide (bfcache entry) must FULL-STOP even when document.hidden has
// not flipped yet — otherwise voices thaw back to life on restore.
fire('pointerdown');
const voice3 = AudioCore.createVoice(buf, true);
assert.ok(voice3 && voice3.source.__started === 1, 'explicit play before pagehide must sound');
assert.strictEqual(doc.hidden, false, 'pagehide case must run with hidden=false');
fire('pagehide');
assert.strictEqual(AudioCore.isGestureReceived(), false, 'pagehide must disarm gesture');
assert.ok(voice3.source.__stopped >= 1, 'pagehide must STOP voices, not merely suspend');
assert.strictEqual(AudioCore.getActiveVoices().length, 0, 'no voice may survive pagehide');

// 9. freeze (OS page freeze) likewise full-stops after a fresh gesture.
fire('pointerdown');
const voice4 = AudioCore.createVoice(buf, true);
assert.ok(voice4 && voice4.source.__started === 1, 'explicit play after pagehide re-arm must sound');
fire('freeze');
assert.strictEqual(AudioCore.isGestureReceived(), false, 'freeze must disarm gesture');
assert.ok(voice4.source.__stopped >= 1, 'freeze must STOP voices');

console.log('--- audio hiss resurrection guard PASSED ---');
