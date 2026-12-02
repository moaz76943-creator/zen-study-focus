#!/usr/bin/env node
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const repo = resolve('.');
const src = JSON.parse(readFileSync(join(repo, 'i18n/source_en.json'), 'utf8'));
const srcKeys = Object.keys(src);
const reg = JSON.parse(readFileSync(join(repo, 'i18n/languages.json'), 'utf8'));

const l = reg.languages.find((x) => x.code === 'ar');
const pack = JSON.parse(readFileSync(join(repo, `i18n/packs/${l.code}.json`), 'utf8'));
const t = pack.t || {};

const checkKeys = ['All ({0})', 'Azimuth ({0}° Horizontal Pan):', '+{0} Word ⏭'];
for (const k of checkKeys) {
  console.log('KEY:', JSON.stringify(k));
  console.log('  src:', JSON.stringify(src[k]));
  console.log('  ar:', JSON.stringify(t[k]));
  const srcPh = String(src[k]).match(/\{\d+\}/g);
  const trPh = String(t[k]).match(/\{\d+\}/g);
  console.log('  srcPh:', srcPh, 'trPh:', trPh);
}
process.exit(0);
