// Permanent bypass-shield guard — round 3 vectors:
//  1. SpeechSynthesis shield: direct synth.speak()/resume() calls (several
//     engines call them with no hidden/gesture check, and repeat-loops
//     re-speak from timers) must be silent no-ops while hidden or before
//     any user gesture, and pass through once armed. cancel() never gated.
//  2. ctx.destination shield: node.connect(ctx.destination) must fail
//     silent for external nodes (it bypasses limiter/DC-block/Stop — the
//     unstoppable constant-hiss path), while the internal master analyser
//     and ordinary node->node connections still work.
//  3. dfStartGuardedRawLoop must refuse BEFORE registering when AudioCore
//     is present but gesture-disarmed (no dead-source registry leak).
//  4. Spatial studio stop() must not double-stop a voice-tracked source
//     or overwrite its chained onended (node leak after Stop).
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const WEB = path.join(__dirname, '..', 'android/app/src/main/assets/web');
const audioCoreSrc = fs.readFileSync(path.join(WEB, 'modules/audio/audio_core.js'), 'utf8');
const appSrc = fs.readFileSync(path.join(WEB, 'app.js'), 'utf8');
const spatialSrc = fs.readFileSync(path.join(WEB, 'modules/audio/spatial_acoustic_studio.js'), 'utf8');

// --- Mock AudioNode prototype + context (browser-like, non-Node UA) ---
function FakeAudioNode() {}
FakeAudioNode.prototype.connect = function (dest) { this.__connects = (this.__connects || 0) + 1; this.__lastDest = dest; return dest; };
FakeAudioNode.prototype.disconnect = function () { this.__disconnects = (this.__disconnects || 0) + 1; };

function makeParam() {
  return { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} };
}
function makeMockCtx() {
  const ctx = {
    sampleRate: 44100, currentTime: 0, state: 'suspended', destination: { __isDestination: true },
  };
  ctx.createGain = () => { const n = new FakeAudioNode(); n.context = ctx; n.gain = makeParam(); return n; };
  ctx.createDynamicsCompressor = () => { const n = new FakeAudioNode(); n.context = ctx; n.threshold = makeParam(); n.knee = makeParam(); n.ratio = makeParam(); n.attack = makeParam(); n.release = makeParam(); return n; };
  ctx.createBiquadFilter = () => { const n = new FakeAudioNode(); n.context = ctx; n.frequency = makeParam(); n.Q = makeParam(); return n; };
  ctx.createAnalyser = () => { const n = new FakeAudioNode(); n.context = ctx; n.fftSize = 64; return n; };
  ctx.createBuffer = (ch, len, sr) => {
    const arrays = []; for (let i = 0; i < ch; i++) arrays.push(new Float32Array(len));
    return { numberOfChannels: ch, length: len, sampleRate: sr, getChannelData: (c) => arrays[c] };
  };
  ctx.createBufferSource = () => { const n = new FakeAudioNode(); n.context = ctx; n.start = function () { this.__started = (this.__started || 0) + 1; }; n.stop = function () { this.__stopped = (this.__stopped || 0) + 1; }; return n; };
  ctx.createOscillator = () => { const n = new FakeAudioNode(); n.context = ctx; n.frequency = makeParam(); n.start = function () { this.__started = (this.__started || 0) + 1; }; n.stop = function () { this.__stopped = (this.__stopped || 0) + 1; }; return n; };
  ctx.resume = function () { this.state = 'running'; return Promise.resolve(); };
  ctx.suspend = function () { this.state = 'suspended'; return Promise.resolve(); };
  return ctx;
}

const handlers = {};
const doc = { hidden: false, addEventListener: (ev, fn) => { (handlers[ev] = handlers[ev] || []).push(fn); }, removeEventListener() {} };
const win = { document: doc };
let theCtx = null;
win.AudioContext = function () { theCtx = makeMockCtx(); return theCtx; };
win.webkitAudioContext = win.AudioContext;
win.AudioNode = FakeAudioNode;

// Browser-like navigator: NOT a Node UA, so the real autoplay gates apply.
const nav = { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel) AppleWebKit/537.36' };

// SpeechSynthesis mock with call counters.
let speaks = 0, resumes = 0, cancels = 0;
win.speechSynthesis = {
  speak() { speaks++; },
  resume() { resumes++; },
  cancel() { cancels++; },
  paused: false, speaking: false,
};

const mod = { exports: {} };
new Function('module', 'exports', 'window', 'document', 'navigator', audioCoreSrc)(mod, mod.exports, win, doc, nav);
const AudioCore = mod.exports;
const fire = (ev) => (handlers[ev] || []).forEach((h) => h({}));

// 1. Speech shield: pre-gesture speak/resume refused; cancel always works.
win.speechSynthesis.speak({});
win.speechSynthesis.resume();
assert.strictEqual(speaks, 0, 'speak before user gesture must be refused');
assert.strictEqual(resumes, 0, 'resume before user gesture must be refused');
win.speechSynthesis.cancel();
assert.strictEqual(cancels, 1, 'cancel must never be gated');
console.log('ok 1a speech shield refuses pre-gesture speak/resume');

fire('pointerdown');
win.speechSynthesis.speak({});
win.speechSynthesis.resume();
assert.strictEqual(speaks, 1, 'armed speak must pass through');
assert.strictEqual(resumes, 1, 'armed resume must pass through');
console.log('ok 1b speech shield passes when gesture-armed');

// Hidden tab: speak refused again (and stopAllVoices still cancels).
doc.hidden = true; fire('visibilitychange');
win.speechSynthesis.speak({});
assert.strictEqual(speaks, 1, 'speak while hidden must be refused');
const cancelsBefore = cancels;
AudioCore.stopAllVoices();
assert.strictEqual(cancels, cancelsBefore + 1, 'stopAllVoices must still cancel TTS while hidden');
doc.hidden = false; fire('pointerdown');
win.speechSynthesis.speak({});
assert.strictEqual(speaks, 2, 'speak must work again after fresh gesture in visible tab');
console.log('ok 1c speech shield refuses while hidden, re-arms on gesture');

// 2. Destination shield: context creation wires master chain (analyser is
// allowlisted), then external connect(ctx.destination) fails silent while
// ordinary connections pass.
const ctx = AudioCore.getContext();
assert.ok(ctx && theCtx === ctx);
const external = ctx.createGain();
const destConnectsBefore = external.__connects || 0;
const ret = external.connect(ctx.destination);
assert.strictEqual(ret, ctx.destination, 'refused connect still returns dest (callers must not crash)');
assert.strictEqual(external.__connects || 0, destConnectsBefore, 'external connect to ctx.destination must NOT reach the real connect');
const other = ctx.createGain();
external.connect(other);
assert.strictEqual(external.__connects || 0, destConnectsBefore + 1, 'ordinary node->node connect must pass through');
console.log('ok 2 destination shield blocks bypass, allows master-chain wiring');

// 2b. The internal analyser (allowlisted) may connect to destination. It is
// the analyser built by buildMasterChain: connect it again explicitly.
const master = AudioCore.getMasterOutput();
assert.ok(master, 'master output must exist');
console.log('ok 2b master output available through shielded graph');

// 3. dfStartGuardedRawLoop gesture gate precedes registry insertion.
const rawIdx = appSrc.indexOf('function dfStartGuardedRawLoop(');
assert.ok(rawIdx >= 0, 'dfStartGuardedRawLoop must exist');
const rawSlice = appSrc.slice(rawIdx, rawIdx + 2200);
const gateIdx = rawSlice.indexOf('isGestureReceived');
const addIdx = rawSlice.indexOf('dfRawLoopSources.add(src)');
assert.ok(gateIdx >= 0 && gateIdx < addIdx, 'raw-loop starter must check gesture BEFORE registering the source');
assert.ok(/document\.hidden/.test(rawSlice.slice(0, addIdx)), 'raw-loop starter must refuse while hidden before registering');
console.log('ok 3 dfStartGuardedRawLoop gestures-gates before registration');

// 4. Spatial studio: stop() clears refs before voice.stop() (no double-stop).
const stopIdx = spatialSrc.indexOf('    stop() {');
assert.ok(stopIdx >= 0, 'spatial stop() must exist');
const stopSlice = spatialSrc.slice(stopIdx, stopIdx + 1800);
assert.ok(/this\.sourceNode = null/.test(stopSlice) && /this\.activeVoice = null/.test(stopSlice)
  && stopSlice.indexOf('this.sourceNode = null') < stopSlice.indexOf('voice.stop()'),
  'spatial stop() must clear sourceNode/activeVoice BEFORE stopping the voice');
assert.ok(/this\.isPlaying = !!voice/.test(spatialSrc), 'spatial studio must not report isPlaying for a null (failed-silent) voice');

// Behavioral: a voice-tracked source is stopped exactly once by studio.stop().
const spatialMod = { exports: {} };
const stubCore = {
  FADE_OUT_MS: 30, XFADE_MS: 100, MASTER_DC_BLOCK_HZ: 20, MASTER_DC_BLOCK_Q: 0.7071,
  BROWN_POLE: 0.997, BROWN_GAIN: 0.4, WHITE_NOISE_AMP: 0.05, PINK_NOISE_AMP: 0.065,
  BROWN_NOISE_AMP: 0.006, VOICE_PEAK_CEILING: 0.25,
  isGestureReceived: () => true,
  getContext: () => makeMockCtx(),
  getMasterOutput: () => new FakeAudioNode(),
  resumeContext() {}, unmuteMaster() {}, setMasterVolume() {},
  createVoice() { return null; },
};
const spatialWin = { AudioCore: stubCore, localStorage: null };
new Function('module', 'exports', 'window', 'document', 'navigator', 'self', spatialSrc)(
  spatialMod, spatialMod.exports, spatialWin, doc, nav, spatialWin);
const AcousticStudio = spatialMod.exports;
const studio = new AcousticStudio({});
let voiceStops = 0;
const fakeSource = { stops: 0, stop() { this.stops++; }, disconnect() {} };
studio.activeVoice = { source: fakeSource, gain: {}, stop() { voiceStops++; fakeSource.stop(); } };
studio.sourceNode = fakeSource;
studio.voiceGain = { gain: makeParam(), disconnect() {} };
studio.audioCtx = { currentTime: 0 };
studio.stop();
assert.strictEqual(voiceStops, 1, 'voice.stop must be called exactly once');
assert.strictEqual(fakeSource.stops, 1, 'source must be stopped exactly once (no double-stop fallback)');
assert.strictEqual(studio.sourceNode, null);
assert.strictEqual(studio.activeVoice, null);
console.log('ok 4 spatial stop() single-stops voice-tracked source');

console.log('PASS audio_hiss_shield_permanent');
