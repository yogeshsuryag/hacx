import http from "node:http";
const host = process.env.HN_FIXTURE_HOST || "127.0.0.1";
if (!['127.0.0.1', '::1', 'localhost'].includes(host)) throw new Error('Fixture must bind to loopback');
const item = id => ({ id, type: 'story', by: 'fixture', title: `Fixture story ${id}`, score: 42, descendants: 2, time: 1710000000, kids: [101, 102], url: 'https://example.test/story' });
const ids = Array.from({ length: 48 }, (_, i) => 1000 - i);
const server = http.createServer((req, res) => {
  const remote = req.socket.remoteAddress;
  if (!remote || !(remote === '::1' || remote === '127.0.0.1' || remote === '::ffff:127.0.0.1')) { res.writeHead(403).end(); return; }
  const url = new URL(req.url, 'http://127.0.0.1');
  if (req.method !== 'GET') { res.writeHead(405).end(); return; }
  if (url.pathname.startsWith('/v0/') && /(?:^|\/)(?:login|vote|item|submit|comment|reply|delete|edit)(?:\/|$)/.test(url.pathname) && url.searchParams.has('write')) { res.writeHead(405).end(); return; }
  let data;
  if (url.pathname === '/') { res.writeHead(200).end('offline HN fixture'); return; }
  if (/\/v0\/(top|new|best|ask|show|job)stories\.json$/.test(url.pathname)) data = ids;
  else if (/\/v0\/item\/\d+\.json$/.test(url.pathname)) {
    const id = Number(url.pathname.match(/item\/(\d+)/)[1]);
    data = id === 101 ? { id, type: 'comment', by: 'fixture', text: 'A fixture reply', time: 1710000001, kids: [] } : item(id);
  } else if (/\/v0\/user\//.test(url.pathname)) data = { id: 'fixture', created: 1, karma: 10, submitted: ids };
  else if (url.pathname === '/v0/maxitem.json') data = 1000;
  else if (url.pathname.includes('/api/v1/')) data = { hits: ids.map(id => ({ objectID: String(id), title: `Fixture story ${id}`, author: 'fixture', points: 42, num_comments: 2, created_at_i: 1710000000, url: 'https://example.test/story' })), nbPages: 2, nbHits: ids.length };
  else { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end(JSON.stringify(data));
});
server.listen(Number(process.env.HN_FIXTURE_PORT || 4179), host, () => console.log(`HN fixture listening on http://${host}:${server.address().port}`));
