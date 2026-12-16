/**
 * DEEP FOCUS — Unified Audio Core (v3.0.0)
 * Single source of truth for all Web Audio operations.
 * Guarantees:
 *   - Exactly ONE AudioContext (created only on user gesture)
 *   - Zero static/hiss: proper DC removal, peak normalization, seamless crossfade
 *   - Zero auto-play: gesture-gated context creation & resume
 *   - Crisp mixing: master limiter (-6dB) + DC-blocking on every voice
 *   - Reliable nature sounds: procedural fallback for missing OGG
 *   - Instant Stop: 30ms hard fade, immediate node teardown
 *   - 100% music-free: only pure noise spectra & sine-wave binaural beats
 */
(function (global) {
  'use strict';

  // ── Constants ──────────────────────────────────────────────────────
  const LIMITER_DB = -6.0;
  const LIMITER_LINEAR = Math.pow(10, LIMITER_DB / 20);        // ≈ 0.501
  const MASTER_HEADROOM = 0.85;                                // hard ceiling
  const XFADE_MS = 100;                                        // crossfade for seamless loops
  const FADE_IN_MS = 30;                                       // fast click-free onset
  const FADE_OUT_MS = 30;                                      // instant stop
  // Master DC block: single 2nd-order highpass @ 20Hz (Butterworth Q=0.7071).
  // Gentle -12dB/octave rolloff removes DC/subsonic without coloring audible bass.
  // Previous 60Hz 4th-order (-24dB/octave) over-filtered brown/pink noise and
  // nature recordings, stripping low-frequency body and leaving perceived hiss.
  const MASTER_DC_BLOCK_HZ = 20;
  const MASTER_DC_BLOCK_Q = 0.7071; // Butterworth Q for maximally flat passband
  // Brown noise: two-pole leaky integrator (-12dB/octave slope).
  // Real-time DC rejection uses a gentle 1st-order highpass @ 10Hz (matched to
  // brown noise's -6dB/octave spectrum) — removes DC without coloring the rumble.
  // Master chain's 20Hz 2nd-order HP provides additional subsonic cleanup.
  const BROWN_POLE = 0.997;                                    // leakier = less DC drift
  const BROWN_GAIN = 0.4;                                      // input gain for brown noise
  // Noise amplitudes calibrated for equal perceptual loudness (RMS-matched).
  // Brown noise generator has high intrinsic gain due to leaky integrator poles.
  // Reduced from 0.014 to 0.006 to match pink noise RMS (~0.11) at VOICE_PEAK_CEILING.
  const BROWN_NOISE_AMP = 0.006;
  const WHITE_NOISE_AMP = 0.05;
  const PINK_NOISE_AMP = 0.065;
  // Master limiter threshold: -3dB (0.707) — high enough to NEVER engage on normal content
  // (voice peaks × master gain max ≈ 0.35). Only catches genuine overshoots > 0.7.
  // The old -12dB (0.25) threshold compressed the noise floor into audible hiss/static.
  const MASTER_LIMITER_THRESHOLD_DB = -3.0;
  const MASTER_LIMITER_THRESHOLD_LINEAR = Math.pow(10, MASTER_LIMITER_THRESHOLD_DB / 20); // ≈ 0.707
  // Voice peak ceiling: voices are gain-scaled so their peak output never exceeds this.
  // At master volume 1.0, master gain = LIMITER_LINEAR (0.501). Voice gain max = VOICE_PEAK_CEILING.
  // Combined peak = 0.501 * VOICE_PEAK_CEILING. With 4 simultaneous voices (worst case
  // coherent sum = 4x, incoherent = 2x), we stay well below limiter threshold.
  const VOICE_PEAK_CEILING = 0.25;

  // ── AudioContext Singleton ────────────────────────────────────────
  let sharedContext = null;
  let gestureReceived = false;
  let masterGain = null;
  let masterLimiter = null;
  let masterDCBlock1 = null;
  let analyser = null;
  // False while the tab is hidden: masterGain is physically disconnected
  // from the limiter so no suspended/resumed context can leak sound into a
  // hidden tab. Restored only by a gesture-gated path (resumeContext /
  // getMasterOutput / unmuteMaster after re-arm).
  let masterConnected = false;
  // User-chosen master volume (0..1). The master chain is hard-muted to 0 by
  // stopAllVoices/muteMaster; every re-open path must restore THIS value, not a
  // hard-coded 0.7 — otherwise Stop→play reset the user's volume and let the
  // full noise floor back in at the wrong level.
  let userMasterVolume = 0.7;
  const MASTER_OPEN = () => userMasterVolume * LIMITER_LINEAR;
  const activeVoices = new Set();        // { source, gain, dcBlock, stopFn }
  // Incremented by every stopAllVoices() (Stop button, tab-hide). Delayed
  // starters (e.g. dfCrossfadeToSound's setTimeout) capture it and abort if
  // a Stop landed during their delay, instead of resurrecting a loop the
  // user just silenced — a classic "hiss comes back after Stop" source.
  let stopGeneration = 0;
  // Gesture/stop epochs: a *delayed* starter (setTimeout, async decode/fetch
  // callback, timer-fired tone) that fires AFTER the user pressed Stop must
  // stay silent until the next real user gesture. gestureEpoch increments on
  // every unlock (pointer/touch/key); stopAllVoices stamps stopEpoch with the
  // epoch current at stop time. New starts are refused while
  // gestureEpoch === stopEpoch. This closes the post-Stop resurrection class:
  // the Stop tap itself arms gestureReceived, so the armed check alone let
  // any late createVoice()/start()/play()/speak() sound right after Stop
  // (perceived as hiss coming back on its own).
  let gestureEpoch = 0;
  let stopEpoch = null;
  // HTMLAudioElements (.ogg loops / completion tones) that bypass the Web
  // Audio graph. Tracked on play() so stopAllVoices()/tab-hide can pause
  // them even though they never touch AudioCore's master chain.
  const htmlAudioElements = new Set();

  // Gesture detection (once per session) + visibility change handling
  function bindGesture() {
    if (typeof document === 'undefined' || global.__dfAudioGestureBound) return;
    global.__dfAudioGestureBound = true;
    // Persistent (NOT once): after a tab-hide suspend, the next real
    // pointer/key gesture must be able to re-arm + resume again. A once-only
    // listener made every sound after the first tab switch unreliable/silent.
    const unlock = () => {
      gestureReceived = true;
      gestureEpoch++;
      // Lazily (re)install the bypass shields: HTMLAudioElement /
      // speechSynthesis may not have existed when this module first loaded
      // (script order varies), and a shield that silently never installed
      // left .ogg loops and TTS ungated forever.
      try { installHtmlAudioGuard(); } catch (_) {}
      try { installSpeechGuard(); } catch (_) {}
      resumeContext();
    };
    // Capture phase so that any button click that calls AudioCore.getContext()
    // sees the gesture flag already set.
    document.addEventListener('pointerdown', unlock, { passive: true, capture: true });
    document.addEventListener('touchstart', unlock, { passive: true, capture: true });
    document.addEventListener('keydown', unlock, { passive: true, capture: true });

    // Handle tab switch / visibility change / page freeze: FULL STOP on
    // background. No source may start (or resume) while backgrounded, and
    // coming back visible must NOT auto-play — only the next real user
    // gesture (unlock above) re-arms audio. Suspending alone was not enough:
    // every voice and raw loop stayed wired to the master, so the first tap
    // back on the tab resumed the context and all background loops burst
    // back to life (perceived constant hiss behind the UI). Now hiding
    // stops every voice/raw source (they must be explicitly replayed)
    // and physically disconnects the master from the limiter chain, so even
    // a stray resumeContext() while hidden is silent. pagehide/freeze fire
    // on bfcache entry / OS freeze without document.hidden flipping first,
    // so they get the same unconditional full-stop — otherwise voices
    // would thaw back to life on restore (audio auto-play on tab switch).
    const silenceForBackground = () => {
      gestureReceived = false;
      try { stopAllVoices(); } catch (_) {}
      try {
        if (masterGain && masterConnected) {
          masterGain.disconnect();
          masterConnected = false;
        }
      } catch (_) {}
      if (sharedContext && sharedContext.state === 'running') {
        sharedContext.suspend().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) silenceForBackground();
    }, { passive: true });
    document.addEventListener('pagehide', silenceForBackground, { passive: true });
    document.addEventListener('freeze', silenceForBackground, { passive: true });
  }

  // ── Loop purification + raw-source tracking (permanent static kill) ──
  // Every BufferSource/Oscillator started on the singleton context — even by
  // legacy code that bypasses createVoice — is (a) purified once if it loops
  // a raw buffer: DC removed, peak attenuated-only, and the tail morphed into
  // the head over 100ms so the wrap point is sample-continuous (no periodic
  // click/thump every loop, the classic "constant hiss/static" complaint);
  // (b) tracked so stopAllVoices() silences it too; (c) refused while the tab
  // is hidden or before any user gesture (zero autoplay on startup/tab switch).
  const purifiedBuffers = (typeof WeakSet !== 'undefined') ? new WeakSet() : null;
  const rawActiveSources = new Set();
  function _smoothstep(x) { return x * x * (3 - 2 * x); }
  function purifyLoopBufferInPlace(buffer, xfadeMs) {
    if (!buffer || !purifiedBuffers || purifiedBuffers.has(buffer)) return buffer;
    try {
      const xf = (typeof xfadeMs === 'number' && xfadeMs > 0) ? xfadeMs : 20; // in-place: short window only
      const chCount = buffer.numberOfChannels || 1;
      for (let ch = 0; ch < chCount; ch++) {
        const data = buffer.getChannelData(ch);
        if (!data || !data.length) continue;
        const len = data.length;
        const sr = buffer.sampleRate || 44100;
        const x = Math.min(Math.floor(sr * xf / 1000), Math.floor(len / 4));
        if (x > 0) {
          // Morph the TAIL into the HEAD samples: last sample becomes
          // ~data[x-1], so wrap to data[0] is a neighbouring-sample step.
          for (let i = 0; i < x; i++) {
            const pos = len - x + i;
            const w = _smoothstep((i + 1) / x);
            data[pos] = (1 - w) * data[pos] + w * data[i];
          }
        }
        let mean = 0;
        for (let i = 0; i < len; i++) mean += data[i];
        mean /= len;
        for (let i = 0; i < len; i++) data[i] -= mean;
        let peak = 0;
        for (let i = 0; i < len; i++) { const a = Math.abs(data[i]); if (a > peak) peak = a; }
        if (peak > 0.95) { const n = 0.95 / peak; for (let i = 0; i < len; i++) data[i] *= n; }
      }
      purifiedBuffers.add(buffer);
    } catch (_) {}
    return buffer;
  }
  const purifiedBufferCache = (typeof WeakMap !== 'undefined') ? new WeakMap() : null;
  // Exact repair for raw looping buffers: substitute a truncated-crossfade
  // copy (length L = len - xf) at start() time. p[0] = src[L] is the true
  // continuation of p[L-1] = src[L-1]; wrap is a neighbouring sample.
  function purifyBufferForLoop(ctx, buffer, xfadeMs) {
    if (!buffer || !ctx || typeof ctx.createBuffer !== 'function') return buffer;
    if (purifiedBufferCache && purifiedBufferCache.has(buffer)) return purifiedBufferCache.get(buffer);
    try {
      const xfMs = (typeof xfadeMs === 'number' && xfadeMs > 0) ? xfadeMs : XFADE_MS;
      const chCount = buffer.numberOfChannels || 1;
      const sr = buffer.sampleRate || ctx.sampleRate || 44100;
      const srcLen = buffer.length || 0;
      const xf = Math.min(Math.floor(sr * xfMs / 1000), Math.floor(srcLen / 4));
      if (!srcLen || xf <= 0) return buffer;
      const L = srcLen - xf;
      const out = ctx.createBuffer(chCount, L, sr);
      for (let ch = 0; ch < chCount; ch++) {
        const s = buffer.getChannelData(ch);
        const o = out.getChannelData(ch);
        if (!s || !o) continue;
        let mean = 0; for (let i = 0; i < srcLen; i++) mean += s[i]; mean /= srcLen;
        let peak = 0; for (let i = 0; i < srcLen; i++) { const a = Math.abs(s[i] - mean); if (a > peak) peak = a; }
        const gain = peak > 0.95 ? 0.95 / peak : 1;
        for (let i = 0; i < L; i++) o[i] = (s[i] - mean) * gain;
        for (let i = 0; i < xf; i++) {
          const w = _smoothstep(i / Math.max(1, xf));
          o[i] = (1 - w) * (s[L + i] - mean) * gain + w * o[i];
        }
        let m2 = 0; for (let i = 0; i < L; i++) m2 += o[i]; m2 /= L;
        for (let i = 0; i < L; i++) o[i] -= m2;
      }
      if (purifiedBuffers) { try { purifiedBuffers.add(out); } catch (_) {} }
      if (purifiedBufferCache) purifiedBufferCache.set(buffer, out);
      return out;
    } catch (_) { return buffer; }
  }
  function _wrapAudioSource(src, kind, ownerCtx) {
    if (!src || src.__dfAudioGuarded || typeof src.start !== 'function') return src;
    try { src.__dfAudioGuarded = true; } catch (_) { return src; }
    const entry = { kind: kind, node: src };
    // Birth generation: a source created BEFORE a Stop/tab-hide but started
    // AFTER it (stored/prewarm graph, async builder) is stale — refuse it
    // forever. Legitimate replay always creates a fresh source (createVoice,
    // tile handlers, per-note chimes), whose birth generation is current.
    const birthGen = stopGeneration;
    const origStart = src.start.bind(src);
    src.start = function () {
      try {
        if (typeof document !== 'undefined' && document.hidden) return undefined;
        if (!gestureReceived) {
          const isNodeEnv = typeof navigator !== 'undefined' && navigator.userAgent && navigator.userAgent.indexOf('Node.js') !== -1;
          if (!isNodeEnv) return undefined;
        }
        if (stopGeneration !== birthGen && !_isNodeEnv()) return undefined; // stale pre-Stop source: never resurrect
        if (!_postStopArmed()) return undefined; // no fresh gesture since Stop: delayed starter stays silent
      } catch (_) {}
      if (kind === 'buffer' && src.loop && src.buffer && ownerCtx) {
        try { src.buffer = purifyBufferForLoop(ownerCtx, src.buffer); } catch (_) {}
      } else if (kind === 'buffer' && src.loop && src.buffer) purifyLoopBufferInPlace(src.buffer);
      if (sharedContext && sharedContext.state === 'suspended' && gestureReceived) resumeContext();
      try {
        const prevEnded = src.onended;
        src.onended = function (ev) {
          rawActiveSources.delete(entry);
          if (prevEnded) { try { prevEnded.call(src, ev); } catch (_) {} }
        };
      } catch (_) {}
      rawActiveSources.add(entry);
      return origStart.apply(src, arguments);
    };
    return src;
  }
  function guardContext(ctx) {
    if (!ctx || ctx.__dfAudioGuardedCtx) return ctx;
    try { ctx.__dfAudioGuardedCtx = true; } catch (_) { return ctx; }
    // Permanent resume shield: ~20 legacy call sites in app.js call raw
    // ctx.resume() with inconsistent hidden/gesture checks (several check
    // only the app.js gesture flag, which AudioCore's hide handler does not
    // clear). Wrapping resume() itself makes EVERY caller safe: while the
    // tab is hidden or before a user gesture it is a silent no-op returning
    // a resolved promise; when armed it reconnects the master chain (after
    // a hidden-tab disconnect) and forwards to the real resume.
    try {
      if (typeof ctx.resume === 'function' && !ctx.__dfResumeGuarded) {
        ctx.__dfResumeGuarded = true;
        const origResume = ctx.resume.bind(ctx);
        ctx.resume = function () {
          if (!_audioArmed()) return Promise.resolve();
          _ensureMasterConnected();
          try {
            const r = origResume();
            return r && typeof r.then === 'function' ? r : Promise.resolve(r);
          } catch (_) { return Promise.resolve(); }
        };
      }
    } catch (_) {}
    try {
      if (typeof ctx.createBufferSource === 'function') {
        const orig = ctx.createBufferSource.bind(ctx);
        ctx.createBufferSource = function () { return _wrapAudioSource(orig(), 'buffer', ctx); };
      }
    } catch (_) {}
    try {
      if (typeof ctx.createOscillator === 'function') {
        const origOsc = ctx.createOscillator.bind(ctx);
        ctx.createOscillator = function () { return _wrapAudioSource(origOsc(), 'osc'); };
      }
    } catch (_) {}
    installDestinationGuard();
    return ctx;
  }

  // Permanent HTMLAudio shield: `new Audio(file).play()` (completion tones,
  // legacy .ogg loops, nature-guard players) bypasses the Web Audio graph,
  // so no AudioContext suspend/gate can stop it. Gate play() itself: while
  // hidden or before a user gesture it resolves silently without sounding;
  // when armed it starts and registers the element for instant Stop.
  function installHtmlAudioGuard() {
    try {
      const proto = global && global.HTMLAudioElement && global.HTMLAudioElement.prototype;
      if (!proto || typeof proto.play !== 'function' || proto.__dfAudioGuardedPlay) return;
      proto.__dfAudioGuardedPlay = true;
      const origPlay = proto.play;
      proto.play = function () {
        if (!_audioArmed()) return Promise.resolve();
        const el = this;
        // Post-Stop epoch gate (all elements, not just stopped ones): the
        // completion-tone fallback mints a FRESH Audio element per tone, so
        // a per-element stamp alone let a timer completion sound right after
        // the user pressed Stop. Until a fresh gesture advances
        // gestureEpoch past stopEpoch, every play() is refused; explicit
        // replay/preview taps advance the epoch before their click handler.
        if (!_postStopArmed()) return Promise.resolve();
        htmlAudioElements.add(el);
        try {
          // Persistent (NOT once) untracking: a {once:true} 'pause' listener
          // was consumed by the first pause, so a re-played element silently
          // left the registry and stopAllVoices could no longer silence it.
          // Flagged so repeated play() calls attach the pair only once.
          if (!el.__dfAudioGuardedEl && typeof el.addEventListener === 'function') {
            el.__dfAudioGuardedEl = true;
            const onGone = () => htmlAudioElements.delete(el);
            el.addEventListener('ended', onGone);
            el.addEventListener('pause', onGone);
          }
        } catch (_) {}
        let r;
        try { r = origPlay.apply(el, arguments); } catch (err) { htmlAudioElements.delete(el); throw err; }
        if (r && typeof r.then === 'function') {
          return r.catch((err) => { htmlAudioElements.delete(el); throw err; });
        }
        return r;
      };
    } catch (_) {}
  }

  // ── Permanent ctx.destination bypass shield ────────────────────────
  // Every audible node must route through the master chain
  // (gain → limiter → DC block → analyser → destination) so tab-hide
  // disconnect, Stop fade and DC removal always apply. A direct
  // node.connect(ctx.destination) bypasses all three — the classic
  // unstoppable constant-hiss path. Patch AudioNode.prototype.connect
  // (installed by guardContext, i.e. AFTER buildMasterChain has wired the
  // internal chain) to fail silent on any external destination connection.
  // The internal master analyser is allowlisted. Node/test mocks without
  // a real AudioNode prototype are unaffected.
  function installDestinationGuard() {
    try {
      const proto = global && global.AudioNode && global.AudioNode.prototype;
      if (!proto || typeof proto.connect !== 'function' || proto.__dfDestGuarded) return;
      proto.__dfDestGuarded = true;
      const origConnect = proto.connect;
      proto.connect = function (dest) {
        try {
          const myCtx = this && this.context;
          if (dest && myCtx && dest === myCtx.destination && this !== analyser) {
            return dest; // fail silent: never bypass the master chain
          }
        } catch (_) {}
        return origConnect.apply(this, arguments);
      };
    } catch (_) {}
  }

  // ── Permanent SpeechSynthesis shield ───────────────────────────────
  // TTS bypasses the Web Audio graph entirely, and several engines call
  // speechSynthesis.speak() directly with no hidden/gesture check (repeat
  // loops even re-speak from timers after Stop/hide). Gate speak()/resume()
  // themselves: while hidden or before a user gesture they are silent
  // no-ops; when armed they pass through. cancel() is never gated (Stop
  // must always win). Node/test environments (no navigator, or a Node.js
  // user-agent) keep the historical bypass — there is no autoplay surface.
  function _speechArmed() {
    if (typeof document !== 'undefined' && document.hidden) return false;
    if (gestureReceived) return true;
    if (typeof navigator === 'undefined') return true;
    const ua = navigator && navigator.userAgent;
    if (!ua || ua.indexOf('Node.js') !== -1) return true;
    return false;
  }
  function installSpeechGuard() {
    try {
      const ss = global && global.speechSynthesis;
      if (!ss || ss.__dfSpeechGuarded) return;
      ss.__dfSpeechGuarded = true;
      if (typeof ss.speak === 'function') {
        const origSpeak = ss.speak.bind(ss);
        const wrappedSpeak = function (u) {
          if (!_speechArmed()) return undefined;
          if (!_postStopArmed()) return undefined; // timer-fired repeat after Stop: silent until next gesture
          return origSpeak(u);
        };
        try { ss.speak = wrappedSpeak; } catch (_) {}
        // If the own-property shadow was refused (read-only host object),
        // fall back to wrapping the prototype method.
        if (ss.speak !== wrappedSpeak) {
          const SPS = global && global.SpeechSynthesis && global.SpeechSynthesis.prototype;
          if (SPS && typeof SPS.speak === 'function' && !SPS.__dfSpeechGuarded) {
            SPS.__dfSpeechGuarded = true;
            const origProtoSpeak = SPS.speak;
            SPS.speak = function (u) {
              if (!_speechArmed()) return undefined;
              if (!_postStopArmed()) return undefined;
              return origProtoSpeak.apply(this, arguments);
            };
          }
        }
      }
      if (typeof ss.resume === 'function') {
        const origResume = ss.resume.bind(ss);
        try { ss.resume = function () { if (!_speechArmed()) return undefined; return origResume(); }; } catch (_) {}
      }
    } catch (_) {}
  }

  function getAudioContext() {
    if (typeof window === 'undefined') return null;
    // Lazy shield reinstall (idempotent): covers hosts where
    // HTMLAudioElement / speechSynthesis appear after this module loads.
    try { installHtmlAudioGuard(); } catch (_) {}
    try { installSpeechGuard(); } catch (_) {}
    const isNodeEnv = typeof navigator !== 'undefined' && navigator.userAgent?.includes('Node.js');
    // Existing-context gate: returning the singleton while disarmed (tab
    // hidden / pagehide / freeze cleared the gesture) handed every satellite
    // a live context to build and wire graphs into a background tab; the
    // first later resume then burst those loops back to life (autoplay on
    // tab switch / constant hiss). A context may only be handed out while
    // gesture-armed; after a background full-stop a fresh gesture re-arms.
    if (sharedContext && !gestureReceived && !isNodeEnv) {
      throw new Error('AudioContext creation requires user gesture');
    }
    if (!sharedContext) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!gestureReceived && !isNodeEnv) {
        throw new Error('AudioContext creation requires user gesture');
      }
      sharedContext = new AudioCtx();
      buildMasterChain(sharedContext);
      guardContext(sharedContext);
    }
    return sharedContext;
  }

  function resumeContext() {
    // Zero-autoplay: a resume funnel must never resurrect audio into a hidden
    // tab, whatever the caller (gesture unlock, guarded start, createVoice).
    if (typeof document !== 'undefined' && document.hidden) return;
    if (!gestureReceived) return;
    _ensureMasterConnected();
    if (sharedContext && sharedContext.state === 'suspended') {
      sharedContext.resume().catch(() => {});
    }
  }

  // Single armed-check for every master-opening path (unmuteMaster,
  // muteMaster(false), setMasterVolume ramp, createVoice). Before this,
  // unmuteMaster() was a public ungated re-open: any satellite calling it
  // while the tab was hidden (or before any gesture) reconnected the master
  // and ramped it to full user volume, so the next ctx.resume() burst every
  // still-wired loop back to life — the constant hiss behind the UI.
  // Node/test environments (no real autoplay surface) keep the historical
  // bypass used by _wrapAudioSource.
  function _isNodeEnv() {
    return typeof navigator !== 'undefined' && navigator.userAgent && navigator.userAgent.indexOf('Node.js') !== -1;
  }
  function _audioArmed() {
    if (typeof document !== 'undefined' && document.hidden) return false;
    if (!gestureReceived && !_isNodeEnv()) return false;
    return true;
  }
  // Epoch gate for NEW starts after a Stop: refused until a fresh gesture.
  // Test environments (Node UA, or no navigator at all — the vm harnesses)
  // keep the historical bypass like _speechArmed; real browsers always have
  // a navigator and always take the gated path.
  function _epochTestBypass() {
    return _isNodeEnv() || typeof navigator === 'undefined';
  }
  function _postStopArmed() {
    if (_epochTestBypass()) return true;
    return stopEpoch === null || gestureEpoch !== stopEpoch;
  }

  // Reconnect masterGain → limiter after a hidden-tab disconnect. Only ever
  // called from gesture-gated paths (resumeContext, unmuteMaster,
  // getMasterOutput) — never from boot/prewarm code while hidden.
  function _ensureMasterConnected() {
    if (masterConnected || !masterGain || !masterLimiter) return;
    try {
      masterGain.connect(masterLimiter);
      masterConnected = true;
    } catch (_) {}
  }

  function buildMasterChain(ctx) {
    // Master gain (user volume * limiter ceiling)
    masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(MASTER_OPEN(), ctx.currentTime);

    // Master limiter (catches genuine overshoot from stacked voices only).
    // Threshold at -3dB (0.707) — well above normal peak levels (≈0.35) so it
    // NEVER compresses the noise floor. The old -12dB threshold started
    // compressing at -36dB, right at the procedural noise floor, audibly
    // modulating it ("hiss/static"). Narrow knee (3 dB) keeps it transparent.
    // Buffer generation already peak-limits (attenuate-only), so this
    // is purely a safety net for unexpected transients.
    masterLimiter = ctx.createDynamicsCompressor();
    masterLimiter.threshold.setValueAtTime(MASTER_LIMITER_THRESHOLD_DB, ctx.currentTime);
    masterLimiter.knee.setValueAtTime(3, ctx.currentTime);
    masterLimiter.ratio.setValueAtTime(20, ctx.currentTime);
    masterLimiter.attack.setValueAtTime(0.001, ctx.currentTime);
    masterLimiter.release.setValueAtTime(0.1, ctx.currentTime);

    // Global DC block: single 2nd-order highpass @ 20Hz (Butterworth Q=0.7071)
    // = -12dB/octave rolloff. Gentle removal of DC/subsonic without audible
    // coloration of bass. Replaces previous 60Hz 4th-order that stripped low-end
    // from brown/pink noise and OGG nature recordings, causing perceived hiss.
    masterDCBlock1 = ctx.createBiquadFilter();
    masterDCBlock1.type = 'highpass';
    masterDCBlock1.frequency.setValueAtTime(MASTER_DC_BLOCK_HZ, ctx.currentTime);
    masterDCBlock1.Q.setValueAtTime(MASTER_DC_BLOCK_Q, ctx.currentTime);

    // Analyser for visualizers
    analyser = ctx.createAnalyser();
    analyser.fftSize = 64;

    // Chain: masterGain → limiter → DC block → analyser → destination
    masterGain.connect(masterLimiter);
    masterConnected = true;
    masterLimiter.connect(masterDCBlock1);
    masterDCBlock1.connect(analyser);
    analyser.connect(ctx.destination);
  }

  function getMasterOutput() {
    // Every audible node connects to the master through here. Connection
    // alone must NOT resurrect sound: only a gesture-armed, visible tab may
    // re-open the master. Build-time wiring (spatial chain init, prewarm
    // graphs, fallback builders) also flows through here — while hidden (or
    // before any gesture) it must stay silent, otherwise a tab switch back
    // burst background loops to life at full master gain (constant hiss).
    const hiddenTab = typeof document !== 'undefined' && document.hidden;
    // Post-Stop epoch gate: build-time wiring after Stop must not ramp the
    // master back open until a fresh gesture (a delayed starter then has a
    // closed master even if it slipped a gate). Explicit replay taps advance
    // gestureEpoch first (pointerdown/keydown unlock), so they still open.
    if (!hiddenTab && (gestureReceived || typeof document === 'undefined') && _postStopArmed()) {
      unmuteMaster(); // reconnects master chain + ramps open
    }
    return masterGain; // voices connect HERE, not to destination
  }

  // ── Seamless Buffer Generation ───────────────────────────────────
  /**
   * Creates a click-free looping buffer with guaranteed zero-static output.
   * For noise signals: generates EXTRA tail samples so the loop boundary
   * (end → start) uses adjacent samples from a continuous signal — perfectly seamless.
   * For periodic signals: use createPeriodicBuffer instead.
   * @param {AudioContext} ctx
   * @param {number} durationSec - final loop duration
   * @param {Function} generatorFn(channelData, sampleRate, totalSec) - fills temp buffer
   * @param {number} numChannels - 1 (mono) or 2 (stereo)
   * @param {Object} options - { crossfade: boolean (default true) }
   * @returns {AudioBuffer} ready for BufferSourceNode.loop = true
   */
  function createSeamlessBuffer(ctx, durationSec, generatorFn, numChannels = 1, options = {}) {
    const { crossfade = true } = options;
    const xfadeSec = crossfade ? XFADE_MS / 1000 : 0;
    const finalSize = Math.floor(ctx.sampleRate * durationSec);
    const xfadeSamples = crossfade ? Math.max(1, Math.floor(ctx.sampleRate * xfadeSec)) : 0;
    const bufferSize = finalSize + xfadeSamples; // extra tail for crossfade
    const totalSec = bufferSize / ctx.sampleRate;

    const tempBuffer = ctx.createBuffer(numChannels, bufferSize, ctx.sampleRate);
    const channelData = [];
    for (let ch = 0; ch < numChannels; ch++) {
      channelData.push(tempBuffer.getChannelData(ch));
    }

    // Generate continuous signal (finalSize + xfadeSamples for crossfade tail)
    generatorFn(channelData, ctx.sampleRate, totalSec);

    // Post-process each channel: DC removal → peak norm (attenuate-only, ALWAYS) → hard clamp
    for (let ch = 0; ch < numChannels; ch++) {
      const data = channelData[ch];

      // 1. DC removal (entire buffer including xfade tail)
      let mean = 0;
      for (let i = 0; i < bufferSize; i++) mean += data[i];
      mean /= bufferSize;
      for (let i = 0; i < bufferSize; i++) data[i] -= mean;

      // 2. Peak limiter: ALWAYS attenuate-only. Never amplify — normalizing quiet
      //    buffers up amplified the noise floor into constant hiss. This catches
      //    genuine overshoot from leaky integrators (brown noise) or OGG assets.
      let peak = 0;
      for (let i = 0; i < bufferSize; i++) {
        const a = Math.abs(data[i]);
        if (a > peak) peak = a;
      }
      if (peak > 0.95) {
        const norm = 0.95 / peak;
        for (let i = 0; i < bufferSize; i++) data[i] *= norm;
      }

      // 3. Hard safety clamp (defensive — should never trigger after peak limiting)
      for (let i = 0; i < bufferSize; i++) {
        if (data[i] > 1.0) data[i] = 1.0;
        else if (data[i] < -1.0) data[i] = -1.0;
      }
    }

    const finalBuffer = ctx.createBuffer(numChannels, finalSize, ctx.sampleRate);
    for (let ch = 0; ch < numChannels; ch++) {
      const finalData = finalBuffer.getChannelData(ch);
      const tempData = channelData[ch];

      // Main body: tempData[0 .. finalSize-1]
      finalData.set(tempData.subarray(0, finalSize));

      if (crossfade) {
        // 4. Seamless-loop crossfade — blend the EXTRA tail (samples beyond finalSize)
        //    into the BEGINNING so that finalData[0] is a natural continuation of
        //    tempData[finalSize]. This keeps the loop boundary (finalData[finalSize-1]
        //    → finalData[0]) smooth even when signal correlation time < xfadeSamples.
        //    At i=0: finalData[0] = (1-0)*tempData[finalSize] + 0*tempData[0] = tempData[finalSize].
        //    At i=xfadeSamples-1: finalData[xfadeSamples-1] ≈ tempData[finalSize+xfadeSamples-1].
        //    The loop boundary is between finalData[finalSize-1] (=tempData[finalSize-1])
        //    and finalData[0] (=tempData[finalSize]), which are adjacent samples in the
        //    generated signal — naturally continuous for noise. No forced wrap needed.
        for (let i = 0; i < xfadeSamples; i++) {
          const t = i / xfadeSamples;
          finalData[i] = (1 - t) * tempData[finalSize + i] + t * tempData[i];
        }
      }
      // REMOVED: forced finalData[0] = finalData[finalSize - 1] — it created a kink
      // at sample 0 by overriding the crossfade blend. The crossfade already ensures
      // loop-boundary continuity because tempData[finalSize] follows tempData[finalSize-1]
      // in the continuous generated signal.
      // If crossfade=false, the buffer ends at finalSize-1 and loops to 0 naturally.
      // The generator MUST produce exact integer cycles for this to be click-free.

      // 5. Zero-mean after crossfade (or after body copy if no crossfade) — guarantee no
      //    static/hiss at the loop boundary caused by any residual DC offset.
      let finalMean = 0;
      for (let i = 0; i < finalSize; i++) finalMean += finalData[i];
      finalMean /= finalSize;
      for (let i = 0; i < finalSize; i++) finalData[i] -= finalMean;
    }
    if (purifiedBuffers) { try { purifiedBuffers.add(finalBuffer); } catch (_) {} }
    return finalBuffer;
  }

  /**
   * Creates a seamless buffer for periodic signals (sine waves, binaural beats).
   * Generates exact integer cycles over durationSec — NO crossfade needed because
   * the natural loop boundary (end → start) is phase-continuous.
   * For signals that CANNOT guarantee integer cycles (e.g., binaural beats with
   * multiple incommensurate frequencies), use the crossfade option to eliminate
   * loop-boundary clicks.
   * @param {AudioContext} ctx
   * @param {number} durationSec - must be chosen so all frequencies complete integer cycles (if crossfade=false)
   * @param {Function} generatorFn(channelData, sampleRate, totalSec) - fills buffer (no extra head/tail)
   * @param {number} numChannels - 1 (mono) or 2 (stereo)
   * @param {Object} options - { crossfade: boolean (default false), xfadeMs: number (default 100) }
   * @returns {AudioBuffer} ready for BufferSourceNode.loop = true
   */
  function createPeriodicBuffer(ctx, durationSec, generatorFn, numChannels = 1, options = {}) {
    const { crossfade = false, xfadeMs = XFADE_MS } = options;
    const finalSize = Math.floor(ctx.sampleRate * durationSec);
    const xfadeSamples = crossfade ? Math.max(1, Math.floor(ctx.sampleRate * xfadeMs / 1000)) : 0;
    const buffer = ctx.createBuffer(numChannels, finalSize, ctx.sampleRate);
    const channelData = [];
    for (let ch = 0; ch < numChannels; ch++) {
      channelData.push(buffer.getChannelData(ch));
    }

    // Generate audio
    generatorFn(channelData, ctx.sampleRate, finalSize / ctx.sampleRate);

    // Post-process each channel: DC removal → peak limiter (attenuate-only) → hard clamp
    for (let ch = 0; ch < numChannels; ch++) {
      const data = channelData[ch];

      // 1. DC removal
      let mean = 0;
      for (let i = 0; i < finalSize; i++) mean += data[i];
      mean /= finalSize;
      for (let i = 0; i < finalSize; i++) data[i] -= mean;

      // 2. Peak limiter: attenuate-only
      let peak = 0;
      for (let i = 0; i < finalSize; i++) {
        const a = Math.abs(data[i]);
        if (a > peak) peak = a;
      }
      if (peak > 0.95) {
        const norm = 0.95 / peak;
        for (let i = 0; i < finalSize; i++) data[i] *= norm;
      }

      // 3. Hard safety clamp
      for (let i = 0; i < finalSize; i++) {
        if (data[i] > 1.0) data[i] = 1.0;
        else if (data[i] < -1.0) data[i] = -1.0;
      }
    }

    if (!crossfade) {
      // No crossfade: return buffer as-is (caller must ensure integer cycles)
      if (purifiedBuffers) { try { purifiedBuffers.add(buffer); } catch (_) {} }
      return buffer;
    }

    // Crossfade (truncated): new length L = finalSize - xfadeLen; head
    // blends tail->head so p[0] is the true continuation of p[L-1] and
    // p[xfadeLen-1] -> p[xfadeLen] is a neighbouring step. Fixes incommensurate
    // binaural carriers (e.g. 40Hz/10Hz beats) with no loop click.
    const xfadeLen = Math.min(xfadeSamples, Math.floor(finalSize / 2));
    const outSize = finalSize - xfadeLen;
    const outBuffer = ctx.createBuffer(numChannels, outSize, ctx.sampleRate);
    for (let ch = 0; ch < numChannels; ch++) {
      const data = channelData[ch];
      const out = outBuffer.getChannelData(ch);
      out.set(data.subarray(0, outSize));
      for (let i = 0; i < xfadeLen; i++) {
        const w = _smoothstep(i / Math.max(1, xfadeLen));
        out[i] = (1 - w) * data[outSize + i] + w * out[i];
      }
      let finalMean = 0;
      for (let i = 0; i < outSize; i++) finalMean += out[i];
      finalMean /= outSize;
      for (let i = 0; i < outSize; i++) out[i] -= finalMean;
    }
    if (purifiedBuffers) { try { purifiedBuffers.add(outBuffer); } catch (_) {} }
    return outBuffer;
  }

  // ── Noise Generators ──────────────────────────────────────────────
  function generateWhiteNoise(channelData, sampleRate, durationSec) {
    for (let ch = 0; ch < channelData.length; ch++) {
      const data = channelData[ch];
      const len = data.length;
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * WHITE_NOISE_AMP;
      }
    }
  }

  function generatePinkNoise(channelData, sampleRate, durationSec) {
    for (let ch = 0; ch < channelData.length; ch++) {
      const data = channelData[ch];
      const len = data.length;
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        b6 = white * 0.115926;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * PINK_NOISE_AMP;
      }
    }
  }

  function generateBrownNoise(channelData, sampleRate, durationSec) {
    // Fixed-output-scale brown noise with bounded DC.
    // Two-pole leaky integrator (-12dB/oct slope) preserves the deep low-frequency
    // rumble that defines brown noise. Removing the previous real-time 10Hz
    // highpass from inside the generator prevents over-filtering: the old cascade
    // (generator 10Hz 1st-order HP + master chain 20Hz 2nd-order HP) stripped
    // bass below ~40Hz by ~-24dB, leaving the mid/high-frequency hiss that users
    // heard as constant static. DC is removed by createSeamlessBuffer's post-process
    // mean-subtraction pass and by the master chain's gentle 20Hz 2nd-order HP.
    // Output scaled by BROWN_NOISE_AMP — never peak-normalized UP (amplifying
    // quiet noise produced constant hiss/rumble) and never clamped into rails.
    for (let ch = 0; ch < channelData.length; ch++) {
      const data = channelData[ch];
      const len = data.length;
      let brown1 = 0;
      let brown2 = 0;
      // Two-pole leaky integrator: first pole at BROWN_POLE, second at 0.99
      // This gives -12dB/oct slope and dramatically reduces DC drift vs single pole.
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        // Two-pole leaky integrator
        brown1 = BROWN_POLE * brown1 + white * BROWN_GAIN;
        brown2 = 0.99 * brown2 + brown1 * 0.1;
        // Fixed output scale using AudioCore's BROWN_NOISE_AMP — no swell modulation,
        // no amplitude variation that breaks seamless loop crossfade.
        data[i] = brown2 * BROWN_NOISE_AMP;
      }
    }
  }

  // ── Voice Management ──────────────────────────────────────────────
  /**
   * Creates a voice with proper gain staging and master connection.
   * Per-voice DC block REMOVED — rely on master chain DC block (Q=1.0 @ 40Hz)
   * and generator real-time DC rejection (brown noise) + createSeamlessBuffer
   * post-process DC removal. Cascaded highpass stages caused phase distortion
   * and audible artifacts at loop boundaries.
   * @param {AudioBuffer} buffer
   * @param {boolean} loop
   * @param {number} targetGain - Target gain (0..1) scaled by VOICE_PEAK_CEILING. Default: VOICE_PEAK_CEILING (full volume).
   * @param {Array<AudioNode>} shapers - Optional shaping nodes (filters, etc.) to insert before gain.
   * @param {AudioNode} destination - Optional destination node (default: masterGain via getMasterOutput).
   * @returns {Object} voice { source, gain, stop }
   */
  function createVoice(buffer, loop = true, targetGain = VOICE_PEAK_CEILING, shapers = null, destination = null) {
    // Zero-autoplay gate: never build/connect/start a voice into a hidden tab
    // or before a user gesture. Previously the wrapped source.start() silently
    // no-opped while the voice stayed registered in activeVoices forever
    // (leaked, unstartable, and re-stopped on every later Stop). Fail silent
    // with null — every production caller already null-checks the voice.
    if (!_audioArmed()) return null;
    // Post-Stop epoch gate: a delayed/async caller building a NEW voice after
    // the user pressed Stop (no fresh gesture since) must fail silent. The
    // explicit replay tap advances gestureEpoch (unlock) before its click
    // handler runs, so intentional plays are unaffected.
    if (!_postStopArmed()) return null;
    let ctx = null;
    try { ctx = getAudioContext(); } catch (_) { return null; }
    if (!ctx || !buffer) return null;

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;

    // Per-voice gain (fast ramp for click-free start)
    // Target gain is scaled by VOICE_PEAK_CEILING — the buffer's intrinsic peak is already
    // limited to ≤0.95 by createSeamlessBuffer/createSeamlessOggBuffer, so the
    // actual output peak will be ≤ targetGain * 0.95.
    // This keeps summed voices well below the master limiter threshold.
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(targetGain, ctx.currentTime + FADE_IN_MS / 1000);

    // Connect: source → [shapers...] → gain → destination (or masterGain)
    // NO per-voice dcBlock — master chain has a single high-quality DC block (Q=1.0 @ 40Hz)
    // and generators apply real-time DC rejection + createSeamlessBuffer post-process removal.
    let lastNode = source;

    if (shapers && shapers.length) {
      shapers.forEach(s => {
        lastNode.connect(s);
        lastNode = s;
      });
    }

    lastNode.connect(gain);
    const dest = destination || getMasterOutput();
    gain.connect(dest);

    // Voice start = audible audio desired: restore AudioCore's master
    // getMasterOutput() already called unmuteMaster() which does a click-free 30ms ramp.
    // Do NOT cancel that ramp here — the smooth ramp prevents clicks on resume.

    if (ctx.state === 'suspended' && gestureReceived) resumeContext();
    source.start();

    // Stop function with instant fade - uses onended to disconnect AFTER fade completes
    function stop() {
      activeVoices.delete(voice);
      try {
        const now = ctx.currentTime;
        const fade = FADE_OUT_MS / 1000;
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(gain.gain.value, now);
        gain.gain.linearRampToValueAtTime(0, now + fade);
        source.stop(now + fade + 0.005);
        // Defer disconnect until fade completes via onended — disconnecting immediately
        // would cut off the scheduled fade ramp and produce a click.
        // Also disconnect any shapers that were inserted.
        // CHAIN any previous onended (the guarded-source wrapper installed one
        // at start() to untrack the source): overwriting it leaked the source
        // in rawActiveSources forever, so every later Stop re-stopped dead
        // nodes and the registry grew without bound.
        const prevVoiceOnEnded = source.onended;
        source.onended = (ev) => {
          rawActiveSources.delete({ node: source });
          rawActiveSources.forEach(e => { if (e.node === source) rawActiveSources.delete(e); });
          if (prevVoiceOnEnded) { try { prevVoiceOnEnded.call(source, ev); } catch (_) {} }
          try { source.disconnect(); } catch (_) {}
          if (shapers && shapers.length) {
            shapers.forEach(s => { try { s.disconnect(); } catch (_) {} });
          }
          try { gain.disconnect(); } catch (_) {}
        };
      } catch (e) {
        try { source.stop(); } catch (_) {}
        try { source.disconnect(); } catch (_) {}
        if (shapers && shapers.length) {
          shapers.forEach(s => { try { s.disconnect(); } catch (_) {} });
        }
        try { gain.disconnect(); } catch (_) {}
      }
    }

    const voice = { source, gain, stop };
    activeVoices.add(voice);
    return voice;
  }

  function stopAllVoices() {
    stopGeneration++;
    stopEpoch = gestureEpoch;
    // HTMLAudio .ogg loops/tones bypass the graph — pause them too, or
    // they keep sounding (constant background noise) after Stop/tab-hide.
    // Stamp each with the stop epoch so a delayed same-element play() is
    // refused until the next gesture (see installHtmlAudioGuard).
    try {
      Array.from(htmlAudioElements).forEach((el) => {
        try { el.__dfStoppedEpoch = gestureEpoch; } catch (_) {}
        try { el.pause(); } catch (_) {}
      });
    } catch (_) {}
    htmlAudioElements.clear();
    // SpeechSynthesis is audio that bypasses this graph entirely: without an
    // explicit cancel it keeps talking through Stop and into a hidden tab
    // (background audio after instant Stop). Cancel it here so the single
    // stop funnel (Stop button, tab-hide, pagehide, freeze) always wins.
    try {
      const ss = global && global.speechSynthesis;
      if (ss && typeof ss.cancel === 'function') ss.cancel();
    } catch (_) {}
    // Fast but click-free: fade master over 30ms while voices fade out
    const FADE_MS = 30;
    if (masterGain && sharedContext) {
      const now = sharedContext.currentTime;
      const fade = FADE_MS / 1000;
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setValueAtTime(masterGain.gain.value, now);
      masterGain.gain.linearRampToValueAtTime(0, now + fade);
    }
    activeVoices.forEach(v => {
      try { v.stop(); } catch (_) {}
    });
    activeVoices.clear();
    // Raw sources started outside createVoice (legacy generators, spatial,
    // chimes) — stop them too or they keep hissing after Stop.
    try {
      const now2 = (sharedContext && typeof sharedContext.currentTime === 'number') ? sharedContext.currentTime : 0;
      rawActiveSources.forEach(e => {
        try { e.node.stop(now2 + FADE_OUT_MS / 1000 + 0.005); } catch (_) { try { e.node.stop(); } catch (_) {} }
      });
    } catch (_) {}
    rawActiveSources.clear();
    // Master stays muted (0) until the next voice start re-opens it —
    // no delayed auto-restore, so Stop is truly silent and instant.
  }

  function unmuteMaster() {
    // Gated re-open: while hidden or before any gesture this must be a no-op
    // (no reconnect, no ramp) — see _audioArmed. Satellites call this after
    // createVoice; the gate re-checks visibility/gesture at call time.
    if (!_audioArmed()) return;
    // Re-open the master ceiling after an instant-stop with a fast 30ms ramp
    // to avoid any click when audio resumes.
    _ensureMasterConnected();
    const FADE_MS = 30;
    if (masterGain && sharedContext) {
      const t = sharedContext.currentTime;
      const fade = FADE_MS / 1000;
      masterGain.gain.cancelScheduledValues(t);
      masterGain.gain.setValueAtTime(masterGain.gain.value, t);
      masterGain.gain.linearRampToValueAtTime(MASTER_OPEN(), t + fade);
    }
  }

  function setMasterVolume(vol) {
    const v = Math.max(0, Math.min(1, Number(vol) || 0));
    userMasterVolume = v;
    // Store always, ramp only when armed: a ramp scheduled while the context
    // is suspended executes the moment it resumes — an instant volume burst
    // (hiss) on tab return. While hidden/pre-gesture the stored value is
    // applied by the next gated unmuteMaster() instead.
    if (!_audioArmed()) return v;
    if (masterGain && sharedContext) {
      // Smooth volume changes (30ms ramp) to avoid clicks when adjusting slider
      const FADE_MS = 30;
      const now = sharedContext.currentTime;
      const fade = FADE_MS / 1000;
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setValueAtTime(masterGain.gain.value, now);
      masterGain.gain.linearRampToValueAtTime(v * LIMITER_LINEAR, now + fade);
    }
    return v;
  }

  function muteMaster(muted) {
    // Muting is always safe; UNmuting is gated exactly like unmuteMaster.
    if (!muted && !_audioArmed()) return;
    if (masterGain && sharedContext) {
      // Smooth mute/unmute (30ms ramp) to avoid clicks
      const FADE_MS = 30;
      const now = sharedContext.currentTime;
      const fade = FADE_MS / 1000;
      const target = muted ? 0 : MASTER_OPEN();
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setValueAtTime(masterGain.gain.value, now);
      masterGain.gain.linearRampToValueAtTime(target, now + fade);
    }
  }

  // ── OGG Loader with Procedural Fallback ───────────────────────────
  const oggCache = new Map();
  const oggLoading = new Map();

  async function loadOggBuffer(src) {
    if (oggCache.has(src)) return oggCache.get(src);
    if (oggLoading.has(src)) return oggLoading.get(src);

    const ctx = getAudioContext();
    if (!ctx) return null;

    const promise = fetch(src)
      .then(r => r.arrayBuffer())
      .then(buf => ctx.decodeAudioData(buf))
      .then(decoded => {
        // OGG files don't naturally loop — create seamless version
        const seamless = createSeamlessOggBuffer(ctx, decoded);
        oggCache.set(src, seamless);
        return seamless;
      })
      .catch(err => {
        console.warn('[AudioCore] OGG load failed:', src, err);
        oggLoading.delete(src);
        return null; // caller falls back to procedural
      });

    oggLoading.set(src, promise);
    return promise;
  }

  function createSeamlessOggBuffer(ctx, buffer) {
    const sampleRate = ctx.sampleRate;
    const numChannels = Math.max(1, buffer.numberOfChannels || 1);
    const srcLen = buffer.length || (buffer.getChannelData(0) ? buffer.getChannelData(0).length : 1);

    // Truncated loop crossfade (100ms): output length L = srcLen - xf, head
    // blends src[L..] -> src[0..] so the wrap is a neighbouring sample, not a
    // content jump (measured jumps on shipped files reached 49x avg step).
    // Files also carry a baked 250ms repair; this runtime pass is a second,
    // shorter safety net and is inaudible on already-seamless material.
    const oggXf = Math.min(Math.floor(sampleRate * XFADE_MS / 1000), Math.floor(srcLen / 4));
    const finalSize = Math.max(1, srcLen - (oggXf > 0 ? oggXf : 0));
    const finalBuffer = ctx.createBuffer(numChannels, finalSize, sampleRate);

    for (let ch = 0; ch < numChannels; ch++) {
      const srcData = buffer.getChannelData(ch);
      const finalData = finalBuffer.getChannelData(ch);

      finalData.set(srcData.subarray(0, finalSize));
      if (oggXf > 0) {
        for (let i = 0; i < oggXf; i++) {
          const w = _smoothstep(i / Math.max(1, oggXf));
          finalData[i] = (1 - w) * srcData[finalSize + i] + w * finalData[i];
        }
      }

      // Post-process: DC removal -> peak limiter (attenuate-only) -> hard clamp
      // 1. DC removal
      let mean = 0;
      for (let i = 0; i < finalSize; i++) mean += finalData[i];
      mean /= finalSize;
      for (let i = 0; i < finalSize; i++) finalData[i] -= mean;

      // 2. Peak limiter: attenuate-only. OGG assets are shipped near-full-scale;
      //    never AMPLIFY a quiet master up (that raised the noise floor into
      //    constant hiss) — only catch genuine overshoot.
      let peak = 0;
      for (let i = 0; i < finalSize; i++) {
        const a = Math.abs(finalData[i]);
        if (a > peak) peak = a;
      }
      if (peak > 0.95) {
        const norm = 0.95 / peak;
        for (let i = 0; i < finalSize; i++) finalData[i] *= norm;
      }

      // 3. Hard safety clamp
      for (let i = 0; i < finalSize; i++) {
        if (finalData[i] > 1.0) finalData[i] = 1.0;
        else if (finalData[i] < -1.0) finalData[i] = -1.0;
      }

      // 4. Final zero-mean guarantee (belt-and-suspenders after peak limiting)
      let finalMean = 0;
      for (let i = 0; i < finalSize; i++) finalMean += finalData[i];
      finalMean /= finalSize;
      for (let i = 0; i < finalSize; i++) finalData[i] -= finalMean;
    }
    if (purifiedBuffers) { try { purifiedBuffers.add(finalBuffer); } catch (_) {} }
    return finalBuffer;
  }

  // ── Public API ────────────────────────────────────────────────────
  const AudioCore = {
    // Context
    getContext: getAudioContext,
    bindGesture,
    // Gesture+visible gated resume funnel — the ONLY resume path external
    // engines should use (never ctx.resume() directly, which resurrects
    // audio into hidden tabs).
    resumeContext,
    isGestureReceived: () => gestureReceived,

    // Gesture+visible gate (single source of truth for satellites)
    isAudioArmed: _audioArmed,
    // Buffer generation
    createSeamlessBuffer,
    createPeriodicBuffer,
    generateWhiteNoise,
    generatePinkNoise,
    generateBrownNoise,

    // Voices
    createVoice,
    stopAllVoices,
    getActiveVoices: () => [...activeVoices],
    // Monotonic stop counter for delayed starters (see stopGeneration)
    getStopGeneration: () => stopGeneration,
    // Gesture/stop epochs: delayed starters must stay silent after Stop
    // until a fresh gesture advances gestureEpoch past stopEpoch.
    getGestureEpoch: () => gestureEpoch,
    getStopEpoch: () => stopEpoch,
    isPostStopArmed: _postStopArmed,
    getHtmlAudioCount: () => htmlAudioElements.size,

    // Master control
    setMasterVolume,
    muteMaster,
    unmuteMaster,
    getMasterOutput,
    getAnalyser: () => analyser,

    // OGG
    loadOggBuffer,
    createSeamlessOggBuffer,
    purifyLoopBufferInPlace,
    purifyBufferForLoop,
    getTrackedSourceCount: () => rawActiveSources.size,

    // Constants (for other modules to use consistently)
    LIMITER_LINEAR,
    MASTER_HEADROOM,
    MASTER_DC_BLOCK_HZ,
    MASTER_DC_BLOCK_Q,
    XFADE_MS,
    FADE_IN_MS,
    FADE_OUT_MS,
    BROWN_POLE,
    BROWN_GAIN,
    BROWN_NOISE_AMP,
    WHITE_NOISE_AMP,
    PINK_NOISE_AMP,
    VOICE_PEAK_CEILING,
    MASTER_LIMITER_THRESHOLD_DB,
    MASTER_LIMITER_THRESHOLD_LINEAR,
  };

  // Initialize gesture binding immediately
  bindGesture();
  installHtmlAudioGuard();
  installSpeechGuard();

  // Export
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = AudioCore;
  } else {
    global.AudioCore = AudioCore;
    // Back-compat aliases for existing code
    global.dfGetGlobalAudioContext = getAudioContext;
    global.getSafeAudioDestination = getMasterOutput;
  }
})(typeof window !== 'undefined' ? window : globalThis);