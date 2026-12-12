// Permanent hiss-elimination guard — round 2 vectors:
//  1. AudioCore.getContext() must REFUSE the existing singleton while
//     gesture-disarmed (hidden/pagehide/freeze), not hand a live context to
//     satellites that then wire graphs into a background tab.
//  2. stopAllVoices() must cancel SpeechSynthesis (TTS bypasses the Web
//     Audio graph, so without this it talks through Stop / in hidden tabs).
//  3. HTMLAudio registry must survive pause→play cycles (persistent
//     untracking listeners, not consumed {once:true} ones) so instant Stop
//     still silences a re-played element.
//  4. Async starters (app.js dfPlayNatureSound / session chime, sound tiles,
//     sovereign_ambient_dsp loops/bells) must re-check hidden + AudioCore
//     stop generation AFTER their awaits — no resurrection after Stop.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const WEB = path.join(__dirname, '..', 'android/app/src/main/assets/web');
const audioCoreSrc = fs.readFileSync(path.join(WEB, 'modules/audio/audio_core.js'), 'utf8');
const appSrc = fs.readFileSync(path.join(WEB, 'app.js'), 'utf8');
const ambientSrc = fs.readFileSync(path.join(WEB, 'modules/sovereign_ambient_dsp.js'), 'utf8');

// --- Behavioral harness (mirrors audio_static_elimination.test.js) ---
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
const doc = { hidden: false, addEventListener: (ev, fn) => { (handlers[ev] = handlers[ev] || []).push(fn); }, removeEventListener() {} };
const win = { document: doc };
win.AudioContext = function () { return makeMockCtx(); };
win.webkitAudioContext = win.AudioContext;

// Fake HTMLAudioElement + speechSynthesis on the factory global (= window).
let speechCancels = 0;
win.speechSynthesis = { cancel() { speechCancels++; }, speak() {}, paused: false, speaking: false };
function FakeAudioEl() { this.__plays = 0; this.__pauses = 0; this._ls = {}; }
FakeAudioEl.prototype.play = function () { this.__plays++; return Promise.resolve(); };
FakeAudioEl.prototype.pause = function () { this.__pauses++; };
FakeAudioEl.prototype.addEventListener = function (ev, fn) { (this._ls[ev] = this._ls[ev] || []).push(fn); };
FakeAudioEl.prototype.__fire = function (ev) { (this._ls[ev] || []).slice().forEach((f) => f()); };
win.HTMLAudioElement = FakeAudioEl;

const mod = { exports: {} };
new Function('module', 'exports', 'window', 'document', 'navigator', audioCoreSrc)(mod, mod.exports, win, doc, undefined);
const AudioCore = mod.exports;
const fire = (ev) => (handlers[ev] || []).forEach((h) => h({}));

// 1. Existing-context gate: armed → hidden → getContext refuses → re-arm works.
fire('pointerdown');
const ctx = AudioCore.getContext();
assert.ok(ctx && ctx.createBufferSource, 'armed getContext must return the singleton');
doc.hidden = true; fire('visibilitychange');
assert.strictEqual(AudioCore.isGestureReceived(), false);
assert.throws(() => AudioCore.getContext(), /user gesture/,
  'getContext must refuse the EXISTING context while disarmed (hidden tab)');
console.log('ok 1 existing-context gate while hidden');
doc.hidden = false; fire('pointerdown');
assert.strictEqual(AudioCore.getContext(), ctx, 'fresh gesture re-arms and returns the same singleton');
console.log('ok 1b gesture re-arm restores the same context');

// 2. stopAllVoices cancels TTS.
const before = speechCancels;
AudioCore.stopAllVoices();
assert.strictEqual(speechCancels, before + 1, 'stopAllVoices must cancel speechSynthesis');
console.log('ok 2 stopAllVoices cancels TTS');

// 3. HTMLAudio pause→play→Stop: element stays registered across pauses.
const el = new FakeAudioEl();
el.play();
assert.strictEqual(el.__plays, 1, 'armed HTMLAudio play must pass through');
el.__fire('pause'); // first pause consumed a {once:true} listener in the old code
el.pause();
el.play(); // re-played element must be tracked again
assert.strictEqual(el.__plays, 2);
AudioCore.stopAllVoices();
assert.ok(el.__pauses >= 2, `re-played element must be silenced by Stop (pauses=${el.__pauses})`);
console.log('ok 3 HTMLAudio re-play stays stoppable');

// 4. Async-starter guards in production sources (behavioral wiring is covered
//    by audio_static_elimination / resurrection suites; here we pin the
//    after-await re-checks so they cannot silently regress).
function sliceBetween(s, a, b) {
  const i = s.indexOf(a); assert.ok(i >= 0, `marker missing: ${a}`);
  const j = s.indexOf(b, i); assert.ok(j > i, `end marker missing after: ${a}`);
  return s.slice(i, j);
}
const nature = sliceBetween(appSrc, 'window.dfPlayNatureSound = async function', 'window.dfGenerateNoiseBuffer');
const natureAwait = nature.indexOf('await window.dfEnsureAudioActive()');
assert.ok(natureAwait > 0, 'dfPlayNatureSound must await ensure-active');
const afterAwait = nature.slice(natureAwait);
assert.ok(/document\.hidden/.test(afterAwait) && /getStopGeneration\(\) !== natureStopGen/.test(afterAwait),
  'dfPlayNatureSound must re-check hidden + stop generation AFTER its await');
assert.ok(/isGestureReceived\(\).*return/.test(afterAwait), 'dfPlayNatureSound must re-check gesture after await');

const chime = sliceBetween(appSrc, 'window.dfPlaySessionCompletionChime = async function', 'const now = ctx.currentTime');
const chimeAfterAwait = chime.slice(chime.indexOf('await window.dfEnsureAudioActive()'));
assert.ok(/getStopGeneration\(\) !== chimeStopGen/.test(chimeAfterAwait) && /document\.hidden/.test(chimeAfterAwait),
  'session completion chime must re-check after its await');

const tile = sliceBetween(appSrc, 'function toggleSoundTile(', 'function stopAllAudio()');
assert.ok(/getStopGeneration\(\) !== tileStopGen/.test(tile), 'sound tile .then must abort on AudioCore stop');

const stopAll = appSrc.slice(appSrc.indexOf('function stopAllAudio()'), appSrc.indexOf('function stopAllAudio()') + 3500);
assert.ok(/speechSynthesis\.cancel\(\)/.test(stopAll), 'stopAllAudio must cancel TTS');
assert.ok(/dfStopWindChimesScheduler/.test(stopAll), 'stopAllAudio must stop the wind-chime scheduler');

const recover = appSrc.slice(appSrc.indexOf('window.dfRecoverAudioContextAfterPhoneCall = function()'), appSrc.indexOf('window.dfRecoverAudioContextAfterPhoneCall = function()') + 1500);
const recoverCode = recover.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
assert.ok(!/[^.\w]audioContextUserGestureReceived[^a-zA-Z]/.test(recoverCode),
  'phone-call recovery must not reference the undefined free variable');
assert.ok(/__dfAudioGestureReceived/.test(recover) && /document\.hidden/.test(recover),
  'phone-call recovery must require gesture + visibility');

const chimes = appSrc.slice(appSrc.lastIndexOf('window.SovereignChimes = (function() {'));
assert.ok((chimes.match(/document\.hidden\) return/g) || []).length >= 2,
  'SovereignChimes playZenBowl/playMilestoneArpeggio must refuse while hidden');
assert.ok(/try \{ return window\.AudioCore\.getContext\(\); \} catch/.test(chimes),
  'SovereignChimes getAudioContext must fail silent when AudioCore refuses');
assert.ok(/if \(!dest\) return/.test(chimes), 'SovereignChimes must not start an unwired osc');

const safeSpeak = sliceBetween(appSrc, 'window.dfSafeSpeakUtterance = function', 'var u = new SpeechSynthesisUtterance');
assert.ok(/document\.hidden/.test(safeSpeak), 'central TTS chokepoint must refuse while hidden');

assert.ok((ambientSrc.match(/getStopGeneration\(\) !== coreGen/g) || []).length >= 2,
  'sovereign_ambient_dsp loop + bell .then handlers must abort on AudioCore stop');
console.log('ok 4 async starters re-check hidden/stop after await (no resurrection)');

console.log('PASS audio_hiss_permanent_elimination');
