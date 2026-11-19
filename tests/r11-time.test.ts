import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

type TimeModule = {
  formatDetailTime: (time: number, local: boolean) => string;
  formatJoined: (time: number, local: boolean) => string;
};

// Node runs unit tests as plain .ts files, but the formatters live in a .tsx
// module with the "@/..." alias. Bundle them with esbuild (already a Vite
// dependency, so no new package) before importing.
async function loadTime(): Promise<TimeModule> {
  const result = await build({
    stdin: {
      contents: `export { formatDetailTime, formatJoined } from "./components/time.tsx";`,
      resolveDir: root,
      loader: "tsx",
      sourcefile: "r11-time-entry.tsx",
    },
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
    alias: { "@": root },
    logLevel: "silent",
    banner: {
      js: `import { createRequire as __cr } from "node:module"; const require = __cr(${JSON.stringify(root + "/noop.js")});`,
    },
  });
  const code = result.outputFiles![0].text;
  return import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`) as Promise<TimeModule>;
}

const DETAIL_TIME = 1710000000; // 2024-03-09T16:00:00Z
// A timestamp where the UTC month and the Asia/Calcutta month differ.
const MONTH_BOUNDARY = Date.UTC(2024, 2, 31, 23, 30) / 1000;

test("detail timestamp keeps its visible format and uses UTC before mount", async () => {
  const m = await loadTime();
  // Matches the pre-fix "h:mm AM · Mon D, YYYY" text, just pinned to UTC.
  assert.equal(m.formatDetailTime(DETAIL_TIME, false), "4:00 PM · Mar 9, 2024");

  const original = process.env.TZ;
  try {
    process.env.TZ = "Asia/Calcutta";
    // The SSR/first-render string must not depend on the browser's timezone.
    assert.equal(m.formatDetailTime(DETAIL_TIME, false), "4:00 PM · Mar 9, 2024");
    // After mount the same instant renders in the viewer's local zone.
    assert.equal(m.formatDetailTime(DETAIL_TIME, true), "9:30 PM · Mar 9, 2024");
  } finally {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  }
});

test("joined date keeps Month YYYY and uses UTC before mount", async () => {
  const m = await loadTime();
  assert.equal(m.formatJoined(MONTH_BOUNDARY, false), "March 2024");

  const original = process.env.TZ;
  try {
    process.env.TZ = "Asia/Calcutta";
    assert.equal(m.formatJoined(MONTH_BOUNDARY, false), "March 2024");
    assert.equal(m.formatJoined(MONTH_BOUNDARY, true), "April 2024");
  } finally {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  }
});
