import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { shouldSplash } from '../src/core/splash.js';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');

function boot({ stored = null, dark = false } = {}) {
  const data = new Map(stored === null ? [] : [['jejucj.todo.theme', stored]]);
  const attrs = new Map();
  const meta = {};
  const context = {
    localStorage: { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) },
    matchMedia: () => ({ matches: dark, addEventListener() {} }),
    addEventListener() {},
    getComputedStyle: () => ({ getPropertyValue: () => ' #abcdef' }),
    document: {
      documentElement: {
        setAttribute: (k, v) => attrs.set(k, v),
        toggleAttribute: (k, on) => (on ? attrs.set(k, '') : attrs.delete(k)),
      },
      querySelectorAll: () => [{ setAttribute: (k, v) => { meta[k] = v; } }],
    },
  };
  runInNewContext(read('src/theme-boot.js'), context);
  return { api: context.todoTheme, data, attrs, meta };
}
const plain = (v) => ({ ...v });

test('테마 첫 값은 기본+자동이고 시스템 어둡게를 따른다', () => {
  const light = boot();
  assert.deepEqual(plain(light.api.read()), { theme: 'base', mode: 'auto' });
  assert.equal(light.attrs.get('data-theme'), 'base');
  assert.ok(!light.attrs.has('data-dark'));
  assert.equal(light.meta.content, '#abcdef');
  assert.ok(boot({ dark: true }).attrs.has('data-dark'));
});

test('테마 저장은 기기에만 하고 바로 적용한다', () => {
  const t = boot({ dark: true });
  t.api.write({ theme: 'sea', mode: 'light' });
  assert.equal(t.data.get('jejucj.todo.theme'), '{"theme":"sea","mode":"light"}');
  assert.equal(t.attrs.get('data-theme'), 'sea');
  assert.ok(!t.attrs.has('data-dark'));
});

test('읽을 수 없거나 모르는 테마 값은 첫 값으로 본다', () => {
  assert.deepEqual(plain(boot({ stored: '{' }).api.read()), { theme: 'base', mode: 'auto' });
  assert.deepEqual(plain(boot({ stored: '{"theme":"x","mode":"dark"}' }).api.read()), { theme: 'base', mode: 'dark' });
});

test('모든 테마에 밝게·어둡게 색이 있다', () => {
  const css = read('styles.css');
  for (const [key] of boot().api.THEMES) {
    assert.ok(css.includes(`[data-theme="${key}"]`), key);
    assert.ok(css.includes(`[data-theme="${key}"][data-dark]`), key);
  }
});

test('시작 화면은 새로 켤 때만', () => {
  const base = { quoteOn: true, seen: false, hash: '', navType: 'navigate' };
  assert.equal(shouldSplash(base), true);
  for (const change of [{ quoteOn: false }, { seen: true }, { hash: '#add' }, { navType: 'reload' }, { navType: 'back_forward' }]) {
    assert.equal(shouldSplash({ ...base, ...change }), false, JSON.stringify(change));
  }
});
