// OGG loop-seamless guard — permanent regression test.
//
// Shipped .ogg loops are played both through AudioCore (which applies a
// runtime truncated crossfade) AND through raw HTMLAudioElement loops
// (nature_audio_guard), which apply NO purification. The files themselves
// must therefore be seamless: per channel, near-zero DC, peaks under the
// ceiling, and a loop-boundary jump comparable to an ordinary neighbouring
// sample step (a jump many times the mean step is an audible click/thump
// on every loop — perceived as constant static/hiss).
//
// Measured defects this guards against (pre-repair, per-channel):
// campfire jump 6.0x mean step, waterfall 5.4x, night absolute jump 0.020.
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ASSETS_DIR = path.resolve(__dirname, '..', 'android/app/src/main/assets/web/audio');
const OGG_FILES = fs.readdirSync(ASSETS_DIR).filter((n) => n.toLowerCase().endsWith('.ogg')).sort();

const DC_MAX = 1e-4;        // repaired files measure <= 3.4e-05
const PEAK_MAX = 0.95;
const JUMP_ABS_MAX = 0.03;  // repaired files measure <= 0.027 (within natural slope)
const JUMP_STEP_MAX = 4;    // repaired files measure <= 3.1x mean step

function probe(file) {
  const out = execSync(
    `ffprobe -v error -select_streams a:0 -show_entries stream=channels,sample_rate -of json "${file}"`,
    { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }
  );
  const st = JSON.parse(out).streams[0];
  return { channels: parseInt(st.channels, 10), sampleRate: parseInt(st.sample_rate, 10) };
}

function decodeF32(file) {
  return execSync(
    `ffmpeg -v error -i "${file}" -f f32le -acodec pcm_f32le -`,
    { maxBuffer: 512 * 1024 * 1024 }
  );
}

const failures = [];
assertFilesLoopSeamless();

function assertFilesLoopSeamless() {
  if (!OGG_FILES.length) failures.push('no .ogg assets found');
  for (const name of OGG_FILES) {
    const file = path.join(ASSETS_DIR, name);
    let meta;
    try {
      meta = probe(file);
    } catch (e) {
      failures.push(`${name}: ffprobe failed: ${e.message}`);
      continue;
    }
    let buf;
    try {
      buf = decodeF32(file);
    } catch (e) {
      failures.push(`${name}: ffmpeg decode failed: ${e.message}`);
      continue;
    }
    const total = Math.floor(buf.length / 4);
    const frames = Math.floor(total / meta.channels);
    if (!frames) {
      failures.push(`${name}: empty decode`);
      continue;
    }
    const all = new Float32Array(total);
    for (let i = 0; i < total; i++) all[i] = buf.readFloatLE(i * 4);
    for (let ch = 0; ch < meta.channels; ch++) {
      let mean = 0;
      let peak = 0;
      for (let i = ch; i < frames * meta.channels; i += meta.channels) {
        const v = all[i];
        mean += v;
        const a = Math.abs(v);
        if (a > peak) peak = a;
      }
      mean /= frames;
      const at = (frame) => all[frame * meta.channels + ch];
      const jump = Math.abs(at(0) - at(frames - 1));
      const stepsN = Math.min(frames - 1, 300000);
      let stepSum = 0;
      for (let i = 1; i <= stepsN; i++) stepSum += Math.abs(at(i) - at(i - 1));
      const meanStep = stepSum / stepsN || 1e-9;
      if (Math.abs(mean) > DC_MAX) failures.push(`${name} ch${ch}: DC ${mean.toExponential(2)} > ${DC_MAX}`);
      if (peak > PEAK_MAX) failures.push(`${name} ch${ch}: peak ${peak.toFixed(3)} > ${PEAK_MAX}`);
      if (jump > JUMP_ABS_MAX) failures.push(`${name} ch${ch}: loop jump ${jump.toFixed(5)} > ${JUMP_ABS_MAX}`);
      if (jump > JUMP_STEP_MAX * meanStep) {
        failures.push(`${name} ch${ch}: loop jump ${jump.toFixed(5)} = ${(jump / meanStep).toFixed(1)}x mean step > ${JUMP_STEP_MAX}x`);
      }
    }
  }
}

if (failures.length) {
  console.error('FAIL: OGG loop-seamless guard triggered');
  failures.forEach((f) => console.error('  ', f));
  process.exit(1);
}

console.log(`PASS: all ${OGG_FILES.length} .ogg loops seamless (DC, peak, loop jump)`);
