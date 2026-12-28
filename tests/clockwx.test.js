import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clockStyle, digest, kindOf, placeOf, windDir } from '../src/ui/clockwx.js';

test('날씨 코드 → 아이콘', () => {
  assert.equal(kindOf(0)[0], 'sun');
  assert.equal(kindOf(2)[0], 'part');
  assert.equal(kindOf(3)[0], 'cloud');
  assert.equal(kindOf(61)[0], 'rain');
  assert.equal(kindOf(73)[0], 'snow');
  assert.equal(kindOf(95)[0], 'storm');
});

test('바람 방향·기본 지역·시계 모양', () => {
  assert.equal(windDir(0), '북');
  assert.equal(windDir(315), '북서');
  assert.equal(windDir(350), '북');
  assert.equal(placeOf(null).name, '협재');
  assert.equal(placeOf({ name: '부산', lat: 35.1, lon: 129 }).name, '부산');
  assert.equal(clockStyle('dot'), 'dot');
  assert.equal(clockStyle('weird'), 'line');
});

test('받은 날씨를 줄인다: 지금 다음 시각부터 6시간', () => {
  const time = Array.from({ length: 24 }, (_, i) => `2026-12-28T${String(i).padStart(2, '0')}:00`);
  const raw = {
    current: { temperature_2m: 7.4, weather_code: 2, wind_speed_10m: 6.6, wind_direction_10m: 310 },
    hourly: { time, temperature_2m: time.map((_, i) => i), precipitation_probability: time.map((_, i) => i * 3), weather_code: time.map(() => 3) },
    daily: { time: ['2026-12-28', '2026-12-29', '2026-12-30'], weather_code: [2, 61, 0], temperature_2m_max: [9.2, 8.4, 10], temperature_2m_min: [3.6, 2, 1.4], precipitation_probability_max: [40, 80, 0] },
  };
  const wx = digest(raw, new Date(2026, 11, 28, 10, 20));
  assert.equal(wx.t, 7);
  assert.equal(wx.wind, 7);
  assert.equal(wx.dir, '북서');
  assert.equal(wx.hi, 9);
  assert.equal(wx.lo, 4);
  assert.equal(wx.rain, 40);
  assert.deepEqual(wx.hours.map((x) => x.h), [11, 12, 13, 14, 15, 16]);
  assert.deepEqual(wx.days, [{ date: '2026-12-29', code: 61, hi: 8, lo: 2, p: 80 }, { date: '2026-12-30', code: 0, hi: 10, lo: 1, p: 0 }]);
  assert.equal(digest({}), null);
});
