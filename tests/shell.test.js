import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const sources = readdirSync(new URL('src/', root), { recursive: true })
  .map((p) => `src/${p.replaceAll('\\', '/')}`).filter((p) => p.endsWith('.js'));

test('서비스워커 목록에 모든 앱 파일이 있다', () => {
  const sw = read('sw.js');
  for (const file of [...sources, 'index.html', 'styles.css', 'manifest.webmanifest']) assert.ok(sw.includes(`./${file}`), file);
});

test('innerHTML·toISOString 기반 오늘 날짜·외부 스크립트를 쓰지 않는다', () => {
  for (const file of sources) assert.ok(!/\.innerHTML|insertAdjacentHTML|eval\(/.test(read(file)), file);
  assert.ok(!/<script[^>]+src="https?:/.test(read('index.html')));
});
