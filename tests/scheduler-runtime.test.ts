import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Miniflare } from "miniflare";
import ts from "typescript";

test("scheduler constructs credentialed requests in the Workers runtime without following redirects", async () => {
  const source = await readFile(new URL("../scheduler/worker.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const runtime = new Miniflare({
    compatibilityDate: "2026-05-22",
    modules: [
      { type: "ESModule", path: "index.js", contents: `
        import { runReplySchedule } from './scheduler.js';
        export default { async fetch() {
          try {
            const result = await runReplySchedule({HACX_DISPATCH_KEY:'a'.repeat(64), HACX_SITE_ACCESS:'fixture'}, async (url, init) => {
              const request = new Request(url, init);
              if (request.redirect !== 'manual') throw Error('Redirects must stay disabled');
              return Response.json({busy:false,more:false,scanned:0,accepted:0});
            });
            return Response.json(result);
          } catch (error) { return new Response(error.message, {status:500}); }
        }};
      ` },
      { type: "ESModule", path: "scheduler.js", contents: compiled },
    ],
  });
  try {
    const response = await runtime.dispatchFetch("http://localhost/");
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal((await response.json() as { dispatches: number }).dispatches, 1);
  } finally { await runtime.dispose(); }
});
