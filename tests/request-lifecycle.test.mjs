import { test } from "node:test";
import assert from "node:assert/strict";
const base = process.env.HACX_BASE_URL || "http://127.0.0.1:5173";

test("rejected requests release their input streams without disrupting later requests", async () => {
  const failures = [];
  for (let cycle = 0; cycle < 100; cycle++) {
    for (const [path, origin, body, expected] of [
      [
        "/api/account",
        "https://evil.example",
        '{"action":"vote","id":1}',
        [400, 403],
      ],
      ["/api/social", base, '{"kind":"bookmark","target":"1"}', [401]],
    ]) {
      const response = await fetch(base + path, {
        method: "POST",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body,
      });
      const text = await response.text();
      if (!expected.includes(response.status))
        failures.push({
          cycle,
          path,
          status: response.status,
          message: text.slice(0, 140),
        });
    }
  }
  assert.equal(failures.length, 0, JSON.stringify(failures.slice(0, 3)));
});
