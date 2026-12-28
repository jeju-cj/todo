// 아날로그 시계와 날씨(오른쪽·왼쪽 칸 패널). 날씨는 Open-Meteo(가입·키 없음)에서 직접 읽는다.
// 위치는 설정의 wxPlace {name, lat, lon}. 기기마다 마지막 날씨를 잠깐 저장해 두고 30분마다 새로 읽는다.
const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}, ...kids) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
};

/* ---------- 시계 ---------- */
export const CLOCKS = [
  ['line', '선'],
  ['dot', '점'],
  ['num', '숫자'],
  ['bare', '바늘만'],
];
export const clockStyle = (v) => (CLOCKS.some(([k]) => k === v) ? v : 'line');

function angles(now = new Date()) {
  const sec = now.getSeconds();
  const min = now.getMinutes() + sec / 60;
  return { h: ((now.getHours() % 12) + min / 60) * 30, m: min * 6, s: sec * 6 };
}
function setHands(svg, now) {
  const a = angles(now);
  for (const [cls, deg] of [['ck-h', a.h], ['ck-m', a.m], ['ck-s', a.s]]) {
    svg.querySelector(`.${cls}`)?.setAttribute('transform', `rotate(${deg} 50 50)`);
  }
}
export function clockSvg(style) {
  const kind = clockStyle(style);
  const svg = s('svg', { viewBox: '0 0 100 100', class: `ck ck-${kind}`, role: 'img', 'aria-label': '시계' });
  if (kind !== 'bare') svg.append(s('circle', { cx: 50, cy: 50, r: 47, class: 'ck-face' }));
  if (kind === 'line') for (let i = 0; i < 12; i++) svg.append(s('line', { x1: 50, y1: 7, x2: 50, y2: i % 3 ? 11 : 14, class: 'ck-tk', transform: `rotate(${i * 30} 50 50)` }));
  if (kind === 'dot') for (let i = 0; i < 12; i++) svg.append(s('circle', { cx: 50, cy: 10, r: i % 3 ? 1.3 : 2.2, class: 'ck-dt', transform: `rotate(${i * 30} 50 50)` }));
  if (kind === 'num') for (const [n, x, y] of [['12', 50, 21], ['3', 82, 54], ['6', 50, 87], ['9', 18, 54]]) svg.append(s('text', { x, y, class: 'ck-num', 'text-anchor': 'middle' }, n));
  if (kind === 'bare') for (let i = 0; i < 4; i++) svg.append(s('circle', { cx: 50, cy: 6, r: 1.6, class: 'ck-dt', transform: `rotate(${i * 90} 50 50)` }));
  svg.append(s('line', { x1: 50, y1: 54, x2: 50, y2: 28, class: 'ck-h' }));
  svg.append(s('line', { x1: 50, y1: 56, x2: 50, y2: 15, class: 'ck-m' }));
  if (kind !== 'dot') svg.append(s('line', { x1: 50, y1: 60, x2: 50, y2: 12, class: 'ck-s' }));
  svg.append(s('circle', { cx: 50, cy: 50, r: 2.4, class: 'ck-c' }));
  setHands(svg);
  return svg;
}
// 그려진 시계 바늘만 1초마다 돌린다(다시 그리지 않는다).
let ticking = null;
export function startTicking() {
  if (ticking) return;
  ticking = setInterval(() => {
    const clocks = document.querySelectorAll('svg.ck');
    if (!clocks.length || document.hidden) return;
    const now = new Date();
    clocks.forEach((c) => setHands(c, now));
  }, 1000);
}

/* ---------- 날씨 ---------- */
export const PLACES = [
  { name: '협재', lat: 33.394, lon: 126.239 },
  { name: '제주시', lat: 33.4996, lon: 126.5312 },
  { name: '서귀포', lat: 33.2541, lon: 126.56 },
  { name: '성산', lat: 33.4588, lon: 126.9294 },
  { name: '애월', lat: 33.4631, lon: 126.3317 },
];
export const placeOf = (v) => (v && Number.isFinite(v.lat) && Number.isFinite(v.lon) && v.name ? v : PLACES[0]);

// WMO 날씨 코드 → 아이콘 종류와 짧은 말
export function kindOf(code) {
  if (code === 0) return ['sun', '맑음'];
  if (code === 1 || code === 2) return ['part', '구름 조금'];
  if (code === 3) return ['cloud', '흐림'];
  if (code === 45 || code === 48) return ['fog', '안개'];
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return ['snow', '눈'];
  if (code >= 95) return ['storm', '뇌우'];
  if (code >= 51) return ['rain', '비'];
  return ['cloud', '흐림'];
}
export function wxIcon(kind) {
  const svg = s('svg', { viewBox: '0 0 24 24', class: `wx-ic wx-${kind}`, 'aria-hidden': 'true' });
  const cloudAt = (y) => s('path', { class: 'wx-cl', d: `M7 ${y}h10a3.6 3.6 0 0 0 .4-7.2 5 5 0 0 0-9.7 1.4A2.9 2.9 0 0 0 7 ${y}z` });
  if (kind === 'sun') {
    svg.append(s('circle', { cx: 12, cy: 12, r: 4.2 }));
    for (let i = 0; i < 8; i++) svg.append(s('line', { x1: 12, y1: 2.6, x2: 12, y2: 4.8, transform: `rotate(${i * 45} 12 12)` }));
  } else if (kind === 'part') {
    svg.append(s('circle', { cx: 8.5, cy: 8.5, r: 3.2 }));
    for (let i = 0; i < 5; i++) svg.append(s('line', { x1: 8.5, y1: 2.2, x2: 8.5, y2: 3.7, transform: `rotate(${i * 45 - 90} 8.5 8.5)` }));
    svg.append(s('path', { class: 'wx-cl wx-fill', d: 'M9.5 19h8a3.3 3.3 0 0 0 .3-6.6 4.5 4.5 0 0 0-8.6 1.3A2.7 2.7 0 0 0 9.5 19z' }));
  } else if (kind === 'fog') {
    svg.append(cloudAt(14));
    for (const y of [17.5, 20.5]) svg.append(s('line', { x1: 5, y1: y, x2: 19, y2: y }));
  } else if (kind === 'rain' || kind === 'storm' || kind === 'snow') {
    svg.append(cloudAt(15));
    if (kind === 'snow') for (const x of [8.5, 12, 15.5]) svg.append(s('circle', { cx: x, cy: 19, r: 0.9, class: 'wx-dot' }));
    else if (kind === 'storm') svg.append(s('path', { class: 'wx-bolt', d: 'M12.5 16l-2 3h3l-2 3.2' }));
    else for (const x of [9, 13, 17]) svg.append(s('line', { x1: x, y1: 17.5, x2: x - 1.2, y2: 21, class: 'wx-rain' }));
  } else {
    svg.append(cloudAt(18));
  }
  return svg;
}
// 작은 표시 아이콘: 우산(강수), 바람
export function miniIcon(kind) {
  const svg = s('svg', { viewBox: '0 0 24 24', class: 'wx-mi', 'aria-hidden': 'true' });
  if (kind === 'umbrella') svg.append(s('path', { d: 'M3 12a9 9 0 0 1 18 0zM12 12v6.5a2 2 0 0 1-4 0' }));
  else svg.append(s('path', { d: 'M3 9h11a3 3 0 1 0-3-3M3 15h15a3 3 0 1 1-3 3M3 12h7' }));
  return svg;
}
const DIRS = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];
export const windDir = (deg) => DIRS[Math.round(((Number(deg) % 360) + 360) % 360 / 45) % 8];

const CACHE = 'jejucj.todo.wx2'; // 주간 예보가 들어가며 바뀜
const FRESH_MS = 30 * 60 * 1000;
export function weatherUrl(place) {
  const q = new URLSearchParams({
    latitude: String(place.lat), longitude: String(place.lon), timezone: 'Asia/Seoul', wind_speed_unit: 'ms', forecast_days: '7',
    current: 'temperature_2m,weather_code,wind_speed_10m,wind_direction_10m',
    hourly: 'temperature_2m,precipitation_probability,weather_code',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
  });
  return `https://api.open-meteo.com/v1/forecast?${q}`;
}
// 받은 값을 패널에 쓰는 모양으로 줄인다.
export function digest(raw, now = new Date()) {
  const c = raw?.current;
  if (!c || !raw.hourly?.time) return null;
  const pad = (n) => String(n).padStart(2, '0');
  const hourKey = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:00`;
  let i = raw.hourly.time.indexOf(hourKey);
  if (i < 0) i = 0;
  const hours = [];
  for (let k = i + 1; k < raw.hourly.time.length && hours.length < 6; k++) {
    hours.push({ h: Number(raw.hourly.time[k].slice(11, 13)), t: Math.round(raw.hourly.temperature_2m[k]), p: raw.hourly.precipitation_probability?.[k] ?? null, code: raw.hourly.weather_code[k] });
  }
  return {
    t: Math.round(c.temperature_2m), code: c.weather_code,
    wind: Math.round(c.wind_speed_10m), dir: windDir(c.wind_direction_10m),
    hi: Math.round(raw.daily?.temperature_2m_max?.[0]), lo: Math.round(raw.daily?.temperature_2m_min?.[0]),
    rain: raw.daily?.precipitation_probability_max?.[0] ?? (raw.hourly.precipitation_probability?.[i] ?? null),
    hours,
    // 내일부터 6일
    days: (raw.daily?.time ?? []).slice(1, 7).map((date, k) => ({
      date, code: raw.daily.weather_code?.[k + 1] ?? 3,
      hi: Math.round(raw.daily.temperature_2m_max?.[k + 1]), lo: Math.round(raw.daily.temperature_2m_min?.[k + 1]),
      p: raw.daily.precipitation_probability_max?.[k + 1] ?? null,
    })),
  };
}
const readCache = () => { try { return JSON.parse(localStorage.getItem(CACHE)); } catch { return null; } };
const placeKey = (p) => `${p.lat.toFixed(3)},${p.lon.toFixed(3)}`;

// 패널이 그릴 때 부른다. 저장된 값을 바로 돌려주고, 오래됐으면 새로 읽은 뒤 onFresh()로 다시 그리게 한다.
let loading = null;
export function weatherFor(place, onFresh) {
  const cache = readCache();
  const same = cache && cache.key === placeKey(place);
  const data = same ? cache : null;
  const stale = !data || Date.now() - data.at > FRESH_MS;
  if (stale && navigator.onLine !== false && loading !== placeKey(place)) {
    loading = placeKey(place);
    fetch(weatherUrl(place), { referrerPolicy: 'no-referrer', credentials: 'omit' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`날씨 ${r.status}`))))
      .then((raw) => {
        const wx = digest(raw);
        if (!wx) throw new Error('날씨 형식');
        localStorage.setItem(CACHE, JSON.stringify({ key: placeKey(place), at: Date.now(), wx }));
        onFresh?.();
      })
      .catch(() => { if (!same) localStorage.setItem(CACHE, JSON.stringify({ key: placeKey(place), at: Date.now() - FRESH_MS + 5 * 60 * 1000, wx: null })); onFresh?.(); })
      .finally(() => { loading = null; });
  }
  return { wx: data?.wx ?? null, at: data?.at ?? 0, loading: !!loading };
}

// 설정의 지역 찾기(Open-Meteo 지명 검색)
export async function searchPlaces(text) {
  const q = new URLSearchParams({ name: text.trim(), count: '6', language: 'ko', format: 'json' });
  const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${q}`, { referrerPolicy: 'no-referrer', credentials: 'omit' });
  if (!r.ok) throw new Error(`지역 검색 ${r.status}`);
  const j = await r.json();
  return (j.results ?? []).map((x) => ({
    name: String(x.name ?? ''), lat: Number(x.latitude), lon: Number(x.longitude),
    sub: [x.admin2, x.admin1, x.country].filter(Boolean).join(' · '),
  })).filter((x) => x.name && Number.isFinite(x.lat) && Number.isFinite(x.lon));
}
