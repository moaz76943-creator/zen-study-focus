#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const reg = JSON.parse(fs.readFileSync('i18n/languages.json', 'utf8')).languages;
const regCodes = new Set(reg.map(l => l.code));

const app = fs.readFileSync('android/app/src/main/assets/web/app.js', 'utf8');
const start = app.indexOf('const LANG_CATALOG = [');
const end = app.indexOf('const DICT = {', start);
const catalog = vm.runInNewContext(app.slice(start, end) + ';LANG_CATALOG');
const catCodes = new Set(catalog.map(c => c.code));

const guard = require('/home/runner/work/zen-study-focus/zen-study-focus/android/app/src/main/assets/web/js/localization_fallback_guard.js');
const guardCodes = new Set(guard.SUPPORTED_LOCALES);

console.log('registry count:', regCodes.size);
console.log('catalog count:', catCodes.size);
console.log('guard count:', guardCodes.size);

const inRegNotGuard = [...regCodes].filter(c => !guardCodes.has(c));
const inGuardNotReg = [...guardCodes].filter(c => !regCodes.has(c));
const inRegNotCat = [...regCodes].filter(c => !catCodes.has(c));
const inCatNotReg = [...catCodes].filter(c => !regCodes.has(c));

console.log('\nIn registry but NOT guard:', inRegNotGuard.join(',') || '(none)');
console.log('In guard but NOT registry:', inGuardNotReg.join(',') || '(none)');
console.log('In registry but NOT catalog:', inRegNotCat.join(',') || '(none)');
console.log('In catalog but NOT registry:', inCatNotReg.join(',') || '(none)');

// RTL comparison
const regRTL = new Set(reg.filter(l => l.dir === 'rtl').map(l => l.code));
const catRTL = new Set(catalog.filter(c => c.dir === 'rtl').map(c => c.code));
const guardRTL = new Set(guard.RTL_LOCALES);
console.log('\nregistry RTL:', [...regRTL].sort().join(','));
console.log('catalog RTL:', [...catRTL].sort().join(','));
console.log('guard RTL:', [...guardRTL].sort().join(','));
console.log('RTL in catalog/guard but NOT registry:', [...catRTL].filter(c => !regRTL.has(c)).join(',') || '(none)');
console.log('RTL in registry but NOT catalog:', [...regRTL].filter(c => !catRTL.has(c)).join(',') || '(none)');
