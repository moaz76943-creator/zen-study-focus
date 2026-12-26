#!/usr/bin/env node
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const audioDir = '/home/runner/work/zen-study-focus/zen-study-focus/android/app/src/main/assets/web/audio';
const files = fs.readdirSync(audioDir).filter(f => f.endsWith('.ogg'));

function getInfo(file) {
  const probeCmd = `ffprobe -v error -print_format json -show_entries stream=codec_name,sample_rate,channels,duration -show_entries format=duration -of json \"${file}\"`;
  const out = execSync(probeCmd, { encoding: 'utf8' });
  const json = JSON.parse(out);
  const stream = json.streams[0];
  return {
    codec: stream.codec_name,
    sample_rate: parseInt(stream.sample_rate, 10),
    channels: parseInt(stream.channels, 10),
    duration: parseFloat(stream.duration)
  };
}

function decodePcm(file) {
  const info = getInfo(file);
  const totalSamples = info.sample_rate * info.duration * info.channels;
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
  const frames = Math.floor(totalSamples / channels); // interleaved frames
  for (let ch = 0; ch < channels; ch++) {
    const arr = [];
    for (let i = 0; i < frames; i++) {
      arr.push(samples[i * channels + ch]);
    }
    channelSamples.push(arr);
  }
  const meanStep = channelSamples.map(arr => {
    let sumDiff = 0;
    for (let i = 1; i < arr.length; i++) {
      sumDiff += Math.abs(arr[i] - arr[i - 1]);
    }
    return arr.length > 1 ? sumDiff / (arr.length - 1) : 0;
  });
  const wrapJump = channelSamples.map(arr => Math.abs(arr[0] - arr[arr.length - 1]));
  const peaks = channelSamples.map(arr => {
    let p = 0;
    for (let i = 0; i < arr.length; i++) {
      const a = Math.abs(arr[i]);
      if (a > p) p = a;
    }
    return p;
  });
  return {
    file,
    sample_rate,
    channels,
    total_samples: totalSamples,
    mean_step: meanStep,
    wrap_jump: wrapJump,
    peaks,
    max_wrap_jump: Math.max(...wrapJump),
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