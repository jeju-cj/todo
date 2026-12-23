#!/bin/sh
# 위젯의 추가 글씨체를 받아 widget/fonts/에 만든다(저장소에는 넣지 않는다). node(npm)와 python3가 필요하다.
# 모두 SIL Open Font License. 자주 쓰는 한글 2,350자 + 문구에 있는 글자만 남기고, 없는 글자는 폰 글씨체로 나온다.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
python3 -m venv "$tmp/venv"
"$tmp/venv/bin/pip" install -q fonttools
cd "$tmp"
for f in gaegu jua do-hyeon black-han-sans gowun-batang gowun-dodum gamja-flower hi-melody; do
  npm pack -q --ignore-scripts "@fontsource/$f@5" >/dev/null
  mkdir "$f"
  tar -xzf fontsource-"$f"-5*.tgz -C "$f"
done
mkdir -p "$here/fonts"
"$tmp/venv/bin/python" -I - "$here" <<'PY'
import sys
from fontTools import subset
here = sys.argv[1]
chars = {chr(c) for c in range(32, 127)} | set('“”‘’…·「」『』、。～—–!?♪')
for hi in range(0xB0, 0xC9):            # KS X 1001 한글 2,350자
    for lo in range(0xA1, 0xFF):
        chars.add(bytes((hi, lo)).decode('euc-kr'))
chars |= set(open(f'{here}/../quotes.txt', encoding='utf-8').read())
want = {'gaegu': ('gaegu', 700), 'jua': ('jua', 400), 'dohyeon': ('do-hyeon', 400), 'blackhan': ('black-han-sans', 400),
        'batang': ('gowun-batang', 700), 'dodum': ('gowun-dodum', 400), 'gamja': ('gamja-flower', 400), 'melody': ('hi-melody', 400)}
licenses = []
for name, (pkg, weight) in want.items():
    options = subset.Options(flavor=None, layout_features=['*'])
    font = subset.load_font(f'{pkg}/package/files/{pkg}-korean-{weight}-normal.woff', options)
    cutter = subset.Subsetter(options)
    cutter.populate(unicodes=[ord(c) for c in chars])
    cutter.subset(font)
    subset.save_font(font, f'{here}/fonts/{name}.ttf', options)
    licenses.append(open(f'{pkg}/package/LICENSE', encoding='utf-8').read())
open(f'{here}/fonts/OFL-LICENSES.txt', 'w', encoding='utf-8').write('\n\n'.join(licenses))
PY
rm -rf "$tmp"
