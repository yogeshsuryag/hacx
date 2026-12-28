import { expect, test } from "@playwright/test";

test("HN routes return the fields used by readers, profiles, search and replies", async ({ request }) => {
  const get = async (query: string) => {
    const response = await request.get("/api/hn?" + query, { headers: { cookie: "hacx_e2e_session=fixture" } });
    expect(response.status(), query).toBe(200);
    return response.json();
  };
  const item = expect.objectContaining({ id: expect.any(Number), type: expect.any(String) });
  const items = expect.arrayContaining([item]);
  for (const feed of ["top", "new", "best", "ask", "show", "job"]) {
    expect(await get("feed=" + feed)).toMatchObject({ items, more: expect.any(Boolean), pages: expect.any(Number) });
  }
  expect(await get("action=item&id=1000&brief=1")).toEqual({ item });
  expect(await get("action=item&id=1000")).toMatchObject({ item, comments: items, loaded: 2 });
  expect(await get("action=thread&id=1000")).toMatchObject({
    item, children: expect.arrayContaining([expect.objectContaining({ item, children: expect.any(Array) })]),
  });
  expect(await get("action=children&ids=101,103")).toMatchObject({ items });
  expect(await get("action=user&name=fixture")).toMatchObject({
    user: { id: "fixture", created: expect.any(Number), karma: expect.any(Number) }, items, more: expect.any(Boolean),
  });
  expect(await get("action=following&names=fixture")).toMatchObject({ items, more: expect.any(Boolean) });
  expect(await get("action=search&q=fixture")).toMatchObject({ items, pages: expect.any(Number), total: expect.any(Number) });
  expect(await get("action=notifications")).toMatchObject({
    items: expect.any(Array), candidates: expect.any(Array), scanned: expect.any(Number), total: expect.any(Number),
  });
  for (const query of ["action=thread&id=0", "action=item&id=bad", "feed=unknown", "action=user&name=%40"]) {
    const invalid = await request.get("/api/hn?" + query);
    expect(invalid.status()).toBe(400);
    expect(await invalid.json()).toMatchObject({ error: expect.any(String) });
  }
});
