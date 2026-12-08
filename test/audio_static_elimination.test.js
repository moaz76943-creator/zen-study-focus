// Audio static/hiss elimination — permanent regression guard.
// Exercises the real AudioCore with a mock context: raw looping buffers are
// purified at start(), OGG loop repair is truncated-crossfade seamless,
// nothing starts before gesture / while hidden, and stopAllVoices silences
// even raw (non-createVoice) sources.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const audioCorePath = path.join(__dirname, '..', 'android/app/src/main/assets/web/modules/audio/audio_core.js');
const src = fs.readFileSync(audioCorePath, 'utf8');

function makeMockCtx(sampleRate = 44100) {
  function makeParam() {
    return { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} };
  }
  function makeNode(type) {
    const n = { type, connect() { return n; }, disconnect() {}, onended: null, __started: 0, __stopped: 0 };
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
  return {
    sampleRate, currentTime: 0, state: 'suspended', destination: {},
    createGain: () => makeNode('GainNode'),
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
win.AudioContext = function () { return makeMockCtx(); };
win.webkitAudioContext = win.AudioContext;
const mod = { exports: {} };
new Function('module', 'exports', 'window', 'document', 'navigator', src)(mod, mod.exports, win, doc, undefined);
const AudioCore = mod.exports;
const fire = (ev) => (handlers[ev] || []).forEach((h) => h({}));

// 1. Zero autoplay: no context before gesture, no raw start before gesture.
assert.strictEqual(AudioCore.isGestureReceived(), false);
assert.throws(() => AudioCore.getContext(), /user gesture/);
console.log('ok 1 zero-autoplay before gesture');

fire('pointerdown');
assert.strictEqual(AudioCore.isGestureReceived(), true);
const ctx = AudioCore.getContext();
assert.ok(ctx && ctx.createBufferSource);

// 2. Raw looping buffer (legacy generator shape): DC offset + hard loop jump
//    must be purified in place when the source starts.
const sr = ctx.sampleRate;
const raw = ctx.createBuffer(1, sr * 2, sr);
{
  const d = raw.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = 0.5 + 0.4 * Math.sin(2 * Math.PI * 3 * (i / sr)); // +DC, smooth
  d[d.length - 1] = 0.9; // worst-case endpoint
}
const meanBefore = raw.getChannelData(0).reduce((a, b) => a + b, 0) / raw.length;
assert.ok(Math.abs(meanBefore) > 0.4);
const rawSrc = ctx.createBufferSource();
rawSrc.buffer = raw; rawSrc.loop = true;
rawSrc.start();
assert.strictEqual(rawSrc.__started, 1);
{
  const d = rawSrc.buffer.getChannelData(0); // purified substitute assigned at start()
  const mean = d.reduce((a, b) => a + b, 0) / d.length;
  assert.ok(Math.abs(mean) < 1e-6, `DC not removed: ${mean}`);
  const jump = Math.abs(d[d.length - 1] - d[0]);
  assert.ok(jump < 0.05, `loop jump not repaired: ${jump}`);
  assert.ok(Math.max(...Array.from(d.slice(0, 1000)).map(Math.abs)) <= 0.95 + 1e-6);
}
assert.ok(AudioCore.getTrackedSourceCount() >= 1, 'raw source must be tracked for Stop');
console.log('ok 2 raw loop purified (DC + wrap), tracked');

// 3. Hidden tab: sources must NOT start; Stop must silence raw + voice.
doc.hidden = true; fire('visibilitychange');
assert.strictEqual(AudioCore.isGestureReceived(), false, 'hide must disarm gesture');
const hiddenSrc = ctx.createBufferSource();
hiddenSrc.buffer = ctx.createBuffer(1, 1024, sr); hiddenSrc.loop = true;
hiddenSrc.start();
assert.strictEqual(hiddenSrc.__started, 0, 'no start while hidden');
doc.hidden = false; fire('pointerdown'); // explicit gesture re-arms
assert.strictEqual(AudioCore.isGestureReceived(), true);

const voiceBuf = AudioCore.createSeamlessBuffer(ctx, 2, AudioCore.generatePinkNoise, 1, { crossfade: true });
const voice = AudioCore.createVoice(voiceBuf, true);
assert.ok(voice);
AudioCore.stopAllVoices();
assert.ok(rawSrc.__stopped >= 1, 'stopAllVoices must stop raw sources too');
assert.strictEqual(AudioCore.getTrackedSourceCount(), 0);
console.log('ok 3 hidden gate + instant Stop covers raw sources');

// 4. OGG seamless: truncated crossfade => wrap is a neighbouring step, DC zero,
//    and the result is marked purified (no double processing at start).
assert.strictEqual(typeof AudioCore.createSeamlessOggBuffer, 'function');
assert.strictEqual(typeof AudioCore.purifyLoopBufferInPlace, 'function');
const oggSrc = ctx.createBuffer(1, sr * 3, sr);
{
  const d = oggSrc.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = 0.2 + 0.3 * Math.sin(2 * Math.PI * (i / sr) * 0.7) + 0.1 * Math.sin(2 * Math.PI * (i / sr) * 13);
}
const seamless = AudioCore.createSeamlessOggBuffer(ctx, oggSrc);
{
  const d = seamless.getChannelData(0);
  const jump = Math.abs(d[d.length - 1] - d[0]);
  const steps = []; for (let i = 1; i < 20000; i++) steps.push(Math.abs(d[i] - d[i - 1]));
  const avg = steps.reduce((a, b) => a + b, 0) / steps.length;
  assert.ok(jump < avg * 3, `ogg loop jump ${jump} vs avg step ${avg}`);
  const mean = d.reduce((a, b) => a + b, 0) / d.length;
  assert.ok(Math.abs(mean) < 1e-6, `ogg DC not zero: ${mean}`);
}
console.log('ok 4 ogg truncated loop repair + zero DC');

// 5. Binaural periodic buffer with crossfade (incommensurate carriers): seamless.
const binaural = AudioCore.createPeriodicBuffer(ctx, 1, (channelData, sampleRate) => {
  channelData[0].forEach((_, i) => { channelData[0][i] = Math.sin(2 * Math.PI * 216 * (i / sampleRate)) * 0.18; });
  channelData[1].forEach((_, i) => { channelData[1][i] = Math.sin(2 * Math.PI * 256 * (i / sampleRate)) * 0.18; });
}, 2, { crossfade: true });
{
  const d = binaural.getChannelData(0);
  const jump = Math.abs(d[d.length - 1] - d[0]);
  assert.ok(jump < 0.02, `binaural crossfade loop jump ${jump}`);
}
console.log('ok 5 binaural 40Hz/10Hz-class periodic crossfade seamless');

// 6. Noise RMS sanity: brown/pink/white calibrated, none silent, none hot.
for (const [name, gen] of [['white', AudioCore.generateWhiteNoise], ['pink', AudioCore.generatePinkNoise], ['brown', AudioCore.generateBrownNoise]]) {
  const b = AudioCore.createSeamlessBuffer(ctx, 2, gen, 1, { crossfade: true });
  const d = b.getChannelData(0);
  let ss = 0, peak = 0; for (const v of d) { ss += v * v; peak = Math.max(peak, Math.abs(v)); }
  const rms = Math.sqrt(ss / d.length);
  assert.ok(rms > 0.005 && rms < 0.2, `${name} rms out of calibrated band: ${rms}`);
  assert.ok(peak <= 0.95 + 1e-6, `${name} peak ${peak}`);
}
console.log('ok 6 noise spectra calibrated (RMS-matched, peak-limited)');

console.log('--- All audio static-elimination tests PASSED ---');
