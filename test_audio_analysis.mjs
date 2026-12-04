import fs from 'fs';
import path from 'path';
import vm from 'vm';

const root = '/home/runner/work/zen-study-focus/zen-study-focus';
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
  return { sampleRate, currentTime: 0, state: 'running', destination: {}, createGain: () => makeNode('GainNode'), createDynamicsCompressor: () => makeNode('DynamicsCompressorNode'), createBiquadFilter: () => makeNode('BiquadFilterNode'), createAnalyser: () => makeNode('AnalyserNode'), createBuffer: (ch, len, sr) => ({ numberOfChannels: ch, length: len, sampleRate: sr, getChannelData: (c) => new Float32Array(len) }), createBufferSource: () => makeNode('BufferSourceNode') };
}

function loadAudioCore() {
  const handlers = {};
  const doc = { addEventListener: (ev, fn) => { (handlers[ev] = handlers[ev] || []).push(fn); }, removeEventListener() {}, hidden: false };
  const sandbox = { console, Math, window: {}, document: doc, navigator: undefined };
  sandbox.window.document = doc;
  // Add AudioContext to window for audio_core.js
  sandbox.window.AudioContext = function() {
    return makeMockCtx();
  };
  sandbox.window.webkitAudioContext = sandbox.window.AudioContext;
  const vmCtx = vm.createContext(sandbox);
  const src = fs.readFileSync(audioCorePath, 'utf8');
  const moduleObj = { exports: null };
  const fn = new Function('module', 'exports', 'window', 'document', 'navigator', src);
  fn(moduleObj, moduleObj.exports, sandbox.window, doc, undefined);
  return { AudioCore: moduleObj.exports, handlers, sandbox };
}

const { AudioCore, handlers, sandbox } = loadAudioCore();
console.log('AudioCore loaded:', typeof AudioCore);

// Test 1: zero-autoplay - getContext should throw without gesture
try {
  AudioCore.getContext();
  console.log('FAIL: getContext should throw without gesture');
} catch (e) {
  console.log('PASS: getContext throws without gesture:', e.message);
}

// Simulate gesture by firing captured pointerdown handlers
handlers.pointerdown?.forEach(h => h({}));
console.log('gestureReceived after gesture:', AudioCore.isGestureReceived());

const ctx = AudioCore.getContext();
console.log('ctx created:', !!ctx);

// Test 2: create seamless buffer with brown noise, check DC and peak
const buffer = AudioCore.createSeamlessBuffer(ctx, 1, AudioCore.generateBrownNoise, 1, false);
console.log('buffer created:', !!buffer, 'length:', buffer ? buffer.length : 0);

function analyzeBuffer(buffer) {
  const data = buffer.getChannelData(0);
  let sum = 0;
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < data.length; i++) {
    sum += data[i];
    const abs = Math.abs(data[i]);
    if (abs > peak) peak = abs;
    sumSq += data[i] * data[i];
  }
  const mean = sum / data.length;
  const rms = Math.sqrt(sumSq / data.length);
  return { mean, rms, peak };
}

const stats = analyzeBuffer(buffer);
console.log('Brown buffer stats: mean=' + stats.mean.toFixed(8) + ' rms=' + stats.rms.toFixed(6) + ' peak=' + stats.peak.toFixed(4));

for (const gen of ['generateWhiteNoise', 'generatePinkNoise', 'generateBrownNoise']) {
  const buf = AudioCore.createSeamlessBuffer(ctx, 1, AudioCore[gen], 1, false);
  const s = analyzeBuffer(buf);
  console.log(`${gen}: mean=${s.mean.toFixed(8)} rms=${s.rms.toFixed(6)} peak=${s.peak.toFixed(4)}`);
}

// Test 3: crossfade continuity
console.log('\n--- Crossfade continuity test ---');
const crossBuffer = AudioCore.createSeamlessBuffer(ctx, 1, AudioCore.generatePinkNoise, 1, false);
const crossData = crossBuffer.getChannelData(0);
const N = crossData.length;
console.log('Last 5 samples:', Array.from(crossData.slice(N-5)).map(x => x.toFixed(6)).join(', '));
console.log('First 5 samples:', Array.from(crossData.slice(0,5)).map(x => x.toFixed(6)).join(', '));
const jump = Math.abs(crossData[N-1] - crossData[0]);
console.log('Loop boundary jump:', jump.toFixed(6));

// Test 4: OGG processing path
console.log('\n--- createSeamlessOggBuffer test ---');
const fakeDecoded = ctx.createBuffer(1, 44100, 44100);
const fakeData = fakeDecoded.getChannelData(0);
for (let i = 0; i < fakeData.length; i++) {
  fakeData[i] = 0.01 + 0.5 * Math.sin(2 * Math.PI * 440 * i / 44100) + (Math.random() - 0.5) * 0.1;
}
const seamlessOgg = AudioCore.createSeamlessOggBuffer(ctx, fakeDecoded);
const s2 = analyzeBuffer(seamlessOgg);
console.log('OGG processed: mean=' + s2.mean.toFixed(8) + ' rms=' + s2.rms.toFixed(6) + ' peak=' + s2.peak.toFixed(4));

// Test 5: Voice creation and stop
console.log('\n--- Voice creation test ---');
const voice = AudioCore.createVoice(crossBuffer, true);
console.log('Voice created:', !!voice);
if (voice) {
  console.log('Voice has source/gain/stop:', !!voice.source, !!voice.gain, !!voice.stop);
  voice.stop();
  console.log('Voice stopped');
}

// Test 6: Master volume control
console.log('\n--- Master volume test ---');
AudioCore.setMasterVolume(0.5);
console.log('setMasterVolume(0.5) ok');
AudioCore.muteMaster(true);
console.log('muteMaster(true) ok');
AudioCore.muteMaster(false);
console.log('muteMaster(false) ok');

console.log('\n=== ALL ANALYSIS TESTS COMPLETE ===');
