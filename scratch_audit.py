#!/usr/bin/env python3
"""Deep audit of all 100 locale packs against source_en.json."""
import json, re, sys, unicodedata
from pathlib import Path

root = Path('/home/runner/work/zen-study-focus/zen-study-focus')
langs = json.loads((root / 'i18n/languages.json').read_text())['languages']
source = json.loads((root / 'i18n/source_en.json').read_text())
source_keys = set(source.keys())

# placeholder pattern {0},{1}...
PH = re.compile(r'\{\d+\}')

issues = {}
for lang in langs:
    code = lang['code']
    issues[code] = []
    pack_path = root / 'i18n' / 'packs' / f'{code}.json'
    if not pack_path.exists():
        issues[code].append('MISSING PACK')
        continue
    pack = json.loads(pack_path.read_text())
    t = pack.get('t', {})
    tkeys = set(t.keys())

    # 1. missing keys
    missing = source_keys - tkeys
    if missing:
        issues[code].append(f'MISSING KEYS ({len(missing)}): {sorted(missing)[:5]}')
    # 2. extra keys
    extra = tkeys - source_keys
    if extra:
        issues[code].append(f'EXTRA KEYS ({len(extra)}): {sorted(extra)[:5]}')
    # 3. untranslated fallbacks (value == key) for non-en
    if code != 'en':
        fb = sorted(k for k, v in t.items() if isinstance(v, str) and v.strip() == k.strip())
        if fb:
            issues[code].append(f'ENGLISH FALLBACKS ({len(fb)}): {fb[:8]}')
    # 4. empty values
    empty = sorted(k for k, v in t.items() if isinstance(v, str) and not v.strip())
    if empty:
        issues[code].append(f'EMPTY VALUES ({len(empty)}): {empty[:8]}')
    # 5. placeholder mismatch
    ph_issues = []
    for k, v in t.items():
        if isinstance(v, str):
            sp = sorted(PH.findall(k)); vp = sorted(PH.findall(v))
            if sp != vp and PH.search(k):
                ph_issues.append((k, v))
    if ph_issues:
        issues[code].append(f'PLACEHOLDER MISMATCH ({len(ph_issues)}): {ph_issues[:4]}')
    # 6. duplicate labels "X • X"
    dup = []
    for k, v in t.items():
        if isinstance(v, str) and re.search(r'[•·]', v):
            parts = [p.strip() for p in re.split(r'\s*[•·]\s*', v) if p.strip()]
            if len(parts) > 1 and all(p.lower() == parts[0].lower() for p in parts):
                dup.append((k, v))
    if dup:
        issues[code].append(f'DUPLICATE LABELS ({len(dup)}): {dup[:4]}')
    # 7. RTL packs: check content contains Arabic-script chars for RTL langs
    if lang.get('dir') == 'rtl':
        arabic_re = re.compile(r'[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]')
        non_rtl_vals = []
        for k, v in t.items():
            if isinstance(v, str) and re.search(r'[A-Za-z]{4,}', v) and not arabic_re.search(v):
                non_rtl_vals.append((k, v))
        if non_rtl_vals:
            issues[code].append(f'LATIN-DOMINANT VALUES ({len(non_rtl_vals)}): {non_rtl_vals[:6]}')

    # 8. Hebrew leak
    he = re.compile(r'[\u0590-\u05FF]')
    heb = [(k, v) for k, v in t.items() if isinstance(v, str) and he.search(v)]
    if heb:
        issues[code].append(f'HEBREW CONTENT ({len(heb)}): {heb[:4]}')

total = sum(len(v) for v in issues.values())
print(f'Languages: {len(langs)}, total issue lines: {total}')
for code, ii in issues.items():
    for i in ii:
        print(f'{code}: {i}')
