import { createTextDecoder } from "./reader.ts";

export async function limitedHTML(response: Response, signal: AbortSignal) {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", cancel, { once: true });
  const decoder = createTextDecoder(response.headers?.get("content-type"));
  let html = "", size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 262144) break;
      html += decoder.decode(value, { stream: true });
      if (html.includes("</head>")) break;
    }
    return html + decoder.decode();
  } finally {
    signal.removeEventListener("abort", cancel);
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
