'use strict';
/*
 * Permanent regression guard (Lead Audio Engineer, hop 22) for the residual
 * click/static vectors eliminated in this pass:
 *  1. sovereign_ambient_dsp setVolume/toggleMute stepped voice gains with a
 *     bare setValueAtTime — an instant jump on a sounding loop pops as a
 *     static burst on every slider move / mute toggle. Must anchor + ramp.
 *  2. web_audio_singleton_engine cue players called AudioCore.getContext()
 *     bare: it THROWS while gesture-disarmed (startup/hidden), so a cue
 *     fired from a timer threw into its caller (and risked unsolicited
 *     sound). Must go through the gesture+visible+throw-safe acquireCtx().
 *  3. Spatial studio EQ band moves stepped instantly (tick per slider
 *     move) and its HRTF panner was left at the origin — exactly on the
 *     listener, where the exponential distance model is degenerate and
 *     noise renders comb-colored/harsh. Must ramp + sit 1m in front.
 *  4. app.js spatial master re-open, per-channel mute button, and the
 *     soundscape volume/duck fallbacks all stepped gains instantly.
 *     Must anchor + 30ms ramp like every AudioCore path.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const webRoot = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'assets', 'web');
const app = fs.readFileSync(path.join(webRoot, 'app.js'), 'utf8');
const ambient = fs.readFileSync(path.join(webRoot, 'modules', 'sovereign_ambient_dsp.js'), 'utf8');
const studio = fs.readFileSync(path.join(webRoot, 'modules', 'audio', 'spatial_acoustic_studio.js'), 'utf8');
const singleton = fs.readFileSync(path.join(webRoot, 'modules', 'core', 'web_audio_singleton_engine.js'), 'utf8');

// 1. Ambient DSP volume/mute ramps (no bare scaledVol step remains).
assert.ok(!/\.gain\.setValueAtTime\(scaledVol/.test(ambient),
  'ambient DSP must never step a sounding voice gain instantly (click/static)');
assert.ok((ambient.match(/linearRampToValueAtTime\(scaledVol, t0 \+ FADE_OUT_SEC\)/g) || []).length >= 2,
  'ambient setVolume AND toggleMute must ramp voice gains click-free');

// 2. Singleton-engine cues are gesture/visible gated and throw-safe.
assert.ok(/function acquireCtx\(\)/.test(singleton), 'singleton engine must have acquireCtx()');
assert.ok(/document\.hidden/.test(singleton) && /isGestureReceived/.test(singleton),
  'acquireCtx must refuse while hidden or gesture-disarmed (zero autoplay)');
assert.ok((singleton.match(/const ctx = acquireCtx\(\);/g) || []).length >= 3,
  'all three cue players (click, start bell, completion chime) must use acquireCtx()');
assert.ok(!/const ctx = audioCore\.getContext\(\);/.test(singleton),
  'no bare audioCore.getContext() may remain in singleton cue players (it throws while disarmed)');

// 3. Spatial studio: ramped EQ moves + deterministic front panner position.
assert.ok(/gp\.linearRampToValueAtTime\(gain, t0 \+ 0\.03\)/.test(studio),
  'spatial EQ band moves must ramp click-free');
assert.ok(!/eqFilters\[idx\]\.gain\.setValueAtTime\(gain/.test(studio),
  'spatial EQ must never step band gain instantly');
assert.ok(/positionZ\.setValueAtTime\(-1, t0\)/.test(studio),
  'spatial panner must default to 1m in front of the listener, not on top of it (degenerate HRTF)');

// 4. app.js spatial + soundscape gain moves ramp.
assert.ok(/masterSpatialGain\.gain\.linearRampToValueAtTime\(1\.0, now \+ 0\.03\)/.test(app),
  'spatial master re-open must ramp, not step 0->1');
assert.ok(!/masterSpatialGain\.gain\.setValueAtTime\(1\.0, now\)/.test(app),
  'spatial master must never step instantly');
assert.ok(/gp\.linearRampToValueAtTime\(isMuted \? 0\.0001 : 0\.75, gt \+ 0\.03\)/.test(app),
  'spatial per-channel mute must ramp click-free');
for (const target of ['v * 0.25', 'duckedVol * 0.25', '_preDuckedVolume * 0.25']) {
  assert.ok(new RegExp('gp\\.linearRampToValueAtTime\\(' + target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ', gt \\+ 0\\.03\\)').test(app),
    `soundscape fallback volume path must ramp (${target})`);
  assert.ok(!new RegExp('_soundscapeGain\\.gain\\.setValueAtTime\\(' + target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ',').test(app),
    `soundscape fallback must never step instantly (${target})`);
}

// 5. Behavioral: singleton cues fail silent (no throw, no voice) while
//    AudioCore is gesture-disarmed, and sound only once armed.
function makeParam() {
  return { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {} };
}
let gesture = false;
let voicesCreated = 0;
const fakeCtx = { currentTime: 0, sampleRate: 44100 };
const fakeAudioCore = {
  bindGesture() {},
  isGestureReceived: () => gesture,
  getContext() { throw new Error('AudioContext creation requires user gesture'); },
  createSeamlessBuffer: () => ({ length: 44100 }),
  createVoice: () => { voicesCreated++; return { gain: { gain: makeParam() }, source: { stop() {} } }; },
};
global.window = { AudioCore: fakeAudioCore };
global.document = { hidden: false };
const enginePath = path.join(webRoot, 'modules', 'core', 'web_audio_singleton_engine.js');
delete require.cache[enginePath];
const engine = require(enginePath);
assert.doesNotThrow(() => engine.playTactileClick(), 'disarmed tactile click must fail silent, never throw');
assert.doesNotThrow(() => engine.playSessionStartBell(), 'disarmed start bell must fail silent, never throw');
assert.doesNotThrow(() => engine.playSessionCompleteChime(), 'disarmed completion chime must fail silent, never throw');
assert.strictEqual(voicesCreated, 0, 'no cue voice may be created while gesture-disarmed (zero autoplay)');

gesture = true;
fakeAudioCore.getContext = () => fakeCtx;
engine.playTactileClick();
assert.strictEqual(voicesCreated, 1, 'armed tactile click must create exactly one voice');
global.document.hidden = true;
engine.playSessionStartBell();
assert.strictEqual(voicesCreated, 1, 'hidden-tab cue must stay silent even when gesture flag is set');
delete global.window;
delete global.document;

console.log('PASS audio_hop22_click_free_gains: ramped ambient/spatial/soundscape gains, throw-safe gated singleton cues, front-default HRTF panner');
