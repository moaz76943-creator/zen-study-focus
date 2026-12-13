/**
 * DEEP FOCUS — Exhaustive 3D Spatial Acoustic Studio & 10-Band Parametric EQ
 * Module: modules/audio/spatial_acoustic_studio.js
 * Version: v453.0.0
 *
 * Zero-static procedural synthesis engine. Every sound source is a pre-rendered
 * AudioBuffer played through BufferSourceNode — no oscillators, no
 * ScriptProcessor, no live noise generators left running.
 *
 *   1. Paul Kellet 6-pole pink noise (pre-rendered buffer)
 *   2. Rain on glass (pre-rendered buffer + fixed biquad shaping)
 *   3. Ocean shoreline (brownian rumble with the swell baked into the buffer)
 *   4. Binaural beats: 40Hz Gamma, 10Hz Alpha, 6Hz Theta, 15Hz Beta (baked into stereo buffers)
 *   5. 10-band parametric EQ (31Hz … 16kHz)
 *   6. Analyser-backed visualiser
 *   7. Master safety ceiling (-6dB) + instant stop with click-free fade
 */
(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.AcousticStudio = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const STORAGE_EQ_KEY = 'df_acoustic_eq_state_v1';
  const EQ_FREQUENCIES = [31, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

  // Binaural beat presets: { leftHz, rightHz, beatHz, carrierHz, durationSec }
  // Duration chosen so both left and right frequencies complete integer cycles
  // to avoid loop-boundary clicks (phase continuity at wrap).
  // 10s duration works for all presets (all frequencies × 10 = integers).
  const BINAURAL_PRESETS = {
    gamma_40hz: { leftHz: 216, rightHz: 256, beatHz: 40, carrierHz: 236, durationSec: 10 },
    alpha_10hz: { leftHz: 211, rightHz: 221, beatHz: 10, carrierHz: 216, durationSec: 10 },
    theta_6hz:  { leftHz: 191, rightHz: 197, beatHz: 6,  carrierHz: 194, durationSec: 10 },
    beta_15hz:  { leftHz: 242, rightHz: 257, beatHz: 15, carrierHz: 249.5, durationSec: 10 },
  };

  const audioCore = typeof window !== 'undefined' ? window.AudioCore : null;
  const FADE_OUT_SEC = audioCore ? audioCore.FADE_OUT_MS / 1000 : 0.03;
  const XFADE_MS = audioCore ? audioCore.XFADE_MS : 50;
  const DC_BLOCK_HZ = (audioCore && audioCore.MASTER_DC_BLOCK_HZ) ? audioCore.MASTER_DC_BLOCK_HZ : 20;
  const DC_BLOCK_Q = (audioCore && audioCore.MASTER_DC_BLOCK_Q) ? audioCore.MASTER_DC_BLOCK_Q : 0.7071;
  const BROWN_POLE = audioCore ? audioCore.BROWN_POLE : 0.997;
  const BROWN_GAIN = audioCore ? audioCore.BROWN_GAIN : 0.4;
  const WHITE_NOISE_AMP = audioCore ? audioCore.WHITE_NOISE_AMP : 0.05;
  const PINK_NOISE_AMP = audioCore ? audioCore.PINK_NOISE_AMP : 0.065;
  const BROWN_NOISE_AMP = audioCore ? audioCore.BROWN_NOISE_AMP : 0.006;
  const VOICE_PEAK_CEILING = audioCore ? audioCore.VOICE_PEAK_CEILING : 0.25;

  class AcousticStudio {
    constructor(options = {}) {
      this.options = Object.assign({
        defaultVolume: 0.5,
        storage: typeof window !== 'undefined' && window.localStorage ? window.localStorage : null
      }, options);

      this.audioCtx = null;
      this.isPlaying = false;
      this.activePreset = 'pink_noise';
      this.eqFilters = [];
      this.sourceNode = null;
      this.analyser = null;
      this.spatialPanner = null;
      this.voiceGain = null;
      this.activeVoice = null; // Track the AudioCore voice for proper cleanup

      this.eqGains = new Array(EQ_FREQUENCIES.length).fill(0);
      this.loadSavedEq();
    }

    /** Audio may only begin after a real user gesture (no autoplay on load/tab switch). */
    bindGestureUnlock() {
      // Delegated to AudioCore.bindGesture() - no-op here
    }

    initAudioContext() {
      if (this.audioCtx) return this.audioCtx;

      // Use AudioCore's shared context - this is the ONLY path
      if (audioCore) {
        this.audioCtx = audioCore.getContext();
        if (this.audioCtx) {
          // Build our EQ chain into AudioCore's master chain
          this.buildEqChain(this.audioCtx);
          return this.audioCtx;
        }
      }

      // If AudioCore is not available, audio cannot work
      throw new Error('AudioCore not available - Web Audio requires AudioCore singleton');
    }

    buildEqChain(ctx) {
      // Use AudioCore's master output directly — no local masterGain to avoid double attenuation
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 64;

      // Spatial/HRTF panner node for 3D positioning
      this.spatialPanner = ctx.createPanner();
      this.spatialPanner.panningModel = 'HRTF';
      this.spatialPanner.distanceModel = 'exponential';
      this.spatialPanner.refDistance = 1;
      this.spatialPanner.maxDistance = 10000;
      this.spatialPanner.rolloffFactor = 1;
      this.spatialPanner.coneInnerAngle = 360;
      this.spatialPanner.coneOuterAngle = 360;
      this.spatialPanner.coneOuterGain = 0;
      // Deterministic front position (1m ahead): a PannerNode left at the
      // origin sits exactly ON the listener, where the exponential distance
      // model + HRTF direction are degenerate — browsers render that as an
      // unpositioned, comb-colored blast (perceived harsh hiss on noise).
      try {
        const t0 = ctx.currentTime;
        if (this.spatialPanner.positionX) this.spatialPanner.positionX.setValueAtTime(0, t0);
        if (this.spatialPanner.positionY) this.spatialPanner.positionY.setValueAtTime(0, t0);
        if (this.spatialPanner.positionZ) this.spatialPanner.positionZ.setValueAtTime(-1, t0);
      } catch (e) {}

      this.eqFilters = EQ_FREQUENCIES.map((freq, idx) => {
        const filter = ctx.createBiquadFilter();
        if (idx === 0) {
          filter.type = 'lowshelf';
        } else if (idx === EQ_FREQUENCIES.length - 1) {
          filter.type = 'highshelf';
        } else {
          filter.type = 'peaking';
          filter.Q.setValueAtTime(1.4, ctx.currentTime);
        }
        filter.frequency.setValueAtTime(freq, ctx.currentTime);
        filter.gain.setValueAtTime(this.eqGains[idx], ctx.currentTime);
        return filter;
      });

      // Chain: Spatial Panner -> EQ filters -> AudioCore master output (masterGain -> limiter -> DC -> analyser -> destination)
      // REMOVED: Local dcBlockFilter — AudioCore's master chain already has a 40 Hz DC block.
      this.spatialPanner.connect(this.eqFilters[0]);
      for (let i = 0; i < this.eqFilters.length - 1; i++) {
        this.eqFilters[i].connect(this.eqFilters[i + 1]);
      }

      // Connect last EQ filter to AudioCore's master output (masterGain)
      const masterOut = audioCore ? audioCore.getMasterOutput() : null;
      if (!masterOut) throw new Error('AudioCore master output unavailable - refusing ctx.destination bypass');
      this.eqFilters[this.eqFilters.length - 1].connect(masterOut);

      // Also connect analyser for visualization (taps the signal post-EQ)
      this.eqFilters[this.eqFilters.length - 1].connect(this.analyser);
    }

    /** Paul Kellet pink-noise, pre-rendered, bounded well under the limiter. */
    generatePinkNoiseBuffer(durationSec = 10) {
      const ctx = this.initAudioContext();
      if (!audioCore || !audioCore.createSeamlessBuffer) return null;
      return audioCore.createSeamlessBuffer(ctx, durationSec, (channelData, sampleRate, totalSec) => {
        const data = channelData[0];
        const bufferSize = Math.floor(sampleRate * totalSec);

        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < bufferSize; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.96900 * b2 + white * 0.1538520;
          b3 = 0.86650 * b3 + white * 0.3104856;
          b4 = 0.55000 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.0168980;
          b6 = white * 0.115926;
          const pink = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
          data[i] = pink * PINK_NOISE_AMP;
        }
        // AudioCore's createSeamlessBuffer handles DC removal, normalization, clamp
      }, 1, { crossfade: true });
    }

  /** Rain: quiet white bed, all spectral shaping done by the biquad chain. */
    generateRainBuffer(durationSec = 10) {
      const ctx = this.initAudioContext();
      if (!audioCore || !audioCore.createSeamlessBuffer) return null;
      return audioCore.createSeamlessBuffer(ctx, durationSec, (channelData, sampleRate, totalSec) => {
        const data = channelData[0];
        const bufferSize = Math.floor(sampleRate * totalSec);
        let peak = 0;
        for (let i = 0; i < bufferSize; i++) {
          data[i] = (Math.random() * 2 - 1) * WHITE_NOISE_AMP;
          const absV = Math.abs(data[i]);
          if (absV > peak) peak = absV;
        }
        // AudioCore's createSeamlessBuffer handles DC removal, normalization, clamp
      }, 1, { crossfade: true });
    }

  /** Ocean: brownian rumble with the shoreline swell baked directly into the
        * buffer, so no LFO node has to be kept alive. Zero-static version.
        * Uses AudioCore's improved two-pole brown noise generator - the real-time
        * 10Hz highpass was removed from the generator because DC removal is handled
        * by createSeamlessBuffer's post-process mean-subtraction pass and by the
        * master chain's gentle 20Hz 2nd-order HP. Keeping a 10Hz HP here strips
        * bass below ~40Hz by ~-24dB (combined with master chain), leaving perceived
        * static/hiss where deep rumble should be.
        */
       generateOceanBuffer(durationSec = 10) {
         const ctx = this.initAudioContext();
         if (!audioCore || !audioCore.createSeamlessBuffer) return null;
         return audioCore.createSeamlessBuffer(ctx, durationSec, (channelData, sampleRate, totalSec) => {
           const data = channelData[0];
           const bufferSize = Math.floor(sampleRate * totalSec);
 
           // Brown noise: two-pole leaky integrator of WHITE noise (-12dB/oct slope).
           // Using AudioCore's BROWN_NOISE_AMP (0.006) for consistent fixed-output scale.
           // The old *0.05 with swell modulation caused loop-boundary discontinuities
           // perceived as static/hiss. Fixed gain with AudioCore's crossfade is clean.
           let brown1 = 0;
           let brown2 = 0;
           // Two-pole leaky integrator: first pole at BROWN_POLE, second at 0.99
           for (let i = 0; i < bufferSize; i++) {
             const white = Math.random() * 2 - 1;
             brown1 = BROWN_POLE * brown1 + white * BROWN_GAIN;
             brown2 = 0.99 * brown2 + brown1 * 0.1;
             // Fixed output scale using AudioCore's BROWN_NOISE_AMP — no swell modulation,
             // no amplitude variation that breaks seamless loop crossfade.
             data[i] = brown2 * BROWN_NOISE_AMP;
           }
           // AudioCore's createSeamlessBuffer handles DC removal, clamp, and 50ms crossfade.
         }, 1, { crossfade: true });
       }

  /** Binaural beat baked into a stereo buffer (leftHz, rightHz). Uses AudioCore's createPeriodicBuffer with crossfade for zero-click loops (frequencies don't divide sampleRate evenly). */
  generateBinauralBuffer(presetKey = 'gamma_40hz') {
    const preset = BINAURAL_PRESETS[presetKey];
    if (!preset) return null;

    const ctx = this.initAudioContext();
    if (!audioCore || !audioCore.createPeriodicBuffer) return null;

    // Use createPeriodicBuffer with crossfade=true to eliminate loop-boundary clicks.
    // Binaural frequencies don't divide 44100Hz evenly, so exact integer cycles in the
    // discrete buffer is impossible. Crossfade smooths the phase discontinuity at wrap.
    return audioCore.createPeriodicBuffer(ctx, preset.durationSec, (channelData, sampleRate, totalSec) => {
      const left = channelData[0];
      const right = channelData[1];
      const bufferSize = Math.floor(sampleRate * totalSec);

      const amp = 0.18;
      const TWO_PI = Math.PI * 2;
      // Sine waves have zero DC offset by construction — no DC block needed.
      // createPeriodicBuffer still applies DC removal, peak limiting, clamp for safety.
      for (let i = 0; i < bufferSize; i++) {
        const t = i / sampleRate;
        left[i] = Math.sin(TWO_PI * preset.leftHz * t) * amp;
        right[i] = Math.sin(TWO_PI * preset.rightHz * t) * amp;
      }
    }, 2, { crossfade: true, xfadeMs: 100 });
  }

  /** @deprecated Use generateBinauralBuffer('gamma_40hz') */
  generateBinaural40HzBuffer(durationSec = 5) {
    return this.generateBinauralBuffer('gamma_40hz');
  }

    startPreset(presetName = 'pink_noise') {
      if (typeof document !== 'undefined' && document.hidden) {
        return { preset: this.activePreset, isPlaying: false, reason: 'document_hidden' };
      }
      if (!audioCore || !audioCore.isGestureReceived()) {
        return { preset: this.activePreset, isPlaying: false, reason: 'user_gesture_required' };
      }

      this.initAudioContext();
      // Zero-autoplay: resume only via AudioCore's gesture+visible gated
      // funnel (rechecks hidden/gesture at resume time, not just entry).
      if (audioCore && typeof audioCore.resumeContext === 'function') {
        audioCore.resumeContext();
      }

      this.stop();
      this.activePreset = presetName;
      this.isPlaying = true;

      if (presetName === 'rain') {
        this.createRainSoundscape();
      } else if (presetName === 'ocean') {
        this.createOceanWavesSoundscape();
      } else if (presetName === 'binaural_40hz' || presetName === 'gamma_40hz') {
        this.create40HzBinauralBeat();
      } else if (presetName === 'binaural_10hz' || presetName === 'alpha_10hz') {
        this.create10HzBinauralBeat();
      } else if (presetName === 'binaural_6hz' || presetName === 'theta_6hz') {
        this.create6HzBinauralBeat();
      } else if (presetName === 'binaural_15hz' || presetName === 'beta_15hz') {
        this.create15HzBinauralBeat();
      } else {
        this.createPinkNoiseSource();
      }

      return {
        preset: this.activePreset,
        isPlaying: this.isPlaying,
        sampleRate: this.audioCtx.sampleRate
      };
    }

    /** Start a looping buffer source through the EQ/spatial chain using AudioCore.createVoice. */
    _startBufferSource(buffer, shapers) {
      // Route voice through AcousticStudio's EQ/spatial chain (spatialPanner → EQ → masterGain)
      // instead of directly to masterGain. This enables 10-band EQ and HRTF spatialization.
      // The spatialPanner is the entry point of our chain.
      const destination = this.spatialPanner || (audioCore ? audioCore.getMasterOutput() : null);
      if (!destination) return null;

      // Use AudioCore's voice management for consistent gain staging, DC blocking, and master connection.
      // createVoice handles: per-voice DC block (40 Hz), VOICE_PEAK_CEILING gain, fade-in, master connection.
      // We pass our spatialPanner as destination so the signal flows: source → shapers → gain → spatialPanner → EQ → masterGain
      const voice = audioCore.createVoice(buffer, true, VOICE_PEAK_CEILING, shapers, destination);
      // Honest state: createVoice fails silent (null) while hidden /
      // pre-gesture — never keep reporting isPlaying for a silent studio.
      this.isPlaying = !!voice;
      if (!voice) return null;

      // Store reference for stop()
      this.activeVoice = voice;
      this.sourceNode = voice.source;
      this.voiceGain = voice.gain;

      // A new preset = audible audio desired: restore AudioCore's master
      // createVoice already calls getMasterOutput() which calls unmuteMaster()
      // But ensure it's called in case of any edge case
      if (audioCore && typeof audioCore.unmuteMaster === 'function') {
        audioCore.unmuteMaster();
      }

      return voice.source;
    }

    createPinkNoiseSource() {
      this._startBufferSource(this.generatePinkNoiseBuffer(5), null);
    }

    createRainSoundscape() {
      const ctx = this.audioCtx;
      const highpass = ctx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.setValueAtTime(600, ctx.currentTime);

      const bandpass = ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.frequency.setValueAtTime(1200, ctx.currentTime);
      bandpass.Q.setValueAtTime(0.8, ctx.currentTime);

      this._startBufferSource(this.generateRainBuffer(5), [highpass, bandpass]);
    }

    createOceanWavesSoundscape() {
      this._startBufferSource(this.generateOceanBuffer(5), null);
    }

    create40HzBinauralBeat() {
      this._startBufferSource(this.generateBinauralBuffer('gamma_40hz'), null);
    }

    create10HzBinauralBeat() {
      this._startBufferSource(this.generateBinauralBuffer('alpha_10hz'), null);
    }

    create6HzBinauralBeat() {
      this._startBufferSource(this.generateBinauralBuffer('theta_6hz'), null);
    }

    create15HzBinauralBeat() {
      this._startBufferSource(this.generateBinauralBuffer('beta_15hz'), null);
    }

    /** Instant stop with a 30ms click-free fade, tears down source node. */
    stop() {
      this.isPlaying = false;

      // Stop the AudioCore-tracked voice (handles fade + disconnect).
      // Clear the local refs FIRST: the fallback below keys off sourceNode,
      // so leaving it set double-stopped the same source (throws in real
      // browsers) and overwrote the voice's chained onended, leaking the
      // still-connected gain/filter nodes after Stop.
      if (this.activeVoice && this.activeVoice.stop) {
        const voice = this.activeVoice;
        this.activeVoice = null;
        this.sourceNode = null;
        this.voiceGain = null;
        try { voice.stop(); } catch (_) {}
      }

      // Fallback: direct cleanup if voice wasn't tracked
      if (this.sourceNode) {
        const source = this.sourceNode;
        this.sourceNode = null;
        try {
          const now = this.audioCtx.currentTime;
          const fade = FADE_OUT_SEC;
          if (this.voiceGain) {
            this.voiceGain.gain.cancelScheduledValues(now);
            this.voiceGain.gain.setValueAtTime(this.voiceGain.gain.value, now);
            this.voiceGain.gain.linearRampToValueAtTime(0, now + fade);
          }
          source.stop(now + fade + 0.005);
          source.onended = () => {
            try { source.disconnect(); } catch (_) {}
            if (this.voiceGain) {
              try { this.voiceGain.disconnect(); } catch (_) {}
              this.voiceGain = null;
            }
          };
        } catch (e) {
          try { source.stop(); } catch (_) {}
          try { source.disconnect(); } catch (_) {}
          if (this.voiceGain) {
            try { this.voiceGain.disconnect(); } catch (_) {}
            this.voiceGain = null;
          }
        }
      }

      return { active: false };
    }

    /** Set spatial position in 3D coordinates (degrees azimuth, elevation, distance). */
    setSpatialPosition(azimuthDeg, elevationDeg, distanceM) {
      if (!this.spatialPanner) return false;
      // Convert spherical to Cartesian
      const az = (azimuthDeg || 0) * Math.PI / 180;
      const el = (elevationDeg || 0) * Math.PI / 180;
      const dist = distanceM || 1;
      const x = dist * Math.cos(el) * Math.sin(az);
      const y = dist * Math.sin(el);
      const z = -dist * Math.cos(el) * Math.cos(az); // negative Z = forward
      this.spatialPanner.positionX.setValueAtTime(x, this.audioCtx.currentTime);
      this.spatialPanner.positionY.setValueAtTime(y, this.audioCtx.currentTime);
      this.spatialPanner.positionZ.setValueAtTime(z, this.audioCtx.currentTime);
      return true;
    }

    /** Set spatial orientation (forward/up vectors for HRTF). */
    setSpatialOrientation(forwardX, forwardY, forwardZ, upX, upY, upZ) {
      if (!this.spatialPanner) return false;
      this.spatialPanner.orientationX.setValueAtTime(forwardX || 1, this.audioCtx.currentTime);
      this.spatialPanner.orientationY.setValueAtTime(forwardY || 0, this.audioCtx.currentTime);
      this.spatialPanner.orientationZ.setValueAtTime(forwardZ || 0, this.audioCtx.currentTime);
      // Up vector is implicit in HRTF panner (always Y-up)
      return true;
    }

    /** Enable/disable spatialization (bypass HRTF for mono/stereo compatibility). */
    setSpatialEnabled(enabled) {
      if (!this.spatialPanner) return false;
      this.spatialPanner.panningModel = enabled ? 'HRTF' : 'equalpower';
      return true;
    }

    setEqBandGain(bandIndex, gainDb) {
      const idx = parseInt(bandIndex, 10);
      const gain = Math.max(-12, Math.min(12, parseFloat(gainDb) || 0));

      if (idx >= 0 && idx < this.eqGains.length) {
        this.eqGains[idx] = gain;
        if (this.eqFilters && this.eqFilters[idx]) {
          // Click-free EQ moves: anchor + 30ms ramp. A bare setValueAtTime
          // step on a sounding loop pops (audible static tick per slider move).
          try {
            const t0 = this.audioCtx ? this.audioCtx.currentTime : 0;
            const gp = this.eqFilters[idx].gain;
            gp.cancelScheduledValues(t0);
            gp.setValueAtTime(gp.value, t0);
            gp.linearRampToValueAtTime(gain, t0 + 0.03);
          } catch (e) {}
        }
        this.saveEq();
      }
      return this.eqGains;
    }

    /** Master volume 0..1. Delegates to AudioCore's master volume. */
    setMasterVolume(vol) {
      const v = Math.max(0, Math.min(1.0, parseFloat(vol) || 0));
      if (audioCore) {
        audioCore.setMasterVolume(v);
      }
      return v;
    }

    getWaveformData() {
      if (!this.analyser) return new Uint8Array(32);
      const data = new Uint8Array(this.analyser.frequencyBinCount);
      this.analyser.getByteFrequencyData(data);
      return data;
    }

    saveEq() {
      if (this.options.storage) {
        try {
          this.options.storage.setItem(STORAGE_EQ_KEY, JSON.stringify(this.eqGains));
        } catch (e) {}
      }
    }

    loadSavedEq() {
      if (this.options.storage) {
        try {
          const raw = this.options.storage.getItem(STORAGE_EQ_KEY);
          if (raw) {
            const arr = JSON.parse(raw);
            if (Array.isArray(arr) && arr.length === EQ_FREQUENCIES.length) {
              this.eqGains = arr;
            }
          }
        } catch (e) {}
      }
    }
  }

  return AcousticStudio;
}));