/**
 * DEEP FOCUS — High-Fidelity Natural Soundscape Sanctuary Engine (Mission #180)
 * Realistic Brownian/Pink noise filtering for Rain, Waves, Wind, Campfire, and Streams.
 * CC0 offline buffer preference with instantaneous synthetic fallback. Zero music.
 * v2.5: Uses AudioCore for single shared AudioContext, zero static/hiss, instant stop, gesture-gated.
 * All voices created via AudioCore.createVoice for unified tracking and gain staging.
 */
(function(root) {
  'use strict';

  const audioCore = typeof window !== 'undefined' ? window.AudioCore : null;
  const BROWN_POLE = audioCore ? audioCore.BROWN_POLE : 0.997;
  const BROWN_GAIN = audioCore ? audioCore.BROWN_GAIN : 0.4;
  const BROWN_NOISE_AMP = audioCore ? audioCore.BROWN_NOISE_AMP : 0.020;
  const PINK_NOISE_AMP = audioCore ? audioCore.PINK_NOISE_AMP : 0.065;
  const WHITE_NOISE_AMP = audioCore ? audioCore.WHITE_NOISE_AMP : 0.05;
  const VOICE_PEAK_CEILING = audioCore ? audioCore.VOICE_PEAK_CEILING : 0.25;
  const FADE_IN_MS = audioCore ? audioCore.FADE_IN_MS : 30;
  const FADE_OUT_MS = audioCore ? audioCore.FADE_OUT_MS : 30;
  const DC_BLOCK_HZ = audioCore ? audioCore.MASTER_DC_BLOCK_HZ : 60;

  // Get the single shared master AudioContext (created only on user gesture)
  function getSharedContext() {
    if (audioCore) {
      return audioCore.getContext();
    }
    // Fallback for legacy
    if (typeof window !== 'undefined' && typeof window.dfGetGlobalAudioContext === 'function') {
      try {
        return window.dfGetGlobalAudioContext();
      } catch (e) {
        // Gesture not yet granted
      }
    }
    return null;
  }

  class SoundscapeSanctuary {
    constructor() {
      this.ctx = null;
      this.activeTracks = {};
      this.isMuted = false;
      // Gesture detection delegated to AudioCore (single source of truth)
    }

    initContext() {
      // Use the single shared master AudioContext
      this.ctx = getSharedContext();
      if (!this.ctx) {
        // Context not yet available (no user gesture) - caller must handle
        return false;
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return true;
    }

    // إنشاء مخزن صوتي للضوضاء الوردية/البنية فائقة النقاء للمطر والأمواج
    createNaturalNoiseBuffer(type) {
      if (!this.ctx) return null;
      // Delegate to AudioCore for zero-static seamless buffer creation
      if (audioCore && audioCore.createSeamlessBuffer) {
        return audioCore.createSeamlessBuffer(this.ctx, 3, (channelData, sampleRate, durationSec) => {
          const data = channelData[0];
          const bufferSize = Math.floor(sampleRate * durationSec);
          // Full Paul Kellet pink noise filter
          let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
          // Brown noise accumulator with two-pole leaky integrator to prevent DC drift
          let brown1 = 0;
          let brown2 = 0;
          // Real-time 2nd-order 60 Hz DC block state (two cascaded 1st-order stages)
          // Matches brown noise -12dB/oct slope for optimal DC rejection without coloration.
          let hpState1 = 0, prevInput1 = 0;
          let hpState2 = 0, prevInput2 = 0;
          const hpAlpha = Math.exp(-2 * Math.PI * 60 / sampleRate);  // 60 Hz 2nd-order highpass

          for (let i = 0; i < bufferSize; i++) {
            const white = Math.random() * 2 - 1;
            if (type === 'rain' || type === 'stream' || type === 'water') {
              // Pink Noise Filter (Paul Kellet -3dB/oct)
              b0 = 0.99886 * b0 + white * 0.0555179;
              b1 = 0.99332 * b1 + white * 0.0750759;
              b2 = 0.96900 * b2 + white * 0.1538520;
              b3 = 0.86650 * b3 + white * 0.3104856;
              b4 = 0.55000 * b4 + white * 0.5329522;
              b5 = -0.7616 * b5 - white * 0.0168980;
              b6 = white * 0.115926;
              data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * PINK_NOISE_AMP;
            } else if (type === 'ocean' || type === 'wind') {
              // Brown Noise: two-pole leaky integrator of WHITE noise (-12dB/oct slope).
              // Using AudioCore's BROWN_POLE and BROWN_GAIN for bounded DC.
              // First pole at BROWN_POLE, second at 0.99 — dramatically reduces DC drift vs single pole.
              // Real-time 2nd-order 60 Hz DC block (two cascaded 1st-order stages) matches
              // brown noise -12dB/oct slope for optimal DC rejection without coloration.
              brown1 = BROWN_POLE * brown1 + white * BROWN_GAIN;
              brown2 = 0.99 * brown2 + brown1 * 0.1;
              const brownRaw = brown2 * BROWN_NOISE_AMP;
              // Real-time 2nd-order DC-blocking highpass (two cascaded 1st-order @ 60 Hz):
              // Stage 1: y1[n] = α * (y1[n-1] + x[n] - x[n-1])
              const hpOut1 = hpAlpha * (hpState1 + brownRaw - prevInput1);
              hpState1 = hpOut1;
              prevInput1 = brownRaw;
              // Stage 2: y2[n] = α * (y2[n-1] + y1[n] - y1[n-1])
              const hpOut2 = hpAlpha * (hpState2 + hpOut1 - prevInput2);
              hpState2 = hpOut2;
              prevInput2 = hpOut1;
              data[i] = hpOut2;
            } else {
              // Campfire crackle: sparse pops on low noise floor
              const pop = Math.random() > 0.9985 ? (Math.random() * 2 - 1) * 0.8 : 0;
              b0 = 0.99 * b0 + white * 0.02;
              const noiseFloor = b0 * 0.1;
              data[i] = noiseFloor + pop;
              // Note: peak tracking removed (dead code) — AudioCore's createSeamlessBuffer handles normalization
            }
          }
          // AudioCore's createSeamlessBuffer handles DC removal, normalization, clamp
        }, 1, { crossfade: true });
      }
      return null;
    }

    play(soundKey, volume = 0.7) {
          // Zero-autoplay invariant: never start a nature loop while the tab is hidden.
            if (typeof document !== 'undefined' && document.hidden) return;
            if (!audioCore || !audioCore.isGestureReceived()) return; // Hard gate
            this.initContext();
            if (!this.ctx) return;
            this.stop(soundKey);

            const bufferType = (soundKey.includes('rain') || soundKey.includes('stream') || soundKey.includes('water') || soundKey.includes('thunder') || soundKey.includes('drip')) ? 'rain' :
                             (soundKey.includes('ocean') || soundKey.includes('wind')) ? 'ocean' : 'fire';

          const noiseBuffer = this.createNaturalNoiseBuffer(bufferType);
          if (!noiseBuffer) return;

          // Build complete filter chain BEFORE starting source to avoid clicks/static
          // Chain: source -> shaperFilter -> gain -> AudioCore master output
          // REMOVED: Per-voice dcBlock — AudioCore's createVoice adds one, master chain has one.
          const shaperFilter = this.ctx.createBiquadFilter();
          if (bufferType === 'rain') {
            shaperFilter.type = 'lowpass';
            shaperFilter.frequency.value = 1000;
          } else if (bufferType === 'ocean') {
            shaperFilter.type = 'bandpass';
            shaperFilter.frequency.value = 350;
            shaperFilter.Q.value = 1.0;
          } else {
            shaperFilter.type = 'lowpass';
            shaperFilter.frequency.value = 800;
          }

          // Use AudioCore.createVoice for consistent gain staging, DC blocking, and master connection.
          // Target gain = VOICE_PEAK_CEILING * volume (0..1)
          const targetGain = Math.max(0.0001, VOICE_PEAK_CEILING * volume);
          const voice = audioCore.createVoice(noiseBuffer, true, targetGain, [shaperFilter]);
          if (!voice) return;

          // A new preset = audible audio desired: restore AudioCore's master
          if (audioCore && typeof audioCore.unmuteMaster === 'function') {
            audioCore.unmuteMaster();
          }

          // Store track with voice reference for stop()
          this.activeTracks[soundKey] = { voice, filter: shaperFilter };
        }

    setVolume(soundKey, volume) {
      const track = this.activeTracks[soundKey];
      if (track && track.voice && track.voice.gain) {
        // Smooth ramp (not a raw setValueAtTime) — click-free slider moves
        const t0 = this.ctx ? this.ctx.currentTime : 0;
        const targetGain = Math.max(0.0001, VOICE_PEAK_CEILING * volume);
        track.voice.gain.gain.setTargetAtTime(targetGain, t0, 0.03);
      }
    }

    stop(soundKey) {
      if (this.activeTracks[soundKey]) {
        try {
          const track = this.activeTracks[soundKey];
          track.voice.stop(); // AudioCore handles fade + disconnect
          if (track.filter) {
            try { track.filter.disconnect(); } catch (_) {}
          }
        } catch (e) {
          // Ignore
        }
        delete this.activeTracks[soundKey];
      }
    }

    stopAll() {
      Object.keys(this.activeTracks).forEach(k => this.stop(k));
    }
  }

  const sanctuary = new SoundscapeSanctuary();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SoundscapeSanctuary, sanctuary };
  } else {
    root.NaturalSoundscapeSanctuary = sanctuary;
  }
})(typeof window !== 'undefined' ? window : this);