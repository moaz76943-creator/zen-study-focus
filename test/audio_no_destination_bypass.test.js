// Permanent guard: no production audio path may connect straight to
// ctx.destination (bypasses AudioCore limiter + DC block + instant-stop),
// resume into a hidden tab, or start a raw loop with an unpurified buffer.
// The ONLY legitimate .destination connect in production is AudioCore's
// final analyser -> destination master-chain terminus.
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const WEB = path.resolve(__dirname, '../android/app/src/main/assets/web');
const read = (rel) => fs.readFileSync(path.join(WEB, rel), 'utf8');

// Strip // line comments and /* */ blocks so prose mentioning
// "ctx.destination" in comments cannot false-positive (or false-negative).
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((l) => {
      const i = l.indexOf('//');
      return i === -1 ? l : l.slice(0, i);
    })
    .join('\n');
}

const appJs = stripComments(read('app.js'));
const audioCore = stripComments(read('modules/audio/audio_core.js'));

// 1. app.js: zero executable destination references at all.
assert(!/\.destination\b/.test(appJs),
  'app.js must never reference ctx.destination in executable code (master-chain only)');

// 2. AudioCore: the single final terminus, and nothing else.
const destConnects = audioCore.match(/\.connect\([^)]*\.destination[^)]*\)/g) || [];
assert.strictEqual(destConnects.length, 1,
  `audio_core must have exactly one final destination connect, found ${destConnects.length}`);
assert(/analyser\.connect\(ctx\.destination\)/.test(audioCore),
  'the one destination connect must be the master analyser terminus');

// 3. resumeContext funnel is hidden+gesture gated.
const resumeIdx = audioCore.indexOf('function resumeContext()');
const resumeBody = audioCore.slice(resumeIdx, resumeIdx + 600);
assert(resumeBody.includes('document.hidden'), 'AudioCore.resumeContext must refuse while hidden');
assert(resumeBody.includes('gestureReceived'), 'AudioCore.resumeContext must require a user gesture');

// 4. dfStartGuardedRawLoop actually substitutes the purified buffer.
const guardIdx = appJs.indexOf('function dfStartGuardedRawLoop');
const guardBody = appJs.slice(guardIdx, guardIdx + 900);
assert(/src\.buffer\s*=\s*purifiedBuf/.test(guardBody),
  'dfStartGuardedRawLoop must assign the purified buffer back to src.buffer');

// 5. createVoice voices must never double-start at call sites that wire
//    binaural sources manually.
for (const fn of ['dfSynthesizeHarmonic432TuningAcoustics']) {
  const i = appJs.indexOf(`window.${fn}`);
  assert(i !== -1, `${fn} not found`);
  const body = appJs.slice(i, i + 4000);
  assert(body.includes('__dfAutoStarted'), `${fn} must respect createVoice auto-start`);
}

// 6. Satellite engines refuse to start into a hidden tab.
const satellites = [
  ['modules/audio/dsp.js', 'document.hidden'],
  ['modules/audio/spatial_acoustic_studio.js', 'document.hidden'],
  ['modules/sovereign_ambient_dsp.js', 'buildLoopBuffer(ctx, srcKey).then'],
  ['js/natural_soundscape_sanctuary_engine.js', 'document.hidden'],
];
for (const [rel, needle] of satellites) {
  assert(read(rel).includes(needle), `${rel} must contain hidden-tab gate (${needle})`);
}
const ambient = read('modules/sovereign_ambient_dsp.js');
assert((ambient.match(/document\.hidden/g) || []).length >= 2,
  'sovereign_ambient_dsp must re-check hidden at buffer-ready time (play + bell)');

// 7. No parallel master chain: dfGetSafeMasterDestination fails silent.
const safeIdx = appJs.indexOf('window.dfGetSafeMasterDestination = function');
const safeBody = appJs.slice(safeIdx, safeIdx + 1500);
assert(!/createDynamicsCompressor/.test(safeBody),
  'dfGetSafeMasterDestination must not build a parallel destination chain');
assert(safeBody.includes('return ctx._masterGain || null'),
  'dfGetSafeMasterDestination must fail silent (null) without a shared master');

console.log('PASS: no ctx.destination bypass, gated resume, purified raw loops, hidden-tab gates');
