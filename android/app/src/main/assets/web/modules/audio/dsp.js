/**
 * DEEP FOCUS — Modular Audio DSP Subsystem (v2.5)
 * Uses AudioCore for all Web Audio operations.
 * Zero-static brown noise, seamless looping, gesture-gated, instant stop.
 * All voices created via AudioCore.createVoice for unified tracking.
 */
(function() {
  if (typeof window === 'undefined') return;

  const audioCore = window.AudioCore;

  const dspModule = {
    ctx: null,
    nodes: [],
    activeVoices: [],

    getCtx: function() {
      this.ctx = audioCore.getContext();
      return this.ctx;
    },

    playBrownNoise: function() {
      if (typeof document !== 'undefined' && document.hidden) return; // zero-autoplay: never start/resume into a hidden tab
      if (!audioCore.isGestureReceived()) {
        console.warn('[DSP] Brown noise blocked: user interaction required');
        return;
      }
      const ctx = this.getCtx();
      if (!ctx) return;
      this.stop();

      // Zero-autoplay: resume only via AudioCore's gesture+visible gated
      // funnel — a raw ctx.resume() here would resurrect audio into a
      // hidden tab if visibility flipped between the entry guard and here.
      if (audioCore && typeof audioCore.resumeContext === 'function') audioCore.resumeContext();
      else if (ctx.state === 'suspended' && !(typeof document !== 'undefined' && document.hidden)) ctx.resume();

      // Generate 10-second brown noise buffer via AudioCore (longer for better loop continuity)
      const buffer = audioCore.createSeamlessBuffer(ctx, 10, audioCore.generateBrownNoise, 1, { crossfade: true });

      const voice = audioCore.createVoice(buffer, true);
      if (voice) {
        // AudioCore.createVoice now ramps to VOICE_PEAK_CEILING automatically.
        // No additional gain scaling needed.
        this.activeVoices.push(voice);
      }
    },

    playPinkNoise: function() {
      if (typeof document !== 'undefined' && document.hidden) return; // zero-autoplay: never start/resume into a hidden tab
      if (!audioCore.isGestureReceived()) return;
      const ctx = this.getCtx();
      if (!ctx) return;
      this.stop();

      // Zero-autoplay: resume only via AudioCore's gesture+visible gated
      // funnel — a raw ctx.resume() here would resurrect audio into a
      // hidden tab if visibility flipped between the entry guard and here.
      if (audioCore && typeof audioCore.resumeContext === 'function') audioCore.resumeContext();
      else if (ctx.state === 'suspended' && !(typeof document !== 'undefined' && document.hidden)) ctx.resume();

      const buffer = audioCore.createSeamlessBuffer(ctx, 10, audioCore.generatePinkNoise, 1, { crossfade: true });
      const voice = audioCore.createVoice(buffer, true);
      if (voice) {
        this.activeVoices.push(voice);
      }
    },

    playWhiteNoise: function() {
      if (typeof document !== 'undefined' && document.hidden) return; // zero-autoplay: never start/resume into a hidden tab
      if (!audioCore.isGestureReceived()) return;
      const ctx = this.getCtx();
      if (!ctx) return;
      this.stop();

      // Zero-autoplay: resume only via AudioCore's gesture+visible gated
      // funnel — a raw ctx.resume() here would resurrect audio into a
      // hidden tab if visibility flipped between the entry guard and here.
      if (audioCore && typeof audioCore.resumeContext === 'function') audioCore.resumeContext();
      else if (ctx.state === 'suspended' && !(typeof document !== 'undefined' && document.hidden)) ctx.resume();

      const buffer = audioCore.createSeamlessBuffer(ctx, 10, audioCore.generateWhiteNoise, 1, { crossfade: true });
      const voice = audioCore.createVoice(buffer, true);
      if (voice) {
        this.activeVoices.push(voice);
      }
    },

    stop: function() {
      this.activeVoices.forEach(v => v.stop());
      this.activeVoices = [];
      this.nodes = [];
    }
  };

  // Register with module registry
  const reg = window.dfModuleRegistry;
  if (reg) {
    reg.register('audio', function() {
      return dspModule;
    });
  }

  // Back-compat: expose on window for legacy callers
  window.dfAudioDSP = dspModule;
})();