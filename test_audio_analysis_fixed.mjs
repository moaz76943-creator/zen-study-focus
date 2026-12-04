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
  
  const bufferChannelData = new Map();
  
  function createBuffer(ch, len, sr) {
    const channelDataArrays = [];
    for (let i = 0; i < ch; i++) {
      channelDataArrays.push(new Float32Array(len));
    }
    const buffer = {
      numberOfChannels: ch,
      length: len,
      sampleRate: sr,
      getChannelData: (c) => channelDataArrays[c]
    };
    bufferChannelData.set(buffer, channelDataArrays);
    return buffer;
  }
  
  function createBufferSource() {
    return makeNode('BufferSourceNode');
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
    createBufferSource 
  };
}

function loadAudioCore() {
  const handlers = {};
  const doc = { addEventListener: (ev, fn) => { (handlers[ev] = handlers[ev] || []).push(fn); }, removeEventListener() {}, hidden: false };
  const sandbox = { console, Math, window: {}, document: doc, navigator: undefined, module: { exports: {} } };
  sandbox.window.document = doc;
  sandbox.window.AudioContext = function() {
    return makeMockCtx();
  };
  sandbox.window.webkitAudioContext = sandbox.window.AudioContext;
  const vmCtx = vm.createContext(sandbox);
  const src = fs.readFileSync(audioCorePath, 'utf8');
  const fn = new Function('module', 'exports', 'window', 'document', 'navigator', src);
  fn(sandbox.module, sandbox.module.exports, sandbox.window, doc, undefined);
  return { AudioCore: sandbox.module.exports, handlers, sandbox };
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

// Test 2: create seamless buffer with all noise types
console.log('\n--- Noise buffer stats (no crossfade) ---');
for (const gen of ['generateWhiteNoise', 'generatePinkNoise', 'generateBrownNoise']) {
  const buf = AudioCore.createSeamlessBuffer(ctx, 1, AudioCore[gen], 1, false);
  const s = analyzeBuffer(buf);
  console.log(`${gen}: mean=${s.mean.toFixed(8)} rms=${s.rms.toFixed(6)} peak=${s.peak.toFixed(4)}`);
}

// Test 3: crossfade continuity - WITHOUT crossfade (periodic-like)
console.log('\n--- Crossfade continuity test (no crossfade) ---');
const crossBuffer = AudioCore.createSeamlessBuffer(ctx, 1, AudioCore.generatePinkNoise, 1, false);
const crossData = crossBuffer.getChannelData(0);
const N = crossData.length;
console.log('Last 5 samples:', Array.from(crossData.slice(N-5)).map(x => x.toFixed(6)).join(', '));
console.log('First 5 samples:', Array.from(crossData.slice(0,5)).map(x => x.toFixed(6)).join(', '));
const jump = Math.abs(crossData[N-1] - crossData[0]);
console.log('Loop boundary jump (no crossfade):', jump.toFixed(6));

// Test 4: WITH crossfade (default)
console.log('\n--- Crossfade enabled test (default) ---');
const crossBuffer2 = AudioCore.createSeamlessBuffer(ctx, 1, AudioCore.generatePinkNoise, 1, { crossfade: true });
const crossData2 = crossBuffer2.getChannelData(0);
const N2 = crossData2.length;
console.log('Last 5 samples:', Array.from(crossData2.slice(N2-5)).map(x => x.toFixed(6)).join(', '));
console.log('First 5 samples:', Array.from(crossData2.slice(0,5)).map(x => x.toFixed(6)).join(', '));
const jump2 = Math.abs(crossData2[N2-1] - crossData2[0]);
console.log('Loop boundary jump (with crossfade):', jump2.toFixed(6));
const s3 = analyzeBuffer(crossBuffer2);
console.log('Stats: mean=' + s3.mean.toFixed(8) + ' rms=' + s3.rms.toFixed(6) + ' peak=' + s3.peak.toFixed(4));

// Test 5: Periodic buffer (sine waves) - for 40Hz/10Hz binaural
console.log('\n--- Periodic buffer test (40Hz binaural carrier) ---');
const periodBuffer = AudioCore.createPeriodicBuffer(ctx, 1, (channelData, sampleRate, durationSec) => {
  const data = channelData[0];
  const len = data.length;
  for (let i = 0; i < len; i++) {
    const t = i / sampleRate;
    data[i] = Math.sin(2 * Math.PI * 40 * t) * 0.1;
  }
}, 1);
const periodData = periodBuffer.getChannelData(0);
const N3 = periodData.length;
console.log('Last 5 samples:', Array.from(periodData.slice(N3-5)).map(x => x.toFixed(6)).join(', '));
console.log('First 5 samples:', Array.from(periodData.slice(0,5)).map(x => x.toFixed(6)).join(', '));
const jump3 = Math.abs(periodData[N3-1] - periodData[0]);
console.log('Loop boundary jump (periodic):', jump3.toFixed(6));
const s4 = analyzeBuffer(periodBuffer);
console.log('Stats: mean=' + s4.mean.toFixed(8) + ' rms=' + s4.rms.toFixed(6) + ' peak=' + s4.peak.toFixed(4));

// Test 6: 10Hz binaural beat (difference tone)
console.log('\n--- Periodic buffer test (10Hz binaural beat - 211Hz + 221Hz) ---');
const binauralBuffer = AudioCore.createPeriodicBuffer(ctx, 1, (channelData, sampleRate, durationSec) => {
  const data = channelData[0];
  const len = data.length;
  for (let i = 0; i < len; i++) {
    const t = i / sampleRate;
    // Binaural: left=211Hz, right=221Hz, beat=10Hz
    // For mono test, simulate the beat envelope
    data[i] = Math.sin(2 * Math.PI * 216 * t) * Math.cos(2 * Math.PI * 5 * t) * 0.1;
  }
}, 1);
const bData = binauralBuffer.getChannelData(0);
const N4 = bData.length;
console.log('Last 5 samples:', Array.from(bData.slice(N4-5)).map(x => x.toFixed(6)).join(', '));
console.log('First 5 samples:', Array.from(bData.slice(0,5)).map(x => x.toFixed(6)).join(', '));
const jump4 = Math.abs(bData[N4-1] - bData[0]);
console.log('Loop boundary jump (binaural):', jump4.toFixed(6));
const s5 = analyzeBuffer(binauralBuffer);
console.log('Stats: mean=' + s5.mean.toFixed(8) + ' rms=' + s5.rms.toFixed(6) + ' peak=' + s5.peak.toFixed(4));

// Test 7: Voice creation and stop
console.log('\n--- Voice creation test ---');
const voice = AudioCore.createVoice(crossBuffer, true);
console.log('Voice created:', !!voice);
if (voice) {
  console.log('Voice has source/gain/stop:', !!voice.source, !!voice.gain, !!voice.stop);
  voice.stop();
  console.log('Voice stopped');
}

// Test 8: Master volume control
console.log('\n--- Master volume test ---');
AudioCore.setMasterVolume(0.5);
console.log('setMasterVolume(0.5) ok');
AudioCore.muteMaster(true);
console.log('muteMaster(true) ok');
AudioCore.muteMaster(false);
console.log('muteMaster(false) ok');

// Test 9: Multiple voices stacked
console.log('\n--- Multiple voices stacked test ---');
const voice1 = AudioCore.createVoice(crossBuffer, true, 0.25);
const voice2 = AudioCore.createVoice(crossBuffer, true, 0.25);
const voice3 = AudioCore.createVoice(crossBuffer, true, 0.25);
const voice4 = AudioCore.createVoice(crossBuffer, true, 0.25);
console.log('4 voices created');
AudioCore.stopAllVoices();
console.log('stopAllVoices called');

// Test 10: Check master chain config
console.log('\n--- Master chain config ---');
console.log('LIMITER_LINEAR:', AudioCore.LIMITER_LINEAR);
console.log('MASTER_HEADROOM:', AudioCore.MASTER_HEADROOM);
console.log('VOICE_PEAK_CEILING:', AudioCore.VOICE_PEAK_CEILING);
console.log('MASTER_LIMITER_THRESHOLD_DB:', AudioCore.MASTER_LIMITER_THRESHOLD_DB);
console.log('MASTER_DC_BLOCK_HZ:', AudioCore.MASTER_DC_BLOCK_HZ);
console.log('MASTER_DC_BLOCK_Q:', AudioCore.MASTER_DC_BLOCK_Q);
console.log('XFADE_MS:', AudioCore.XFADE_MS);
console.log('FADE_IN_MS:', AudioCore.FADE_IN_MS);
console.log('FADE_OUT_MS:', AudioCore.FADE_OUT_MS);
console.log('BROWN_NOISE_AMP:', AudioCore.BROWN_NOISE_AMP);
console.log('WHITE_NOISE_AMP:', AudioCore.WHITE_NOISE_AMP);
console.log('PINK_NOISE_AMP:', AudioCore.PINK_NOISE_AMP);
console.log('BROWN_POLE:', AudioCore.BROWN_POLE);
console.log('BROWN_GAIN:', AudioCore.BROWN_GAIN);

console.log('\n=== ALL ANALYSIS TESTS COMPLETE ===');