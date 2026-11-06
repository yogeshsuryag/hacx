import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const files = new Map([
  ["/", new URL("../tests/push-store.browser.html", import.meta.url)],
  ["/sw.js", new URL("../public/sw.js", import.meta.url)],
  ["/push-store.js", new URL("../public/push-store.js", import.meta.url)],
]);
createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  const file = req.method === "GET" && files.get(path);
  if (!file) { res.writeHead(404); res.end(); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, { "Content-Type": path === "/" ? "text/html; charset=utf-8" : "application/javascript", "Cache-Control": "no-store" });
    res.end(body);
  } catch { res.writeHead(500); res.end("Could not load browser test fixture."); }
}).listen(3204, "127.0.0.1", () => console.log("Push storage checks: http://127.0.0.1:3204/ — no notification permission or push subscription is requested."));
