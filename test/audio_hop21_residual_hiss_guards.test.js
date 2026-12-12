'use strict';
/*
 * Permanent regression guard (Lead Audio Engineer, hop 21) for the residual
 * static/hiss vectors eliminated in this pass:
 *  1. app.js must never mint its own AudioContext (the diagnostics stress test
 *     minted a second real context outside every AudioCore gate).
 *  2. AudioCore voices must never be re-started (the 432Hz harmonic synth
 *     double-started its voice, threw InvalidStateError, and stranded an
 *     unstoppable loop — hiss after Stop).
 *  3. Binaural synth stop() must prefer the AudioCore voice stop (30ms fade +
 *     untrack) and never unguardedly disconnect voice.dcBlock.
 *  4. No fallback DC-block may use the old cascaded 40Hz highpass (it stripped
 *     bass body on top of the master's 20Hz block, leaving perceived hiss).
 *     Fallbacks must match the master spec: 20Hz, Q=0.7071.
 *  5. dfPlayNatureSound must start its loop via dfStartGuardedRawLoop
 *     (hidden/gesture refusal + purification + instant-stop registry),
 *     never a bare source.start().
 *  6. Completion alerts must refuse to sound while AudioCore reports no
 *     user gesture (zero autoplay), and playCompletionTone's gesture check
 *     must be null-safe (no unguarded window.AudioCore dereference).
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const webRoot = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'assets', 'web');
const app = fs.readFileSync(path.join(webRoot, 'app.js'), 'utf8');
const completion = fs.readFileSync(path.join(webRoot, 'completion_alert_settings.js'), 'utf8');

// 1. Exactly one AudioContext creation site in the whole web build: AudioCore.
assert.ok(!/new AudioCtx\(/.test(app),
  'app.js must never mint a second AudioContext (stress test must stay on the silent mock)');
assert.ok(!/new AudioContext\(/.test(app),
  'app.js must never mint its own AudioContext (AudioCore singleton only)');

// 2. No double-start of an already-started AudioCore voice.
assert.ok(!/binauralSource\.source\.start\(/.test(app),
  'never re-start an AudioCore voice source (double-start strands an unstoppable loop)');

// 3. Binaural synth stops go through the voice stop; dcBlock teardown guarded.
assert.ok((app.match(/binauralSource\.stop\(\)/g) || []).length >= 2,
  'both binaural synthesizers (432Hz + Gamma40Hz) must stop via the AudioCore voice stop');
for (const m of app.matchAll(/binauralSource\.dcBlock\.disconnect\(\)/g)) {
  const before = app.slice(Math.max(0, m.index - 60), m.index);
  assert.ok(/if \(binauralSource\.dcBlock\)\s*$/.test(before),
    'voice.dcBlock disconnect must be guarded (AudioCore voices may not expose dcBlock)');
}

// 4. Fallback DC blocks match the master spec (20Hz / Q=0.7071), never 40Hz.
assert.ok(!/frequency\.setValueAtTime\(40,/.test(app),
  'no 40Hz cascaded DC-block may remain in app.js fallbacks (20Hz master spec only)');
assert.ok((app.match(/frequency\.setValueAtTime\(20, ctx\.currentTime\)/g) || []).length >= 3,
  'all three app.js fallback DC-blocks must use the 20Hz master spec');

// 5. dfPlayNatureSound starts only through the guarded raw-loop registry.
const natureStart = app.indexOf('window.dfPlayNatureSound = async function');
assert.ok(natureStart > 0, 'dfPlayNatureSound must exist');
const nature = app.slice(natureStart, natureStart + 8000);
assert.ok(/dfStartGuardedRawLoop\(ctx, noiseSource\)/.test(nature),
  'dfPlayNatureSound must start via dfStartGuardedRawLoop (registered, purifiable, stoppable)');
assert.ok(!/noiseSource\.start\(/.test(nature),
  'dfPlayNatureSound must never bare-start its loop source');

// 6. Completion-alert zero-autoplay gesture gate + null-safe tone check.
assert.ok(/gestureGateOk/.test(completion),
  'completion alerts must gate on AudioCore gesture when the host provides it');
assert.ok(/isGestureReceived === 'function' && window\.AudioCore\.isGestureReceived\(\)/.test(app),
  'playCompletionTone gesture check must be null-safe (no bare window.AudioCore dereference)');

console.log('PASS audio_hop21_residual_hiss_guards: single-context, no double-start, voice-stop teardown, 20Hz DC spec, guarded nature start, completion gesture gate');
