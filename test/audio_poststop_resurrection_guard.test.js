// Post-Stop delayed-starter resurrection guard — permanent regression test.
//
// Root cause this guards: the Stop tap itself arms AudioCore's gesture flag
// (capture-phase pointerdown unlock runs before the click handler), so the
// armed check alone let any DELAYED starter that fired after Stop sound
// again — a pre-created BufferSource/Oscillator started late, a setTimeout/
// async callback calling createVoice(), a same-element HTMLAudio play(), or
// a timer-fired TTS repeat. Heard by users as hiss/static coming back on
// its own right after pressing Stop (or on tab switch-back).
//
// Permanently: (1) a source created before a stopAllVoices() carries a stale
// birth generation and its start() is refused forever; legitimate replay
// always creates a fresh source. (2) New starts (createVoice, master reopen,
// HTMLAudio play of a stopped element, speech) are refused while
// gestureEpoch === stopEpoch — i.e. until a fresh user gesture. (3) A fresh
// gesture re-arms everything: fresh sources/voices/elements play normally.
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
// Browser-UA navigator: the epoch gates take the real (non-test) path.
const nav = { userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36' };
// HTMLAudioElement mock for the prototype play guard.
function FakeAudio() { this.__plays = 0; this.__pauses = 0; }
FakeAudio.prototype.play = function () { this.__plays++; return Promise.resolve(); };
FakeAudio.prototype.pause = function () { this.__pauses++; };
FakeAudio.prototype.addEventListener = function () {};
FakeAudio.prototype.removeEventListener = function () {};
win.HTMLAudioElement = FakeAudio;
// SpeechSynthesis mock for the speak guard.
let speaks = 0;
win.speechSynthesis = { speak() { speaks++; }, resume() {}, cancel() {} };
const mod = { exports: {} };
new Function('module', 'exports', 'window', 'document', 'navigator', src)(mod, mod.exports, win, doc, nav);
const AudioCore = mod.exports;
const fire = (ev) => (handlers[ev] || []).forEach((h) => h({}));

assert.strictEqual(typeof AudioCore.getGestureEpoch, 'function', 'gesture epoch API must be exported');
assert.strictEqual(typeof AudioCore.isPostStopArmed, 'function', 'post-stop armed API must be exported');

// Arm via gesture; context + master built.
fire('pointerdown');
const ctx = AudioCore.getContext();
assert.ok(ctx && theCtx === ctx);
ctx.state = 'running';
const masterGain = ctx.__gains[0];
const MASTER_OPEN = 0.7 * AudioCore.LIMITER_LINEAR;
const buf = AudioCore.createSeamlessBuffer(ctx, 2, AudioCore.generateBrownNoise, 1, { crossfade: true });

// Baseline: explicit play works while armed.
const voice = AudioCore.createVoice(buf, true);
assert.ok(voice && voice.source.__started === 1, 'voice must start after gesture');
const rawLive = ctx.createBufferSource();
rawLive.buffer = ctx.createBuffer(1, 2048, ctx.sampleRate); rawLive.loop = true;
rawLive.start();
assert.strictEqual(rawLive.__started, 1, 'raw loop must start after gesture');
const el = new FakeAudio();
el.play();
assert.strictEqual(el.__plays, 1, 'HTMLAudio must play after gesture');
win.speechSynthesis.speak({});
assert.strictEqual(speaks, 1, 'TTS must speak after gesture');

// Pre-create (but do not start) sources, as a stored/prewarm graph would.
const staleRaw = ctx.createBufferSource();
staleRaw.buffer = ctx.createBuffer(1, 2048, ctx.sampleRate); staleRaw.loop = true;
const staleOsc = ctx.createOscillator();

// 1. Instant Stop: everything sounding stops, master closes, epochs stamp.
AudioCore.stopAllVoices();
assert.ok(voice.source.__stopped >= 1, 'Stop must stop voices');
assert.ok(rawLive.__stopped >= 1, 'Stop must stop raw loops');
assert.ok(el.__pauses >= 1, 'Stop must pause HTMLAudio elements');
assert.strictEqual(AudioCore.getStopEpoch(), AudioCore.getGestureEpoch(), 'stop must stamp the current gesture epoch');
assert.strictEqual(AudioCore.isPostStopArmed(), false, 'no fresh gesture since Stop: post-stop disarmed');

// 2. Delayed starters after Stop (no fresh gesture): ALL refused.
staleRaw.start();
assert.strictEqual(staleRaw.__started, 0, 'pre-Stop raw source must never start after Stop');
staleOsc.start();
assert.strictEqual(staleOsc.__started, 0, 'pre-Stop oscillator must never start after Stop');
const delayedVoice = AudioCore.createVoice(buf, true);
assert.strictEqual(delayedVoice, null, 'delayed createVoice after Stop must fail silent');
const freshRaw = ctx.createBufferSource(); // created AFTER stop, started with no new gesture
freshRaw.buffer = ctx.createBuffer(1, 2048, ctx.sampleRate); freshRaw.loop = true;
freshRaw.start();
assert.strictEqual(freshRaw.__started, 0, 'epoch gate: no start at all until next gesture');
const rampsBefore = masterGain.gain.__ramps.length;
AudioCore.getMasterOutput();
assert.ok(!masterGain.gain.__ramps.slice(rampsBefore).includes(MASTER_OPEN), 'build-time wiring after Stop must not reopen master');
el.play();
assert.strictEqual(el.__plays, 1, 'same-element delayed replay after Stop must be refused');
const freshEl = new FakeAudio(); // completion-tone fallback mints a fresh element per tone
freshEl.play();
assert.strictEqual(freshEl.__plays, 0, 'fresh-element play after Stop (no gesture) must be refused');
win.speechSynthesis.speak({});
assert.strictEqual(speaks, 1, 'timer-fired TTS repeat after Stop must be refused');

// 3. Fresh gesture re-arms: explicit new play works (reliable nature sounds).
fire('pointerdown');
assert.strictEqual(AudioCore.isPostStopArmed(), true, 'fresh gesture must re-arm after Stop');
const voice2 = AudioCore.createVoice(buf, true);
assert.ok(voice2 && voice2.source.__started === 1, 'explicit play after fresh gesture must sound');
assert.ok(masterGain.gain.__ramps.includes(MASTER_OPEN), 'play after fresh gesture must reopen master at user volume');
const freshRaw2 = ctx.createBufferSource();
freshRaw2.buffer = ctx.createBuffer(1, 2048, ctx.sampleRate); freshRaw2.loop = true;
freshRaw2.start();
assert.strictEqual(freshRaw2.__started, 1, 'fresh source after fresh gesture must start');
el.play();
assert.strictEqual(el.__plays, 2, 'same element after fresh gesture must play again');
freshEl.play();
assert.strictEqual(freshEl.__plays, 1, 'fresh element after fresh gesture must play');
win.speechSynthesis.speak({});
assert.strictEqual(speaks, 2, 'TTS after fresh gesture must speak again');

// 4. Stale pre-Stop sources stay refused even after the fresh gesture.
staleRaw.start();
assert.strictEqual(staleRaw.__started, 0, 'stale raw source must stay refused forever');
staleOsc.start();
assert.strictEqual(staleOsc.__started, 0, 'stale oscillator must stay refused forever');

// 5. Second Stop re-stamps and re-closes everything instantly.
AudioCore.stopAllVoices();
assert.ok(voice2.source.__stopped >= 1, 'second Stop must stop the new voice');
assert.ok(freshRaw2.__stopped >= 1, 'second Stop must stop the new raw loop');
assert.strictEqual(AudioCore.isPostStopArmed(), false, 'second Stop must disarm until next gesture');
const lateVoice = AudioCore.createVoice(buf, true);
assert.strictEqual(lateVoice, null, 'no voice may start after second Stop without a gesture');

console.log('audio_poststop_resurrection_guard: PASS (stale sources refused, delayed starters gated, fresh-gesture replay works)');
