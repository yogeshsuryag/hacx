import { expect, test } from "@playwright/test";

// Exercise the real Worker and local D1. The editor's UI tests mock this endpoint.
test("avatar and banner accept WebP and bodyless removal only from the signed-in origin", async ({ request, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  expect(new URL(origin).hostname).toBe("127.0.0.1");
  const headers = { origin, cookie: "hacx_e2e_session=fixture" };
  const webp = Buffer.from("UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA", "base64");
  const upload = { headers: { ...headers, "content-type": "image/webp" }, data: webp };
  for (const kind of ["avatar", "banner"]) {
    const url = "/api/profile/media?kind=" + kind;
    const image = url + "&user=fixture";
    expect((await request.get(image)).status()).toBe(404);
    expect((await request.post(url, { ...upload, headers: { origin, "content-type": "image/webp" } })).status()).toBe(401);
    expect((await request.post(url, { ...upload, headers: { ...upload.headers, origin: "https://other.example" } })).ok()).toBe(false);
    expect((await request.post(url, { ...upload, data: Buffer.from("wrong format") })).ok()).toBe(false);
    const saved = await request.post(url, upload);
    expect(saved.status(), await saved.text()).toBe(200);
    try {
      const { v } = await saved.json();
      expect(v).toBeGreaterThan(0);
      const rejected = await request.delete(url, { headers: { ...headers, origin: "https://other.example" } });
      expect(rejected.ok()).toBe(false);
      const read = await request.get(image + "&v=" + v);
      expect(read.headers()["content-type"]).toBe("image/webp");
      expect(await read.body()).toEqual(webp);
    } finally {
      const removed = await request.delete(url, { headers });
      expect(await removed.json()).toEqual({ v: 0 });
    }
    expect((await request.get(image)).status()).toBe(404);
  }
});
