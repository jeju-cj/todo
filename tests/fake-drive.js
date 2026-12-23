// Drive v3에서 앱이 쓰는 부분만 흉내 낸다.
export function fakeDrive() {
  const g = { files: [], calls: [], fail: null, offline: false, hooks: [], n: 0 };
  const reply = (status, body = {}) => ({
    status,
    ok: status >= 200 && status < 300,
    json: async () => (typeof body === 'string' ? JSON.parse(body) : body),
    text: async () => (body instanceof Uint8Array ? new TextDecoder().decode(body) : String(body)),
    blob: async () => new Blob([body]),
  });
  const meta = (f) => ({ id: f.id, headRevisionId: `r${f.rev}`, createdTime: f.created });
  const bytes = (v) => (typeof v === 'string' ? new TextEncoder().encode(v) : v);
  g.add = (name, content) => {
    g.n += 1;
    const f = { id: `f${g.n}`, name, rev: g.n, created: new Date(Date.UTC(2026, 0, 1, 0, 0, g.n)).toISOString(), content: bytes(content) };
    g.files.push(f);
    return f;
  };
  g.named = (name) => g.files.filter((f) => f.name === name);
  g.read = (name) => JSON.parse(new TextDecoder().decode(g.named(name)[0].content));
  g.fetch = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    g.calls.push({ method, url, headers: init.headers });
    await g.hooks.shift()?.(method, url);
    if (g.offline) throw new TypeError('network');
    if (g.fail) return reply(g.fail.status, g.fail.body);
    const u = new URL(url);
    if (u.pathname === '/drive/v3/about') return reply(200, { user: { emailAddress: 'user@example.com' } });
    if (u.pathname === '/drive/v3/files' && method === 'GET') {
      const name = /name='((?:\\'|[^'])*)'/.exec(u.searchParams.get('q'))[1];
      return reply(200, { files: g.named(name).sort((a, b) => a.created.localeCompare(b.created)).map(meta) });
    }
    if (u.pathname === '/upload/drive/v3/files' && method === 'POST') {
      const boundary = /boundary=(\S+)/.exec(init.headers['Content-Type'])[1];
      const raw = typeof init.body === 'string' ? init.body : await init.body.text();
      const [, first, second] = raw.split(`--${boundary}`);
      const partBody = (p) => p.slice(p.indexOf('\r\n\r\n') + 4, -2);
      const { name } = JSON.parse(partBody(first));
      const content = second.includes('Content-Transfer-Encoding: base64') ? Uint8Array.from(atob(partBody(second)), (c) => c.charCodeAt(0)) : partBody(second);
      return reply(200, meta(g.add(name, content)));
    }
    const id = u.pathname.split('/').pop();
    const f = g.files.find((x) => x.id === id);
    if (!f) return reply(404);
    if (method === 'DELETE') { g.files = g.files.filter((x) => x !== f); return reply(204); }
    if (method === 'PATCH') { g.n += 1; f.rev = g.n; f.content = bytes(init.body); return reply(200, meta(f)); }
    if (u.searchParams.get('alt') === 'media') return reply(200, f.content);
    return reply(200, meta(f));
  };
  return g;
}
