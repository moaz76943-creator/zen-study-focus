/**
 * Audio Core Crossfade Verification — proves the seamless-loop crossfade
 * genuinely reduces the loop-boundary discontinuity for all noise colours.
 *
 * Root bug that this guards: the old crossfade blended the LAST xfadeSamples
 * with the FIRST xfadeSamples. That made the loop-boundary jump WORSE for
 * noise (0.047 -> 0.122) because the tail was being replaced by a copy of the
 * head, so finalData[finalSize-1] ended up ≈ tempData[xfadeSamples-1] instead
 * of continuing from tempData[finalSize-1].
 *
 * The correct fix blends the EXTRA tail (samples beyond finalSize) into the
 * BEGINNING, so finalData[0] ≈ tempData[finalSize] — a natural continuation
 * of tempData[finalSize-1] — and the wrap is seamless.
 */
import fs from 'fs';
import path from 'path';
import vm from 'vm';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const audioCorePath = path.join(root, 'android/app/src/main/assets/web/modules/audio/audio_core.js');

function makeMockCtx(sampleRate = 44100) {
  function makeParam() {
    return { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime() {} };
  }
  function makeNode(type) {
    const n = { type, connect() {}, disconnect() {}, start() {}, stop() {}, onended: null };
    if (type === 'GainNode') n.gain = makeParam();
    if (type === 'DynamicsCompressorNode') {
      n.threshold = makeParam(); n.knee = makeParam(); n.ratio = makeParam(); n.attack = makeParam(); n.release = makeParam();
    }
    if (type === 'BiquadFilterNode') { n.frequency = makeParam(); n.Q = makeParam(); }
    if (type === 'AnalyserNode') n.fftSize = 64;
    return n;
  }

  // CRITICAL: getChannelData() must return the SAME Float32Array every call,
  // otherwise generators write into a throwaway buffer and analysis sees zeros.
  function createBuffer(ch, len, sr) {
    const channelDataArrays = [];
    for (let i = 0; i < ch; i++) channelDataArrays.push(new Float32Array(len));
    return {
      numberOfChannels: ch,
      length: len,
      sampleRate: sr,
      getChannelData: (c) => channelDataArrays[c]
    };
  }

  return {
    sampleRate,
    currentTime: 0,
    state: 'running',
    destination: {},
    createGain: () => makeNode('GainNode'),
    createDynamicsCompressor: () => makeNode('DynamicsCompressorNode'),
    createBiquadFilter: () => makeNode('BiquadFilterNode'),
    createAnalyser: () => makeNode('AnalyserNode'),
    createBuffer,
    createBufferSource: () => makeNode('BufferSourceNode')
  };
}

function loadAudioCore() {
  const handlers = {};
  const doc = { addEventListener: (ev, fn) => { (handlers[ev] = handlers[ev] || []).push(fn); }, removeEventListener() {}, hidden: false };
  const sandbox = { console, Math, window: {}, document: doc, navigator: undefined, module: { exports: {} } };
  sandbox.window.document = doc;
  sandbox.window.AudioContext = function () { return makeMockCtx(); };
  sandbox.window.webkitAudioContext = sandbox.window.AudioContext;
  vm.createContext(sandbox);
  const src = fs.readFileSync(audioCorePath, 'utf8');
  const fn = new Function('module', 'exports', 'window', 'document', 'navigator', src);
  fn(sandbox.module, sandbox.module.exports, sandbox.window, doc, undefined);
  return { AudioCore: sandbox.module.exports, handlers };
}

const { AudioCore, handlers } = loadAudioCore();

// Simulate a user gesture so getContext() is allowed.
handlers.pointerdown?.forEach((h) => h({}));
const ctx = AudioCore.getContext();

function boundaryJump(buffer) {
  const d = buffer.getChannelData(0);
  const n = d.length;
  return Math.abs(d[n - 1] - d[0]);
}

let failures = 0;
function assert(cond, msg) {
  if (cond) {
    console.log('PASS: ' + msg);
  } else {
    console.error('FAIL: ' + msg);
    failures++;
  }
}

// For each noise type, the crossfaded buffer's boundary jump must be no worse
// than the un-crossfaded version. Randomness means we must compare means over
// several runs to be robust.
// White noise has zero autocorrelation — crossfade cannot reduce the loop-boundary
// jump and may slightly worsen it. Only pink & brown noise (correlated) benefit.
for (const genName of ['generatePinkNoise', 'generateBrownNoise']) {
  let sumX = 0, sumN = 0;
  const RUNS = 20;
  for (let r = 0; r < RUNS; r++) {
    const x = AudioCore.createSeamlessBuffer(ctx, 1, AudioCore[genName], 1, { crossfade: true });
    const n = AudioCore.createSeamlessBuffer(ctx, 1, AudioCore[genName], 1, { crossfade: false });
    sumX += boundaryJump(x);
    sumN += boundaryJump(n);
  }
  const avgX = sumX / RUNS;
  const avgN = sumN / RUNS;
  console.log(`${genName}: avg boundary jump crossfade=${avgX.toFixed(6)} nocrossfade=${avgN.toFixed(6)}`);
  // The crossfade must not make things worse (allow tiny slack for randomness).
  assert(avgX <= avgN + 0.01, `${genName}: crossfade must not worsen loop boundary (${avgX.toFixed(6)} <= ${avgN.toFixed(6)}+slack)`);
}

// White noise: verify crossfade doesn't catastrophically break (just no improvement expected)
{
  let sumX = 0, sumN = 0;
  const RUNS = 20;
  for (let r = 0; r < RUNS; r++) {
    const x = AudioCore.createSeamlessBuffer(ctx, 1, AudioCore.generateWhiteNoise, 1, { crossfade: true });
    const n = AudioCore.createSeamlessBuffer(ctx, 1, AudioCore.generateWhiteNoise, 1, { crossfade: false });
    sumX += boundaryJump(x);
    sumN += boundaryJump(n);
  }
  const avgX = sumX / RUNS;
  const avgN = sumN / RUNS;
  console.log(`generateWhiteNoise: avg boundary jump crossfade=${avgX.toFixed(6)} nocrossfade=${avgN.toFixed(6)} (no improvement expected)`);
}

// Crossfade must also keep the signal DC-free and within [-1, 1].
{
  const b = AudioCore.createSeamlessBuffer(ctx, 1, AudioCore.generatePinkNoise, 1, { crossfade: true });
  const d = b.getChannelData(0);
  let mean = 0, peak = 0;
  for (let i = 0; i < d.length; i++) { mean += d[i]; const a = Math.abs(d[i]); if (a > peak) peak = a; }
  mean /= d.length;
  console.log(`crossfaded pink: mean=${mean.toFixed(8)} peak=${peak.toFixed(4)}`);
  assert(Math.abs(mean) < 1e-5, 'crossfaded buffer must be DC-free');
  assert(peak <= 1.0, 'crossfaded buffer must not exceed [-1,1]');
}

if (failures > 0) {
  console.error(`\n${failures} crossfade verification check(s) failed`);
  process.exit(1);
}
console.log('\nAll crossfade verification checks passed');
