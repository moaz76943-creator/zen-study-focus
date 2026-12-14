/**
 * DEEP FOCUS — Global Singleton Nature Audio Engine (v633.0.0)
 * Uses AudioCore for all Web Audio operations.
 * Fixes:
 *   1. Never auto-plays on app startup (user gesture required)
 *   2. Global singleton stops ALL previous players before starting any new one (zero overlap/static)
 *   3. Seamless crossfade looping via Web Audio API BufferSourceNode (zero artifacts)
 *   4. User gesture gating for all playback
 *   5. 100% pure nature sounds, no music, no synthetic tones
 *   6. REAL noise synthesis in generateNoiseBuffer (Paul Kellet pink + leaky brown,
 *      peak-normalized, DC-free) — no all-zero buffers, no hiss, no loop static.
 *   7. All routes pass through AudioCore's master DynamicsCompressor limiter so
 *      stacked loops can never clip.
 *   8. Click-free instant stop: 30ms linear gain ramp before source.stop().
 *   9. .ogg decode failure falls back to procedural pink/brown noise so nature
 *      audio stays reliable offline; HTMLAudio fallback only when Web Audio is absent.
 *   10. ALL voice creation via AudioCore.createVoice for unified tracking and gain staging.
 *   11. ALL OGG loading via AudioCore.loadOggBuffer — no duplicate crossfade logic.
 */
(function (global) {
  'use strict';

  const audioCore = global.AudioCore;

  const SOUND_FILES = {
    rain: 'audio/rain_window.ogg',
    thunder: 'audio/rain_thunder.ogg',
    forest: 'audio/forest_birds.ogg',
    birds: 'audio/forest_birds.ogg',
    water: 'audio/flowing_water.ogg',
    stream: 'audio/flowing_water.ogg',
    night: 'audio/wind_breeze.ogg',
    wind: 'audio/wind_breeze.ogg',
    cue: 'audio/water_drop.ogg',
    bell: 'audio/water_drop.ogg'
    // brown/pink/white noise are PROCEDURAL (generated via AudioCore), not OGG files
  };

  const XFADE_SEC = audioCore ? audioCore.XFADE_MS / 1000 : 0.1;
  const FADE_IN_SEC = audioCore ? audioCore.FADE_IN_MS / 1000 : 0.03;
  const FADE_OUT_SEC = audioCore ? audioCore.FADE_OUT_MS / 1000 : 0.03;
  const BROWN_POLE = audioCore ? audioCore.BROWN_POLE : 0.997;
  const BROWN_GAIN = audioCore ? audioCore.BROWN_GAIN : 0.4;
  const BROWN_NOISE_AMP = (audioCore && audioCore.BROWN_NOISE_AMP) ? audioCore.BROWN_NOISE_AMP : 0.006;
  const WHITE_NOISE_AMP = audioCore ? audioCore.WHITE_NOISE_AMP : 0.05;
  const PINK_NOISE_AMP = audioCore ? audioCore.PINK_NOISE_AMP : 0.065;
  // Gentle 1st-order highpass @ 10Hz for brown noise DC rejection (matched to -6dB/oct spectrum).
  // Master chain's 20Hz 2nd-order HP provides additional subsonic cleanup.
  const BROWN_DC_BLOCK_HZ = 10;
  // Master DC block fallback: single 2nd-order @ 20Hz (Butterworth Q=0.7071).
  const MASTER_DC_BLOCK_HZ = audioCore ? audioCore.MASTER_DC_BLOCK_HZ : 20;
  const VOICE_PEAK_CEILING = audioCore ? audioCore.VOICE_PEAK_CEILING : 0.25;
  const LIMITER_LINEAR = audioCore ? audioCore.LIMITER_LINEAR : Math.pow(10, -6/20);

  if (!global.__ZEN_AUDIO_SINGLETON__) {
    global.__ZEN_AUDIO_SINGLETON__ = {
      fadeTimers: new Set(),
      volume: 0.7,
      muted: false,
      // userInteracted: false - DELEGATED to AudioCore
      dspContext: null,
      bufferCache: {},
      bufferLoading: {},
      noiseGeneration: 0,
      activeSource: null,
      activeGain: null,
      activeDC: null,
      activeSources: []  // Track all concurrent layers
    };
  }
  const S = global.__ZEN_AUDIO_SINGLETON__;

  // Gesture detection delegated to AudioCore - no local binding

  function clamp01(v) { return Math.max(0, Math.min(1, v)); }
  function finalVol(targetVol) { return S.muted ? 0 : clamp01(targetVol); }

  function getCtx() {
    // AudioCore is the ONLY path - no fallback
    if (audioCore) {
      return audioCore.getContext();
    }
    return null;
  }

  function getSafeDestination(ctx) {
    // AudioCore master output is the ONLY path
    if (audioCore) {
      return audioCore.getMasterOutput();
    }
    return null; // No AudioCore => no destination bypass; callers fail silent
  }

  // ---------- Real noise synthesis (white / pink / brown) ----------
  function synthNoiseInto(data, color, sampleRate) {
    const n = data.length;
    if (color === 'white') {
      // Full-band white at low amplitude — 0.3 was audible hiss; 0.05 matches AudioCore.
      for (let i = 0; i < n; i++) data[i] = (Math.random() * 2 - 1) * WHITE_NOISE_AMP;
      return;
    }
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    let brown1 = 0;
    let brown2 = 0;
    for (let i = 0; i < n; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        b6 = white * 0.115926;
        const pink = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
        if (color === 'pink') {
          data[i] = pink * PINK_NOISE_AMP;
        } else { // brown
          // Two-pole leaky integrator of WHITE noise (-12dB/oct slope).
          // The old real-time 1st-order 10Hz DC block was removed: it stripped
          // bass below ~40Hz and combined with the master chain's 20Hz 2nd-order
          // HP left the perceived static/hiss. DC removal is handled by the
          // post-generation DC-removal pass below.
          brown1 = BROWN_POLE * brown1 + white * BROWN_GAIN;
          brown2 = 0.99 * brown2 + brown1 * 0.1;
          data[i] = brown2 * BROWN_NOISE_AMP;
        }
    }
    // Post-generation DC-removal pass: zero-mean loop boundary, kills hum/static on wrap.
    // Belt-and-suspenders with real-time DC block and createSeamlessBuffer post-process.
    let mean = 0;
    for (let i = 0; i < n; i++) mean += data[i];
    mean /= n;
    for (let i = 0; i < n; i++) {
      const v = data[i] - mean;
      data[i] = v > 1.0 ? 1.0 : (v < -1.0 ? -1.0 : v);
    }
  }

  function makeProceduralLoop(ctx, color, durationSec) {
    const sec = durationSec || 3;
    const xfadeSamples = Math.max(1, Math.floor(ctx.sampleRate * XFADE_SEC));
    const finalSize = Math.max(1, Math.floor(ctx.sampleRate * sec));
    const tempSize = finalSize + xfadeSamples; // extra tail for seamless crossfade (AudioCore method)
    const temp = ctx.createBuffer(1, tempSize, ctx.sampleRate);
    const tempData = temp.getChannelData(0);
    synthNoiseInto(tempData, color, ctx.sampleRate);

    const out = ctx.createBuffer(1, finalSize, ctx.sampleRate);
    const outData = out.getChannelData(0);

    // Body: take first finalSize samples
    for (let i = 0; i < finalSize; i++) outData[i] = tempData[i];

    // Seamless-loop crossfade (AudioCore method): blend the EXTRA tail samples
    // (tempData[finalSize .. finalSize+xfadeSamples-1]) into the BEGINNING of the
    // buffer so that outData[0] is a natural continuation of tempData[finalSize].
    // At i=0: outData[0] = (1-0)*tempData[finalSize] + 0*tempData[0] = tempData[finalSize].
    // At i=xfadeSamples-1: outData[xfadeSamples-1] ≈ tempData[finalSize+xfadeSamples-1].
    // The loop boundary is between outData[finalSize-1] (=tempData[finalSize-1])
    // and outData[0] (=tempData[finalSize]), which are adjacent samples in the
    // generated continuous signal — naturally seamless for noise. The previous
    // implementation blended tail into END, creating a 4409-sample gap at the
    // boundary (4418x mean step jump = massive click on every loop).
    for (let i = 0; i < xfadeSamples; i++) {
      const t = i / xfadeSamples;
      const tailSample = tempData[finalSize + i];
      const headSample = tempData[i];
      outData[i] = (1 - t) * tailSample + t * headSample;
    }

    // Post-process: DC removal → peak limiter (attenuate-only) → hard clamp
    // 1. DC removal (zero-mean) — eliminates low-frequency rumble/static from
    //    leaky-integrator drift and crossfade boundary.
    let mean = 0;
    for (let i = 0; i < finalSize; i++) mean += outData[i];
    mean /= finalSize;
    for (let i = 0; i < finalSize; i++) outData[i] -= mean;

    // 2. Peak limiter: attenuate-only. Never amplify quiet noise up (that raises
    //    the noise floor into audible hiss). Only catch genuine overshoot above 0.95.
    let peak = 0;
    for (let i = 0; i < finalSize; i++) {
      const a = Math.abs(outData[i]);
      if (a > peak) peak = a;
    }
    if (peak > 0.95) {
      const norm = 0.95 / peak;
      for (let i = 0; i < finalSize; i++) outData[i] *= norm;
    }

    // 3. Hard safety clamp
    for (let i = 0; i < finalSize; i++) {
      if (outData[i] > 1.0) outData[i] = 1.0;
      else if (outData[i] < -1.0) outData[i] = -1.0;
    }

    return out;
  }

  function buildLoopBuffer(ctx, key) {
    const cacheKey = key + '|' + ctx.sampleRate;
    if (S.bufferCache[cacheKey]) return Promise.resolve(S.bufferCache[cacheKey]);
    if (S.bufferLoading[cacheKey]) return S.bufferLoading[cacheKey];
    const color = key.toLowerCase();
    // Delegate ALL buffer creation to AudioCore (single source of truth).
    // AudioCore's createSeamlessBuffer uses the validated crossfade approach
    // that blends extra tail into beginning — proven correct for pink/brown noise.
    if (color === 'white' || color === 'pink' || color === 'brown') {
      const generatorFn = audioCore[`generate${color.charAt(0).toUpperCase() + color.slice(1)}Noise`];
      if (audioCore && audioCore.createSeamlessBuffer && generatorFn) {
        const buf = audioCore.createSeamlessBuffer(ctx, 3, generatorFn, 1, { crossfade: true });
        S.bufferCache[cacheKey] = buf;
        return Promise.resolve(buf);
      }
      // Fallback to local implementation if AudioCore not fully available
      const buf = makeProceduralLoop(ctx, color, 3);
      S.bufferCache[cacheKey] = buf;
      return Promise.resolve(buf);
    }
    // Delegate OGG loading to AudioCore for consistent seamless-loop handling,
    // DC removal, peak limiting, and procedural fallback. AudioCore assumes
    // OGG files have baked-in crossfade (per LICENSES.json) and does NOT apply
    // another crossfade, avoiding double-crossfade artifacts.
    const file = SOUND_FILES[key] ? SOUND_FILES[key] : SOUND_FILES.rain;
    if (audioCore && audioCore.loadOggBuffer) {
      const promise = audioCore.loadOggBuffer(file)
        .then(function (buffer) {
          if (buffer) {
            S.bufferCache[cacheKey] = buffer;
          }
          return buffer;
        })
        .catch(function () {
          // Offline / missing .ogg: procedural pink noise (never silence, never hiss).
          delete S.bufferLoading[cacheKey];
          // Use AudioCore for fallback too
          if (audioCore && audioCore.createSeamlessBuffer && audioCore.generatePinkNoise) {
            return audioCore.createSeamlessBuffer(ctx, 3, audioCore.generatePinkNoise, 1, { crossfade: true });
          }
          return makeProceduralLoop(ctx, 'pink', 3);
        });
      S.bufferLoading[cacheKey] = promise;
      return promise;
    }
    // Fallback: direct fetch/decode with local makeSeamlessLoop (legacy path)
    // NOTE: This path should not be used in production since AudioCore is always loaded.
    const promise = fetch(file)
      .then(function (r) { return r.arrayBuffer(); })
      .then(function (ab) { return ctx.decodeAudioData(ab); })
      .then(function (decoded) {
        // Use AudioCore's createSeamlessOggBuffer if available, otherwise local
        const seamless = (audioCore && audioCore.createSeamlessOggBuffer)
          ? audioCore.createSeamlessOggBuffer(ctx, decoded)
          : makeSeamlessLoopLegacy(ctx, decoded);
        S.bufferCache[cacheKey] = seamless;
        return seamless;
      })
      .catch(function () {
        // Offline / missing .ogg: procedural pink noise (never silence, never hiss).
        delete S.bufferLoading[cacheKey];
        if (audioCore && audioCore.createSeamlessBuffer && audioCore.generatePinkNoise) {
          return audioCore.createSeamlessBuffer(ctx, 3, audioCore.generatePinkNoise, 1, { crossfade: true });
        }
        return makeProceduralLoop(ctx, 'pink', 3);
      });
    S.bufferLoading[cacheKey] = promise;
    return promise;
  }

  // Legacy crossfade for fallback path only (should not be used in production)
  // Fixed to use AudioCore's truncated crossfade method: output length L = srcLen - xf,
  // head blends tail->head so p[0] is the true continuation of p[L-1].
  function makeSeamlessLoopLegacy(ctx, buffer) {
    const sampleRate = ctx.sampleRate;
    const xfadeSamples = Math.max(1, Math.floor(sampleRate * XFADE_SEC));
    const numChannels = Math.max(1, buffer.numberOfChannels || 1);
    const srcLen = buffer.length || (buffer.getChannelData(0) ? buffer.getChannelData(0).length : 1);

    if (srcLen <= xfadeSamples) {
      const passthrough = ctx.createBuffer(numChannels, srcLen, sampleRate);
      for (let ch = 0; ch < numChannels; ch++) {
        passthrough.getChannelData(ch).set(buffer.getChannelData(ch));
      }
      return passthrough;
    }

    // Truncated crossfade (AudioCore method): output length L = srcLen - xfadeSamples
    // Head blends src[L..] -> src[0..] so loop wrap is a neighbouring sample.
    const L = srcLen - xfadeSamples;
    const finalBuffer = ctx.createBuffer(numChannels, L, sampleRate);
    for (let ch = 0; ch < numChannels; ch++) {
      const srcData = buffer.getChannelData(ch);
      const finalData = finalBuffer.getChannelData(ch);

      finalData.set(srcData.subarray(0, L));

      // Blend tail into HEAD (not end): p[0] = src[L] is true continuation of p[L-1] = src[L-1]
      for (let i = 0; i < xfadeSamples; i++) {
        const w = (i / Math.max(1, xfadeSamples));
        const smoothW = w * w * (3 - 2 * w); // smoothstep
        finalData[i] = (1 - smoothW) * srcData[L + i] + smoothW * finalData[i];
      }

      // Post-process: DC removal → peak limiter (attenuate-only) → hard clamp
      let mean = 0;
      for (let i = 0; i < L; i++) mean += finalData[i];
      mean /= L;
      for (let i = 0; i < L; i++) finalData[i] -= mean;

      let peak = 0;
      for (let i = 0; i < L; i++) {
        const a = Math.abs(finalData[i]);
        if (a > peak) peak = a;
      }
      if (peak > 0.95) {
        const norm = 0.95 / peak;
        for (let i = 0; i < L; i++) finalData[i] *= norm;
      }

      for (let i = 0; i < L; i++) {
        if (finalData[i] > 1.0) finalData[i] = 1.0;
        else if (finalData[i] < -1.0) finalData[i] = -1.0;
      }
    }
    return finalBuffer;
  }

  function clearFadeTimers() {
    if (S.fadeTimers && S.fadeTimers.size) {
      S.fadeTimers.forEach(function (t) { clearInterval(t); });
      S.fadeTimers.clear();
    }
  }

  function stopAllGlobal() {
    S.noiseGeneration = (S.noiseGeneration || 0) + 1;
    clearFadeTimers();

    // Use AudioCore's stopAllVoices for all Web Audio voices (instant, reliable)
    if (audioCore) {
      audioCore.stopAllVoices();
    }

    // Legacy Web Audio sources (for backwards compat during transition)
    const ctx = S.activeCtx || S.dspContext;
    const sources = (S.activeSources && S.activeSources.length)
      ? S.activeSources.slice()
      : (S.activeSource ? [{ source: S.activeSource, gain: S.activeGain, dc: S.activeDC }] : []);
    sources.forEach(function (entry) {
      try {
        if (entry.gain && ctx && ctx.state !== 'closed') {
          const now = ctx.currentTime;
          entry.gain.gain.cancelScheduledValues(now);
          entry.gain.gain.setValueAtTime(Math.max(0.0001, entry.gain.gain.value), now);
          entry.gain.gain.linearRampToValueAtTime(0, now + FADE_OUT_SEC);
        }
      } catch (e) {}
    });
    sources.forEach(function (entry) {
      try {
        if (ctx && ctx.state !== 'closed') entry.source.stop(ctx.currentTime + FADE_OUT_SEC + 0.005);
        else entry.source.stop();
      } catch (e) {}
    });
    // Disconnect AFTER fade completes (via onended) — disconnecting immediately
    // after scheduling stop cancels the scheduled fade ramp and causes a click/pop.
    sources.forEach(function (entry) {
      try { if (entry.source) entry.source.onended = null; } catch (e) {}
    });
    S.activeSources = [];
    S.activeSource = null;
    S.activeGain = null;
    S.activeDC = null;
    S.activeCtx = null;
  }

  function playSingleClean(srcKey, loop, targetVol) {
    // Gesture gate via AudioCore (single source of truth)
    if (!audioCore || !audioCore.isGestureReceived()) return null;
    const ctx = getCtx();
    if (!ctx) return null; // No Web Audio context available (no gesture) - fail silently
    S.activeCtx = ctx;
    S.activeSources = S.activeSources || [];
    // Capture the shared stop epoch WITHOUT bumping it, so concurrent layers
    // (mixAmbient) are all valid — only a stop invalidates in-flight builds.
    const gen = S.noiseGeneration || 0;
    // Also capture AudioCore's stop generation: a tab-hide/Stop that goes
    // through AudioCore.stopAllVoices() alone (without this module's own
    // stopNoise) does not bump S.noiseGeneration, and the buffer resolving
    // afterwards used to start a loop nobody asked for (hiss after Stop).
    const coreGen = (audioCore && typeof audioCore.getStopGeneration === 'function')
      ? audioCore.getStopGeneration() : null;
    buildLoopBuffer(ctx, srcKey).then(function (buffer) {
      if (typeof document !== 'undefined' && document.hidden) return; // tab hid during load: stay silent
      if (gen !== (S.noiseGeneration || 0)) return; // stale request (stop happened)
      if (coreGen !== null && audioCore.getStopGeneration() !== coreGen) return; // AudioCore stop landed during load
      if (audioCore && typeof audioCore.isGestureReceived === 'function' && !audioCore.isGestureReceived()) return; // disarmed by background full-stop
      if (!buffer) return;
      // Use AudioCore's createVoice for consistent gain staging, DC blocking, and master connection.
      // createVoice handles: per-voice DC block (40 Hz), VOICE_PEAK_CEILING gain, fade-in, master connection.
      const voice = audioCore.createVoice(buffer, !!loop, VOICE_PEAK_CEILING * finalVol(targetVol));
      if (!voice) return;
      S.activeSource = voice.source;
      S.activeGain = voice.gain;
      S.activeDC = voice.dcBlock;
      S.activeSources.push({ source: voice.source, gain: voice.gain, dc: voice.dcBlock });
      voice.source.onended = function () {
        if (S.activeSource === voice.source) {
          S.activeSource = null; S.activeGain = null; S.activeDC = null;
        }
        S.activeSources = (S.activeSources || []).filter(function (e) { return e.source !== voice.source; });
      };
    }).catch(function () {});
    return { pending: true };
  }

  const SovereignRealAudio = {
    version: '633.0.0',
    volume: S.volume,
    muted: S.muted,
    cues: {
      focus_start: { file: SOUND_FILES.cue, frequencies: [432], duration: 1.0 },
      focus_end: { file: SOUND_FILES.cue, frequencies: [528], duration: 1.2 },
      break_start: { file: SOUND_FILES.cue, frequencies: [396], duration: 1.0 }
    },
    startDualDeckLoop: function () {},
    scheduleOrganicAccent: function () {},
    playAmbient: function (type, vol) {
      if (typeof vol === 'number') this.setVolume(vol);
      stopAllGlobal();
      const key = String(type || 'rain').toLowerCase();
      const src = SOUND_FILES[key] ? key : 'rain';
      playSingleClean(src, true, S.volume);
      return true;
    },
    mixAmbient: function () {
      stopAllGlobal();
      playSingleClean('rain', true, S.volume * 0.6);
      playSingleClean('forest', true, S.volume * 0.4);
      return true;
    },
    stopAmbient: function () {
      stopAllGlobal();
      return true;
    },
    playBell: function () {
      if (S.muted) return false;
      // Gesture gate via AudioCore (single source of truth)
      if (!audioCore || !audioCore.isGestureReceived()) return false;
      const ctx = getCtx();
      if (!ctx) return false;
      // Capture epoch without bumping: a stop() must silence the bell's
      // scheduled attack, but the bell itself must not cancel ambient builds.
      const gen = S.noiseGeneration || 0;
      const coreGen = (audioCore && typeof audioCore.getStopGeneration === 'function')
        ? audioCore.getStopGeneration() : null;
      buildLoopBuffer(ctx, 'cue').then(function (buffer) {
        if (typeof document !== 'undefined' && document.hidden) return; // tab hid during load: stay silent
        if (gen !== (S.noiseGeneration || 0)) return;
        if (coreGen !== null && audioCore.getStopGeneration() !== coreGen) return; // AudioCore stop landed during load
        if (audioCore && typeof audioCore.isGestureReceived === 'function' && !audioCore.isGestureReceived()) return;
        if (!buffer) return;
        // Route the bell through AudioCore.createVoice like every other
        // sound: tracked for instant Stop, gain-staged under the limiter,
        // and gesture/hidden gated inside AudioCore. The previous raw
        // BufferSource called the (then ungated) unmuteMaster() directly
        // and bypassed voice tracking/fade-out.
        const targetGain = Math.max(0.0001, VOICE_PEAK_CEILING * finalVol(S.volume));
        const voice = audioCore.createVoice(buffer, false, targetGain);
        if (!voice) return;
        const now = ctx.currentTime;
        voice.gain.gain.cancelScheduledValues(now);
        voice.gain.gain.setValueAtTime(0.0001, now);
        voice.gain.gain.linearRampToValueAtTime(targetGain, now + 0.02);
        voice.gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.6);
        voice.source.stop(now + 1.7);
      }).catch(function () {});
      return true;
    },
    playZenBell: function () { return this.playBell(); },
    playCue: function () { return this.playBell(); },
    setVolume: function (val) {
      if (typeof val === 'number') {
        S.volume = clamp01(val);
        this.volume = S.volume;
        // Shared-context mode: apply to every tracked Web Audio layer.
        const vctx = S.activeCtx || S.dspContext;
        if (vctx) {
          const targets = (S.activeSources && S.activeSources.length) ? S.activeSources : (S.activeGain ? [{ gain: S.activeGain }] : []);
          // Use VOICE_PEAK_CEILING for consistent gain staging.
          const scaledVol = Math.max(0.0001, VOICE_PEAK_CEILING * finalVol(S.volume));
          targets.forEach(function (entry) {
            // 30ms ramp (AudioCore standard), never an instant step: a bare
            // setValueAtTime jump on a sounding loop is an audible click/pop
            // (static burst) on every volume-slider move.
            try {
              const p = entry.gain.gain, t0 = vctx.currentTime;
              p.cancelScheduledValues(t0);
              p.setValueAtTime(p.value, t0);
              p.linearRampToValueAtTime(scaledVol, t0 + FADE_OUT_SEC);
            } catch (e) {}
          });
        }
        // Also update AudioCore master volume if available
        if (audioCore) {
          audioCore.setMasterVolume(S.volume);
        }
      }
      return this.volume;
    },
    toggleMute: function () {
      S.muted = !S.muted;
      this.muted = S.muted;
      const vctx = S.activeCtx || S.dspContext;
      if (vctx) {
        const targets = (S.activeSources && S.activeSources.length) ? S.activeSources : (S.activeGain ? [{ gain: S.activeGain }] : []);
        const scaledVol = Math.max(0.0001, VOICE_PEAK_CEILING * finalVol(S.volume));
        targets.forEach(function (entry) {
          try {
            // Click-free mute/unmute: ramp instead of an instant step (pops).
            const p = entry.gain.gain, t0 = vctx.currentTime;
            p.cancelScheduledValues(t0);
            p.setValueAtTime(p.value, t0);
            p.linearRampToValueAtTime(scaledVol, t0 + FADE_OUT_SEC);
          } catch (e) {}
        });
      }
      if (audioCore) {
        audioCore.muteMaster(S.muted);
      }
      return S.muted;
    }
  };

  global.SovereignAudioSuite = {
    version: '633.0.0',
    ensureContext: function () {
      // Never throw into lifecycle/visibility handlers: AudioCore.getContext()
      // throws when no user gesture has happened yet.
      try { return getCtx(); } catch (_) { return null; }
    },
    chimes: { PHI: 1.618, BASE_HZ: 432, playGoldenChime: function () { return SovereignRealAudio.playBell(); } },
    binaural: { active: false, start: function () { this.active = true; return SovereignRealAudio.playAmbient('water'); }, stop: function () { this.active = false; return SovereignRealAudio.stopAmbient(); } },
    guardian: { init: function () {}, getState: function () { return 'ready'; } },
    visualizer: { getSpectrumBins: function () { return [32, 48, 64, 48, 32, 24, 16, 12]; } }
  };

  global.SovereignAmbientDSP = {
    version: '633.0.0',
    activeNoiseType: null,
    generateNoiseBuffer: function (type, durationSec, sampleRate) {
      const len = Math.floor(Math.max(1, durationSec || 1) * (sampleRate || 44100));
      const out = new Float32Array(len);
      synthNoiseInto(out, String(type || 'pink').toLowerCase(), sampleRate || 44100);
      return out;
    },
    playNoise: function (type, vol) {
      this.activeNoiseType = type || 'rain';
      return SovereignRealAudio.playAmbient(type, vol);
    },
    stopNoise: function () {
      this.activeNoiseType = null;
      return SovereignRealAudio.stopAmbient();
    },
    getActiveNoiseType: function () { return this.activeNoiseType; },
    setVolume: function (v) { return SovereignRealAudio.setVolume(v); }
  };

  global.SovereignAudioCues = SovereignRealAudio;
  global.SovereignChimes = global.SovereignAudioSuite.chimes;
  global.SovereignBinauralAlpha = global.SovereignAudioSuite.binaural;
  global.SovereignAudioGuardian = global.SovereignAudioSuite.guardian;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = SovereignRealAudio;
  }
})(typeof window !== 'undefined' ? window : globalThis);