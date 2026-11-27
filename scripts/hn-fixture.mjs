import http from "node:http";
const host = process.env.HN_FIXTURE_HOST || "127.0.0.1";
if (!['127.0.0.1', '::1', 'localhost'].includes(host)) throw new Error('Fixture must bind to loopback');
const item = id => ({ id, type: 'story', by: 'fixture', title: `Fixture story ${id}`, score: 42, descendants: id === 1000 ? 2 : 0, time: 1710000000, kids: id === 1000 ? [101, 102] : [], url: 'https://example.test/story' });
// Extra stories: two topic-classified items (For you tests) and two article
// stand-ins for the in-app browser (one frameable, one XFO: DENY).
const webItems = {
  1988: { id: 1988, type: 'story', by: 'fixture', title: 'Frameable fixture article', score: 10, descendants: 3, time: 1709999999, kids: [], url: 'https://example.test/story' },
  1989: { id: 1989, type: 'story', by: 'fixture', title: 'Unframeable fixture article', score: 5, descendants: 1, time: 1709999998, kids: [], url: 'https://example.test/story' },
  // Round 19: a long read (Article card + native Article view). Also in Top so
  // tests can open it from Home.
  1987: { id: 1987, type: 'story', by: 'fixture', title: 'Long read fixture essay', score: 128, descendants: 4, time: 1709999997, kids: [], url: 'https://example.test/long-read' },
};
const specialItems = {
  ...webItems,
  1990: { id: 1990, type: 'story', by: 'fixture', title: 'A new CSS typography engine', score: 42, descendants: 0, time: 1710000000, kids: [], url: 'https://smashingmagazine.com/x' },
  1991: { id: 1991, type: 'story', by: 'fixture', title: 'Quantum telescope results', score: 42, descendants: 0, time: 1710000000, kids: [], url: 'https://quantamagazine.org/x' },
};
const ids = Array.from({ length: 48 }, (_, i) => 1000 - i);
const trendingIds = Array.from({ length: 24 }, (_, i) => 900 - i);
// The extra stories sit at the end of Top's first page (positions 20-24), so
// For you's page-0 pool sees them; Best/Trending and the first 19 Top stories
// are unchanged.
const topIds = [...ids.slice(0, 19), 1987, 1988, 1989, 1991, 1990, ...ids.slice(19)];
const publications = [];
const reply = { id: 202, type: 'comment', by: 'other-user', text: 'A fixture reply to your HN conversation', time: Math.floor(Date.now() / 1000), parent: 101, kids: [] };
const send = (res, data, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
const server = http.createServer(async (req, res) => {
  const remote = req.socket.remoteAddress;
  if (!remote || !(remote === '::1' || remote === '127.0.0.1' || remote === '::ffff:127.0.0.1')) { res.writeHead(403).end(); return; }
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/e2e/publish' && req.method === 'POST') {
    let body;
    try { body = JSON.parse(await new Promise((resolve, reject) => { let value = ''; req.setEncoding('utf8'); req.on('data', chunk => value += chunk); req.on('end', () => resolve(value)); req.on('error', reject); })); }
    catch { send(res, { error: 'Invalid fixture publication.' }, 400); return; }
    publications.push(body);
    send(res, { status: 'confirmed', location: 'https://news.ycombinator.com/item?id=9001' });
    return;
  }
  if (req.method !== 'GET') { res.writeHead(405).end(); return; }
  if (url.pathname === '/') { res.writeHead(200).end('offline HN fixture'); return; }
  if (url.pathname === '/e2e/notifications') {
    send(res, { candidates: [{ id: reply.id, time: reply.time }], items: [reply], through: reply.time, scanned: 1, total: 1 });
    return;
  }
  if (url.pathname === '/e2e/state') { send(res, { publications }); return; }
  if (url.pathname === '/e2e/reset') { publications.length = 0; send(res, { ok: true }); return; }
  if (url.pathname === '/e2e/cover.svg' || url.pathname === '/e2e/thumb.svg') {
    const cover = url.pathname === '/e2e/cover.svg';
    res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'max-age=3600' });
    res.end(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${cover ? '1600 900' : '400 400'}"><defs><linearGradient id="g" x2="1" y2="1"><stop offset="0" stop-color="#ef622d"/><stop offset="1" stop-color="#2b1a52"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><circle cx="${cover ? 1200 : 290}" cy="${cover ? 260 : 110}" r="${cover ? 160 : 60}" fill="#fff3"/></svg>`);
    return;
  }
  if (url.pathname === '/e2e/long-read') {
    const para = n => `<p>Paragraph ${n} of the long read fixture. Engineers who build reading tools keep rediscovering that people finish long pieces when the type is large, the measure is narrow and nothing moves while they read. This sentence exists to make the essay comfortably longer than the six hundred word threshold used to pick the large card.</p>`;
    const body = Array.from({ length: 14 }, (_, i) => (i === 5 ? '<h2>Why the measure matters</h2>' : '') + para(i + 1)).join('');
    const html = `<!doctype html><html><head><title>Long read fixture essay</title><meta property="og:type" content="article"><meta property="og:title" content="Long read fixture essay"><meta property="og:description" content="A stand-in essay long enough to be treated as an article: it gets the large card and opens in the native Article view."><meta property="og:image" content="/e2e/cover.svg"><meta name="author" content="Ada Fixture"></head><body><nav>Menu</nav><article><h1>Long read fixture essay</h1>${body}</article><footer>Footer</footer></body></html>`;
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(html);
    return;
  }
  if (url.pathname === '/e2e/frame-ok' || url.pathname === '/e2e/frame-deny') {
    const deny = url.pathname === '/e2e/frame-deny';
    const html = `<!doctype html><html><head><title>${deny ? 'Unframeable' : 'Frameable'} fixture page</title>${deny ? '' : '<meta property="og:image" content="/e2e/thumb.svg"><meta property="og:description" content="A short app page: compact card and in-app browser.">'}</head><body><article><h1>${deny ? 'Unframeable' : 'Frameable'} fixture page</h1><p>A stand-in article served by the offline Hacker News fixture for in-app browser checks. It contains enough readable text to exercise the reader fallback when framing is refused.</p></article></body></html>`;
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...(deny ? { 'x-frame-options': 'DENY' } : {}) });
    res.end(html);
    return;
  }
  if (url.pathname.startsWith('/v0/') && /(?:^|\/)(?:login|vote|item|submit|comment|reply|delete|edit)(?:\/|$)/.test(url.pathname) && url.searchParams.has('write')) { res.writeHead(405).end(); return; }
  let data;
  if (/\/v0\/beststories\.json$/.test(url.pathname)) data = trendingIds;
  else if (/\/v0\/topstories\.json$/.test(url.pathname)) data = topIds;
  else if (/\/v0\/(top|new|best|ask|show|job)stories\.json$/.test(url.pathname)) data = ids;
  else if (/\/v0\/item\/\d+\.json$/.test(url.pathname)) {
    const id = Number(url.pathname.match(/item\/(\d+)/)[1]);
    data = specialItems[id] || (id === 101 ? { id, type: 'comment', by: 'fixture', text: 'A fixture reply', time: 1710000001, parent: 1000, kids: [103] } : id === 103 ? { id, type: 'comment', by: 'nested-fixture', text: 'Nested fixture reply', time: 1710000002, parent: 101, kids: [] } : item(id));
  } else if (/\/v0\/user\//.test(url.pathname)) data = { id: 'fixture', created: 1, karma: 10, submitted: ids };
  else if (url.pathname === '/v0/maxitem.json') data = 1000;
  else if (url.pathname.includes('/api/v1/')) data = { hits: ids.map(id => ({ objectID: String(id), title: `Fixture story ${id}`, author: 'fixture', points: 42, num_comments: 2, created_at_i: 1710000000, url: 'https://example.test/story' })), nbPages: 2, nbHits: ids.length };
  else { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end(JSON.stringify(data));
});
server.listen(Number(process.env.HN_FIXTURE_PORT || 4179), host, () => console.log(`HN fixture listening on http://${host}:${server.address().port}`));
