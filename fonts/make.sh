#!/bin/sh
# 시작 화면에 쓰는 명조(나눔명조 Bold, SIL OFL)를 문구에 쓰인 글자만 남겨 만든다. 문구를 고치면 다시 실행한다.
# 필요: node, python3, fonts-nanum
set -eu
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
python3 -m venv "$tmp/venv"
"$tmp/venv/bin/pip" install -q fonttools brotli
(cd "$here/.." && node --input-type=module -e "
import { QUOTES } from './src/core/quotes.js';
const chars = new Set(QUOTES.map((q) => q.text + q.source).join('').replaceAll('\n', ''));
for (let c = 32; c < 127; c++) chars.add(String.fromCharCode(c));
process.stdout.write([...chars].sort().join(''));
") > "$here/myeongjo.txt"
"$tmp/venv/bin/python" -I - "$here" <<'PY'
import sys
from fontTools import subset
here = sys.argv[1]
options = subset.Options(flavor='woff2', layout_features=['*'])
font = subset.load_font('/usr/share/fonts/truetype/nanum/NanumMyeongjoBold.ttf', options)
cutter = subset.Subsetter(options)
cutter.populate(text=open(f'{here}/myeongjo.txt', encoding='utf-8').read())
cutter.subset(font)
# 글자를 덜어 낸 글꼴은 원래 이름을 쓰지 않는다(OFL)
for record in font['name'].names:
    if record.nameID in (1, 3, 4, 6, 16):
        record.string = 'HanmadiMyeongjo' if record.nameID == 6 else 'Hanmadi Myeongjo'
subset.save_font(font, f'{here}/myeongjo.woff2', options)
PY
rm -rf "$tmp"
