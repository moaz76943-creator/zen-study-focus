// Audio hiss hardening regression guard
// Covers the remaining constant-static/hiss vectors eliminated after the
// AudioCore unification:
//   1. Double-start crashes: AudioCore.createVoice already starts its
//      source; re-starting threw InvalidStateError in real browsers and
//      aborted bells/chimes mid-flight (singleton engine + Tibetan bell).
//   2. Legacy raw-loop synthesizers (dfSynthesize*/dfGenerate* family,
//      dfWindBreeze, dfWaterStreamDsp, dfCampfireDsp) started unstoppable,
//      unpurified loops straight at ctx.destination. Every raw start must
//      go through dfStartGuardedRawLoop and be stoppable via stopAllAudio.
//   3. Bare ctx.destination connects in dfRaindropDsp / dfAntiFatigueAudio
//      fail silent instead of bypassing limiter + DC block.
//   4. Zero-autoplay: hidden-tab refusal in resume helpers, the
//      SovereignAudioGuardian, and the HTMLAudio nature guard (which also
//      stops all channels when the tab hides).
//   5. stopAllAudio drains the raw-loop registry and HTMLAudio channels.

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const vm = require('vm');

const WEB_DIR = path.resolve(__dirname, '../android/app/src/main/assets/web');
const APP_JS = path.join(WEB_DIR, 'app.js');
const appJs = fs.readFileSync(APP_JS, 'utf8');

const failures = [];
function check(name, fn) {
  try {
    fn();
    console.log('PASS: ' + name);
  } catch (e) {
    console.error('FAIL: ' + name + ' - ' + e.message);
    failures.push({ name, error: e.message });
  }
}

// Strict source mock: real browsers throw InvalidStateError on double start.
function strictSource() {
  return {
    __starts: 0, __stops: 0, buffer: null, loop: false, onended: null,
    connect() {}, disconnect() {},
    start() { this.__starts++; if (this.__starts > 1) throw new Error('InvalidStateError: already started'); },
    stop() { this.__stops++; }
  };
}
function param() {
  return { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {} };
}

// 1a. Singleton engine chime: no double-start, no pre-stagger gain leak.
check('Singleton engine chime never re-starts a createVoice source', () => {
  const voices = [];
  const gainEvents = [];
  const fakeCore = {
    getContext: () => ({ currentTime: 10, sampleRate: 44100 }),
    createSeamlessBuffer: () => ({ fake: true }),
    createVoice: () => {
      const voice = { source: strictSource(), gain: { gain: param() } };
      const origSet = voice.gain.gain.setValueAtTime.bind(voice.gain.gain);
      voice.gain.gain.setValueAtTime = (v, t) => { gainEvents.push([v, t]); origSet(v, t); };
      voice.source.start(); // createVoice semantics: starts immediately
      voices.push(voice);
      return voice;
    }
  };
  global.window = { AudioCore: fakeCore };
  const enginePath = path.join(WEB_DIR, 'modules/core/web_audio_singleton_engine.js');
  delete require.cache[require.resolve(enginePath)];
  const engine = require(enginePath);
  engine.playSessionCompleteChime(); // must not throw
  assert.strictEqual(voices.length, 3, 'expected 3 chime voices');
  voices.forEach((v, i) => {
    assert.strictEqual(v.source.__starts, 1, `voice ${i} started exactly once`);
    assert.strictEqual(v.source.__stops, 1, `voice ${i} stop scheduled once`);
  });
  // Gain silenced from `now` (10) before every stagger point (10, 10.22, 10.44)
  assert(gainEvents.some(([v, t]) => v === 0.0001 && t === 10), 'voice gain must be silenced at now');
  delete global.window;
  delete require.cache[require.resolve(enginePath)];
});

// 1b. Tibetan bell: no double-start; voices route through bellFilter shapers.
check('Tibetan bell voices start once and route through bellFilter', () => {
  const start = appJs.indexOf('function dfTriggerTibetanSingingBell');
  const end = appJs.indexOf('\nfunction stopSoundTile', start);
  assert(start !== -1 && end !== -1, 'bell function not found');
  const voices = [];
  const sandbox = {
    console,
    setTimeout: (fn) => 0,
    ensureProceduralAudioContext: () => ({
      currentTime: 5, sampleRate: 44100,
      createBiquadFilter: () => ({ type: '', frequency: param(), connect() {}, disconnect() {} }),
      createGain: () => ({ gain: param(), connect() {}, disconnect() {} })
    }),
    window: {}
  };
  sandbox.window.AudioCore = {
    createSeamlessBuffer: () => ({ fake: true }),
    createVoice: (buffer, loop, targetGain, shapers) => {
      const voice = { source: strictSource(), gain: { gain: param() }, shapers };
      voice.source.start();
      voices.push(voice);
      return voice;
    }
  };
  sandbox.window.getSafeAudioDestination = () => ({});
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(appJs.slice(start, end), sandbox);
  const result = sandbox.dfTriggerTibetanSingingBell(0.65);
  assert.strictEqual(result.played, true, 'bell must play: ' + JSON.stringify(result));
  assert.strictEqual(voices.length, 5, 'expected 5 partial voices');
  voices.forEach((v, i) => {
    assert.strictEqual(v.source.__starts, 1, `partial ${i} started exactly once`);
    assert(Array.isArray(v.shapers) && v.shapers.length === 1, `partial ${i} must route through bellFilter shaper`);
  });
});

// 2. Raw synth family: every node/src/source start snow goes through the guard.
check('Legacy raw-loop synthesizers start only via dfStartGuardedRawLoop', () => {
  const guarded = (appJs.match(/dfStartGuardedRawLoop\(ctx, (node|src|source)\)/g) || []).length;
  assert(guarded >= 85, `expected >=85 guarded raw starts, found ${guarded}`);
  assert(!/noiseSource\.source\.start\(\)/.test(appJs), 'double-start after createNoiseSource must be gone');
  assert(!/voice\.source\.start\(/.test(appJs), 'double-start after AudioCore.createVoice must be gone');
  // stopAllAudio must drain the raw registry + stop HTMLAudio nature channels.
  const stopIdx = appJs.indexOf('function stopAllAudio()');
  const stopBody = appJs.slice(stopIdx, stopIdx + 6000);
  assert(stopBody.includes('dfRawLoopSources'), 'stopAllAudio must drain dfRawLoopSources');
  assert(stopBody.includes('ZenNatureAudio'), 'stopAllAudio must stop HTMLAudio nature channels');
  assert(stopBody.includes('dfWindBreeze'), 'stopAllAudio must stop dfWindBreeze');
});

// 2b. dfWindBreeze behavior: purified guarded start, no destination connect,
//     and stopAllAudio registry reaches it (via dfStartGuardedRawLoop slice).
check('dfWindBreeze starts guarded and never connects to ctx.destination', () => {
  const helperStart = appJs.indexOf('const dfRawLoopSources = new Set();');
  const helperEnd = appJs.indexOf('function createNoiseSource', helperStart);
  const breezeStart = appJs.indexOf('window.dfWindBreeze = {');
  const breezeEnd = appJs.indexOf('\n};', breezeStart) + 3;
  assert(helperStart !== -1 && breezeStart !== -1, 'helper/breeze slices not found');
  const sandbox = { console, document: { hidden: false }, window: {} };
  sandbox.window.AudioCore = { purifyBufferForLoop: (ctx, buf) => { buf.__purified = true; } };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(appJs.slice(helperStart, helperEnd) + '\n' + appJs.slice(breezeStart, breezeEnd), sandbox);
  const connectTargets = [];
  const destSentinel = { __destination: true };
  const srcNode = strictSource();
  srcNode.loop = true; srcNode.buffer = { __purified: false };
  const node = (extra) => Object.assign({ connect(t) { connectTargets.push(t); }, disconnect() {} }, extra);
  const ctx = {
    state: 'running', currentTime: 0, sampleRate: 8000, destination: destSentinel,
    createBuffer: (ch, len) => ({ getChannelData: () => new Float32Array(len) }),
    createBufferSource: () => srcNode,
    createBiquadFilter: () => node({ frequency: param(), Q: param(), type: '' }),
    createGain: () => node({ gain: param() })
  };
  // No masterGain, no _masterGain, no getSafeAudioDestination: old code fell
  // through to ctx.destination. New code must fail silent.
  sandbox.window.dfWindBreeze.playBreeze(ctx, null);
  assert(!connectTargets.includes(destSentinel), 'breeze gain must never connect to ctx.destination');
  assert.strictEqual(srcNode.__starts, 1, 'breeze source started exactly once via guard');
  assert.strictEqual(srcNode.buffer.__purified, true, 'breeze loop buffer must be purified before start');
  sandbox.window.dfWindBreeze.stopBreeze();
  assert(srcNode.__stops >= 1, 'stopBreeze must stop the source');
});

// 3. No bare destination fallbacks in the droplet/damping/breeze/stream/fire DSPs.
check('Droplet/damping/breeze/stream/fire DSPs have no ctx.destination fallback', () => {
  for (const name of ['dfRaindropDsp', 'dfAntiFatigueAudio', 'dfWindBreeze', 'dfWaterStreamDsp', 'dfCampfireDsp']) {
    const s = appJs.indexOf(`window.${name} = {`);
    assert(s !== -1, `${name} not found`);
    const body = appJs.slice(s, appJs.indexOf('\n};', s) + 3);
    assert(!/(?:\|\|\s*ctx\.destination|\.connect\([^)]*destination|connect\(dest[^)]*destination)/.test(body), `${name} must not fall back to ctx.destination`);
    assert(!/g\.connect\(masterGain \|\|/.test(body), `${name} must not use the old destination fallback chain`);
    assert(body.includes('document.hidden'), `${name} must refuse to start while hidden`);
  }
});

// 4a. Resume helpers refuse while hidden.
check('Resume helpers refuse while document is hidden', () => {
  const ensureIdx = appJs.indexOf('window.dfEnsureAudioContextActive = function');
  const ensureBody = appJs.slice(ensureIdx, ensureIdx + 700);
  assert(ensureBody.includes('document.hidden'), 'dfEnsureAudioContextActive must check document.hidden');
  const protectIdx = appJs.indexOf('window.dfProtectAudioContextResume = function');
  const protectBody = appJs.slice(protectIdx, protectIdx + 700);
  assert(protectBody.includes('document.hidden'), 'dfProtectAudioContextResume must check document.hidden');
  const guardianIdx = appJs.indexOf('async function attemptResume(triggerSource)');
  const guardianBody = appJs.slice(guardianIdx, guardianIdx + 900);
  assert(guardianBody.includes('document.hidden'), 'SovereignAudioGuardian.attemptResume must check document.hidden');
});

// 4b. Nature guard: hidden + no-gesture refusal, tab-hide stops channels.
check('Nature audio guard enforces zero-autoplay gates', () => {
  const guardPath = path.join(WEB_DIR, 'js/nature_audio_guard.js');
  const sound = {
    id: 'gentle_rain_cc0', title: 'Rain', license: 'CC0',
    sourceUrl: 'https://freesound.org/people/sample/sounds/12345/',
    localPath: 'audio/gentle_rain.ogg', approved_for_runtime: true,
    sha256: 'a'.repeat(64), licenseEvidenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/'
  };
  const timer = { isRunning: () => true };
  let factoryCalls = 0;
  const factory = () => { factoryCalls++; return { loop: false, play() {}, pause() {}, currentTime: 0 }; };

  // Hidden tab: must block before touching the factory.
  global.document = { hidden: true, addEventListener() {} };
  delete require.cache[require.resolve(guardPath)];
  let guard = require(guardPath);
  let res = guard.playSoundChannel(sound, factory, timer);
  assert.strictEqual(res.status, 'BLOCKED_DOCUMENT_HIDDEN');
  assert.strictEqual(factoryCalls, 0, 'factory must not run while hidden');

  // Visible but AudioCore present without gesture: must block.
  global.document = { hidden: false, addEventListener() {} };
  global.AudioCore = { isGestureReceived: () => false };
  delete require.cache[require.resolve(guardPath)];
  guard = require(guardPath);
  res = guard.playSoundChannel(sound, factory, timer);
  assert.strictEqual(res.status, 'BLOCKED_NO_USER_GESTURE');
  assert.strictEqual(factoryCalls, 0, 'factory must not run without gesture');

  // Gesture granted: plays normally.
  global.AudioCore = { isGestureReceived: () => true };
  delete require.cache[require.resolve(guardPath)];
  guard = require(guardPath);
  res = guard.playSoundChannel(sound, factory, timer);
  assert.strictEqual(res.status, 'PLAYING');
  assert.strictEqual(factoryCalls, 1);
  guard.stopAllSoundChannels();

  delete global.document;
  delete global.AudioCore;
  delete require.cache[require.resolve(guardPath)];
});

// 5. createNoiseSource fallback actually starts its source exactly once.
check('createNoiseSource fallback starts source (was silently never started)', () => {
  const fnStart = appJs.indexOf('function createNoiseSource');
  const fnEnd = appJs.indexOf('\nfunction dfTriggerTibetanSingingBell', fnStart);
  assert(fnStart !== -1 && fnEnd !== -1, 'createNoiseSource not found');
  const activeNoiseSources = new Set();
  const sandbox = {
    console,
    document: { hidden: false },
    activeNoiseSources,
    generateNoiseBuffer: () => ({ fake: true }),
    window: {} // no AudioCore -> fallback path
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(appJs.slice(fnStart, fnEnd), sandbox);
  const src = strictSource();
  const ctx = {
    currentTime: 0,
    createBufferSource: () => src,
    createGain: () => ({ gain: param(), connect() {} }),
    createBiquadFilter: () => ({ frequency: param(), Q: param(), connect() {} })
  };
  const voice = sandbox.createNoiseSource(ctx, 'pink', 0.2);
  assert(voice && voice.source === src, 'fallback must return the noise source bundle');
  assert.strictEqual(src.__starts, 1, 'fallback source must be started exactly once');
});

if (failures.length) {
  console.error(`\n${failures.length} audio hiss hardening check(s) FAILED`);
  process.exit(1);
}
console.log('\nAll audio hiss hardening checks PASSED');
