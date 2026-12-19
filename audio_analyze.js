#!/usr/bin/env node
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const audioDir = '/home/runner/work/zen-study-focus/zen-study-focus/android/app/src/main/assets/web/audio';
const files = fs.readdirSync(audioDir).filter(f => f.endsWith('.ogg'));

function getInfo(file) {
  const probeCmd = `ffprobe -v error -print_format json -show_entries stream=codec_name,sample_rate,channels,duration -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "${file}"`;
  const out = execSync(probeCmd, { encoding: 'utf8' });
  const lines = out.trim().split('\n');
  // lines: codec_name, sample_rate, channels, duration, duration (again)
  // Actually we need: codec_name, sample_rate, channels, duration
  // Let's parse lines that are not empty
  const info = {};
  lines.forEach(l => {
    if (l.includes('=')) {
      const [key, value] = l.split('=');
      info[key] = value;
    }
  });
  return {
    sample_rate: parseInt(info.sample_rate, 10),
    channels: parseInt(info.channels, 10),
    duration: parseFloat(info.duration)
  };
}

function decodePcm(file) {
  // ffmpeg -i file -f s16le -acodec pcm_s16le - | dd bs=1 skip=0 count=...
  // We need total samples = sample_rate * duration * channels
  const info = getInfo(file);
  const totalSamples = info.sample_rate * info.duration * info.channels;
  // Use ffmpeg to output raw s16le (2 bytes per sample) to stdout
  const cmd = `ffmpeg -v error -i "${file}" -f s16le -acodec pcm_s16le -acodec pcm_s16le -ac ${info.channels} -ar ${info.sample_rate} -`;
  // But we need to ensure ffmpeg outputs all channels, not downmix. The default should preserve.
  // Let's try without -ac, just raw s16le.
  // Actually we need to ensure we get all channels. Let's just use:
  const cmd2 = `ffmpeg -v error -i "${file}" -f s16le -acodec pcm_s16le -ar ${info.sample_rate} -ac ${info.channels} -`;
  // But we need to capture output; we can pipe to a temporary file.
  const tempFile = `/tmp/${path.basename(file)}.raw`;
  const ffmpegCmd = `ffmpeg -v error -i "${file}" -f s16le -acodec pcm_s16le -ar ${info.sample_rate} -ac ${info.channels} "${tempFile}"`;
  execSync(ffmpegCmd, { stdio: 'ignore' });
  const data = fs.readFileSync(tempFile);
  fs.unlinkSync(tempFile);
  return { data, sample_rate: info.sample_rate, channels: info.channels };
}

function analyzeFile(file) {
  const { data, sample_rate, channels } = decodePcm(file);
  const totalSamples = data.length / 2; // 2 bytes per sample
  const samples = new Int16Array(data.buffer, 0, totalSamples);
  const channelSamples = [];
  for (let ch = 0; ch < channels; ch++) {
    const arr = [];
    for (let i = 0; i < totalSamples; i++) {
      arr.push(samples[i * channels + ch]);
    }
    channelSamples.push(arr);
  }
  // Compute mean absolute step (average diff between consecutive samples)
  const meanStep = channelSamples.reduce((sum, arr) => {
    let sumDiff = 0;
    for (let i = 1; i < arr.length; i++) {
      sumDiff += Math.abs(arr[i] - arr[i - 1]);
    }
    return sumDiff / (arr.length - 1);
  }, 0);
  // Compute wrap jump: absolute difference between first and last sample
  const wrapJump = channelSamples.map(arr => Math.abs(arr[0] - arr[arr.length - 1]));
  // Also compute max absolute sample value (peak)
  const peaks = channelSamples.map(arr => Math.max(...arr.map(v => Math.abs(v))));
  // Return metrics
  return {
    file,
    sample_rate,
    channels,
    total_samples: totalSamples,
    mean_step: meanStep,
    wrap_jump: wrapJump,
    peaks,
    max_wrap_jump: Math.max(...wrap_jump),
    max_peak: Math.max(...peaks),
  };
}

for (const file of files) {
  const fullPath = path.join(audioDir, file);
  try {
    const metrics = analyzeFile(fullPath);
    console.log(JSON.stringify(metrics));
  } catch (e) {
    console.error(`Error analyzing ${file}: ${e.message}`);
  }
}