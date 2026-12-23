#!/bin/sh
# 위젯의 순수 로직 시험. JDK와 node가 필요하다.
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d)
javac -nowarn -encoding UTF-8 -d "$tmp" src/kr/jejucj/todo/quote/Pick.java src/kr/jejucj/todo/quote/Config.java test/PickTest.java test/ConfigTest.java
args=$(node --input-type=module -e "
import { QUOTES, quoteFor, pickIndex } from '../src/core/quotes.js';
const out = [QUOTES.length];
for (let i = 0; i < 800; i += 7) {
  const d = new Date(Date.UTC(2026, 0, 1) + i * 86400000);
  const s = d.toISOString().slice(0, 10);
  out.push([d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), QUOTES.indexOf(quoteFor(s)), pickIndex(Math.floor(d / 86400000), i % 13, QUOTES.length)].join(','));
}
console.log(out.join(' '));
")
java -cp "$tmp" PickTest $args
java -cp "$tmp" ConfigTest
rm -rf "$tmp"
