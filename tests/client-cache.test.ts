import { test } from "node:test";
import assert from "node:assert/strict";
import { read, memory, invalidatePublicReads, displayedItem, updateSavedItem } from "../lib/client.ts";

test("a forced discussion refresh waits out an older read and bypasses every public cache", async () => {
  const original = globalThis.fetch;
  const requests: { url: string; cache?: RequestCache }[] = [];
  let release!: (response: Response) => void;
  globalThis.fetch = async (input, init) => {
    requests.push({ url: String(input), cache: init?.cache });
    if (requests.length === 1)
      return new Promise<Response>((resolve) => { release = resolve; });
    return Response.json({ comments: [{ id: 2 }] });
  };
  try {
    const url = "/api/hn?action=item&id=1";
    const older = read(url);
    const refreshed = read(url, true);
    release(Response.json({ comments: [] }));
    await older;
    assert.deepEqual(await refreshed, { comments: [{ id: 2 }] });
    assert.deepEqual(requests, [
      { url, cache: undefined },
      { url: `${url}&refresh=1`, cache: "no-store" },
    ]);
    assert.deepEqual(memory.get(url)?.data, { comments: [{ id: 2 }] });
  } finally {
    globalThis.fetch = original;
    memory.clear();
  }
});

test("publishing invalidates cached public reads once, while later browsing stays cached", async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => Response.json({ revision: ++calls });
  try {
    const url = "/api/hn?action=item&id=3";
    await read(url);
    invalidatePublicReads(3);
    assert.deepEqual(await read(url), { revision: 2 });
    assert.deepEqual(await read(url), { revision: 2 });
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = original;
    memory.clear();
  }
});


test("confirmed edits update retained rows until a newer public read arrives", async () => {
  const originalFetch = globalThis.fetch;
  const old = { id: 501, type: "comment", time: 1, text: "before" };
  const confirmed = { ...old, text: "my edit" };
  const update = { item: confirmed, revision: invalidatePublicReads(old.id) };
  assert.equal(displayedItem(old, update).text, "my edit");
  globalThis.fetch = async () => Response.json({ item: { ...old, text: "later edit elsewhere" } });
  try {
    const fresh = await read<{ item: typeof old }>(`/api/hn?action=item&id=${old.id}`, true);
    assert.equal(displayedItem(fresh.item, update).text, "later edit elsewhere");
    assert.equal(displayedItem(old, update).text, "my edit", "An unrefreshed retained screen still uses the confirmed edit");
  } finally { globalThis.fetch = originalFetch; memory.clear(); }
});

test("a response started before an edit cannot overwrite its confirmed result", async () => {
  const originalFetch = globalThis.fetch;
  let release!: (value: Response) => void;
  globalThis.fetch = async () => new Promise<Response>(resolve => { release = resolve; });
  try {
    const staleRead = read<{ items: { id:number;type:string;time:number;text:string }[] }>("/api/hn?feed=top&page=501", true);
    const update = { item: { id:502,type:"story",time:1,text:"saved" }, revision: invalidatePublicReads(502) };
    release(Response.json({items:[{...update.item,text:"stale"}]}));
    const stale = await staleRead;
    assert.equal(displayedItem(stale.items[0],update).text,"saved");
  } finally { globalThis.fetch = originalFetch; memory.clear(); }
});


test("confirmed changes refresh saved content without losing reading position or follows", () => {
  const old = {id:991,type:"comment",by:"alice",text:"old text",time:1};
  const saved = [
    {kind:"bookmark",target:"991",data:old,created:1},
    {kind:"read",target:"991",data:{...old,scroll:1234},created:2},
    {kind:"follow",target:"alice",data:{name:"alice"},created:3},
  ];
  const changed=updateSavedItem(saved,{id:991,type:"comment",time:1,deleted:true});
  assert.deepEqual(changed[0].data,{id:991,type:"comment",time:1,deleted:true});
  assert.deepEqual(changed[1].data,{id:991,type:"comment",time:1,deleted:true,scroll:1234});
  assert.equal(changed[2],saved[2]);
});

test("a refreshed thread response stamps nested comment nodes against older edits", async () => {
  const originalFetch = globalThis.fetch;
  const root = { id: 600, type: "story", time: 1, title: "Root" };
  const nested = { id: 602, type: "comment", time: 2, text: "before" };
  const update = { item: { ...nested, text: "local edit" }, revision: invalidatePublicReads(nested.id) };
  globalThis.fetch = async () => Response.json({
    item: root,
    children: [
      {
        item: { id: 601, type: "comment", time: 1, text: "parent" },
        children: [{ item: { ...nested, text: "fresh upstream" }, children: [] }],
      },
    ],
  });
  try {
    const fresh = await read<{
      item: typeof root;
      children: { item: typeof nested; children: { item: typeof nested; children: [] }[] }[];
    }>("/api/hn?action=thread&id=600", true);
    assert.equal(displayedItem(fresh.children[0].children[0].item, update).text, "fresh upstream");
    assert.equal(displayedItem(nested, update).text, "local edit");
  } finally { globalThis.fetch = originalFetch; memory.clear(); }
});
