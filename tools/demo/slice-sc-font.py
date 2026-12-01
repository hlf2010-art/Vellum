#!/usr/bin/env python3
"""Cuts the app's embedded Chinese font ("Vellum Sans SC") into two files for the demo build.

    pip install fonttools brotli
    python3 tools/demo/slice-sc-font.py

The app embeds about 3,900 Chinese characters (GB 2312 level 1 plus every character in the file) so that
anything a person types looks right. A visitor reading the demo in Chinese only needs the ~900 the interface
and the demo board use. So:

    demo/fonts/sc-ui.woff2     the characters in Vellum-Lumen.html and the demo's recording/config (what is on screen)
    demo/fonts/sc-rest.woff2   every other character in the font (what a visitor might type)
    demo/fonts/sc-slices.json  which characters went where, and which embedded font they came from

tools/demo/build.mjs serves them as two @font-face rules of the same family with disjoint unicode-ranges, so the
browser downloads the second file only when a character outside the first one is on screen. Same glyphs, same
rendering, about a quarter of the bytes.

Re-run this after Chinese UI copy changes or the embedded font is re-subset. The build checks both: a stale
font falls back to the single full file, a missing character still renders (from sc-rest) and the build says so.
"""
import base64, hashlib, io, json, os, re, sys
from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC = os.path.join(ROOT, 'Vellum-Lumen.html')
OUT = os.path.join(ROOT, 'demo', 'fonts')

# The range the app's @font-face declares; the slices split exactly this range, nothing outside it.
RANGE = [(0x3000, 0x303F), (0x3400, 0x9FFF), (0xFF00, 0xFFEF)]
in_range = lambda cp: any(a <= cp <= b for a, b in RANGE)

html = open(SRC, encoding='utf-8').read()
m = re.search(r'@font-face\{font-family:"Vellum Sans SC";[^}]*?src:url\(data:font/woff2;base64,([A-Za-z0-9+/=]+)\)', html)
if not m:
    sys.exit('Vellum Sans SC @font-face with an embedded woff2 not found in Vellum-Lumen.html')
font_bytes = base64.b64decode(m.group(1))
source = hashlib.sha256(font_bytes).hexdigest()[:12]   # same short hash build.mjs uses for asset names

# What the demo page shows: the app itself plus the recorded crew run and the demo config build.mjs inlines.
text = re.sub(r'base64,[A-Za-z0-9+/=]+', '', html)
for extra in ('recording.json', 'config.json'):
    p = os.path.join(ROOT, 'demo', extra)
    if os.path.exists(p):
        text += json.dumps(json.load(open(p, encoding='utf-8')), ensure_ascii=False)
cmap = TTFont(io.BytesIO(font_bytes)).getBestCmap()
in_font = {cp for cp in cmap if in_range(cp)}
# Every character the page shows goes in the first slice's range, even the few the font lacks: the browser then
# falls back to the system font for those without fetching the second slice to look for them.
ui = sorted({ord(c) for c in text if in_range(ord(c))})
rest = sorted(in_font - set(ui))


def cut(cps, name):
    font = TTFont(io.BytesIO(font_bytes))
    opts = subset.Options()
    opts.flavor = 'woff2'
    opts.layout_features = ['*']
    opts.name_IDs = ['*']
    opts.notdef_outline = True
    s = subset.Subsetter(opts)
    s.populate(unicodes=cps)
    s.subset(font)
    path = os.path.join(OUT, name)
    font.flavor = 'woff2'
    font.save(path)
    return os.path.getsize(path)


os.makedirs(OUT, exist_ok=True)
a = cut(ui, 'sc-ui.woff2')
b = cut(rest, 'sc-rest.woff2')
json.dump({'source': source, 'range': [[x, y] for x, y in RANGE], 'ui': ''.join(map(chr, ui))},
          open(os.path.join(OUT, 'sc-slices.json'), 'w', encoding='utf-8'), ensure_ascii=False)
print(f'source font {source} ({len(font_bytes) // 1000} kB, {len(in_font)} characters in range)')
print(f'sc-ui.woff2   {len(set(ui) & in_font):5d} characters  {a // 1000} kB  ({len(set(ui) - in_font)} on the page are not in the font)')
print(f'sc-rest.woff2 {len(rest):5d} characters  {b // 1000} kB')
