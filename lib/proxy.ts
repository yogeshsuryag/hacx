import { devFixtureBase } from "./hn.ts";
import { fetchValidatedResponse, readBody, safeReaderURL, type ValidateURL } from "./reader.ts";

const STRIP_HEADERS = [
  "x-frame-options",
  "content-security-policy",
  "content-security-policy-report-only",
  "cross-origin-opener-policy",
  "cross-origin-embedder-policy",
  "cross-origin-resource-policy",
  "origin-agent-cluster",
  "content-encoding",
  "content-length",
  "transfer-encoding",
  "connection",
  "keep-alive",
  "etag",
  "content-md5",
  "set-cookie",
  "set-cookie2",
  "permissions-policy",
  "referrer-policy",
  "strict-transport-security",
  "location",
  "refresh",
];

// Compat shim injected into proxied documents running under an opaque sandbox
// origin: prevents SecurityError boots on storage/cookie/history calls and
// keeps #hash + same-tab link navigation working cleanly.
const SANDBOX_SHIM = `<script>(function(){function s(){var d=Object.create(null);return{getItem:function(k){return Object.prototype.hasOwnProperty.call(d,k)?d[k]:null;},setItem:function(k,v){d[k]=String(v);},removeItem:function(k){delete d[k];},clear:function(){d=Object.create(null);},key:function(i){return Object.keys(d)[i]||null;},get length(){return Object.keys(d).length;}};}try{window.localStorage;}catch(e){try{Object.defineProperty(window,"localStorage",{value:s(),configurable:true});}catch(_){}}try{window.sessionStorage;}catch(e){try{Object.defineProperty(window,"sessionStorage",{value:s(),configurable:true});}catch(_){}}try{document.cookie;}catch(e){try{var c="";Object.defineProperty(document,"cookie",{get:function(){return c;},set:function(v){c=String(v);},configurable:true});}catch(_){}}try{var rp=history.replaceState,ps=history.pushState;history.replaceState=function(){try{return rp.apply(this,arguments);}catch(_){}};history.pushState=function(){try{return ps.apply(this,arguments);}catch(_){}};}catch(_){}document.addEventListener("click",function(ev){if(!ev.isTrusted||ev.defaultPrevented||ev.button!==0||ev.metaKey||ev.ctrlKey||ev.shiftKey||ev.altKey)return;var el=ev.target&&ev.target.closest?ev.target.closest("a[href]"):null;if(!el||el.hasAttribute("download"))return;var raw=el.getAttribute("href")||"";if(!raw||raw.charAt(0)==="#"){if(raw.length>1){ev.preventDefault();var t=document.getElementById(raw.slice(1))||document.getElementsByName(raw.slice(1))[0];if(t&&t.scrollIntoView)t.scrollIntoView();}return;}if(el.target&&el.target.toLowerCase()!=="_self")return;try{var u=new URL(raw,document.baseURI);if(u.protocol==="http:"||u.protocol==="https:"){ev.preventDefault();window.parent.postMessage({type:"hacx-proxy-nav",url:u.href},"*");}}catch(_){}},true);})();</script>`;

function escapeAttr(value: string) {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

/**
 * Dev-only: the e2e fixture is loopback HTTP, which safeReaderURL rejects.
 * Production never has a fixture base, so this returns undefined there.
 */
export function proxyURL(input: string, dev = false, fixtureBase = devFixtureBase()): URL | undefined {
  const safe = safeReaderURL(input);
  if (safe) return safe;
  if (!dev) return undefined;
  const base = fixtureBase;
  if (!base) return undefined;
  try {
    const candidate = new URL(input);
    const origin = new URL(base).origin;
    if (candidate.origin !== origin) return undefined;
    if (!["127.0.0.1", "localhost", "[::1]"].includes(candidate.hostname)) return undefined;
    return candidate;
  } catch { return undefined; }
}

export function rewriteProxiedHtml(html: string, base: string): string {
  const cleaned = html
    .replace(/<meta\b[^>]*http-equiv\s*=\s*(["']?)content-security-policy\1[^>]*>/gi, "")
    .replace(/<link\b([^>]*\brel\s*=\s*(?:"[^"]*\bstylesheet\b[^"]*"|'[^']*\bstylesheet\b[^']*'|stylesheet\b)[^>]*)>/gi, (_tag, attrs: string) =>
      `<link${attrs.replace(/\s+(?:crossorigin|integrity)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/gi, "")}>`,
    );
  const tag = `<base href="${escapeAttr(base)}">`;
  if (/<head\b[^>]*>/i.test(cleaned)) return cleaned.replace(/<head\b[^>]*>/i, match => `${match}${tag}${SANDBOX_SHIM}`);
  if (/<html\b[^>]*>/i.test(cleaned)) return cleaned.replace(/<html\b[^>]*>/i, match => `${match}<head>${tag}</head>${SANDBOX_SHIM}`);
  return `<head>${tag}</head>${SANDBOX_SHIM}${cleaned}`;
}

export function stripFrameHeaders(headers: Headers) {
  const copy = new Headers(headers);
  for (const name of STRIP_HEADERS) copy.delete(name);
  return copy;
}

export function isHtmlContentType(value: string | null) {
  if (!value) return false;
  const type = value.toLowerCase().split(";")[0].trim();
  return type === "text/html" || type === "application/xhtml+xml";
}

export function isImageContentType(value: string | null) {
  if (!value) return false;
  const type = value.toLowerCase().split(";")[0].trim();
  return /^image\/(?:png|jpe?g|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon|svg\+xml)$/.test(type);
}

const CHALLENGE_TITLE = /<title>\s*(?:just a moment\.\.\.|attention required!\s*(?:\|\s*cloudflare)?|checking your browser[^<]*|security checkpoint)\s*<\/title>/i;

export function isChallengePage(response: Response, html = ""): boolean {
  if (response.headers?.get("cf-mitigated")?.toLowerCase() === "challenge") return true;
  return CHALLENGE_TITLE.test(html) || /id=["']challenge-form["']|window\._cf_chl_opt/i.test(html);
}

export function proxyFallbackHtml(reason: string): string {
  const safeReason = JSON.stringify(reason).replace(/</g, "\\u003c");
  return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:#000;}</style><script>try{window.parent.postMessage({type:"hacx-proxy-failed",reason:${safeReason}},"*");}catch(_){}</script></head><body></body></html>`;
}

export function proxyImageHtml(url: string): string {
  const safeSrc = escapeAttr(url);
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;min-height:100%;background:#000;display:grid;place-items:center;}img{max-width:100%;max-height:100dvh;display:block;object-fit:contain;}</style></head><body><img src="${safeSrc}" referrerpolicy="no-referrer" alt="" onerror="try{window.parent.postMessage({type:'hacx-proxy-failed',reason:'unavailable'},'*');}catch(_){}"></body></html>`;
}

export async function fetchProxiedPage(
  input: string,
  options: { fetcher?: typeof fetch; validate?: ValidateURL; dev?: boolean } = {},
) {
  const validate = options.validate || ((url: string) => proxyURL(url, options.dev));
  const { response, url } = await fetchValidatedResponse(input, {
    fetcher: options.fetcher,
    timeoutMs: 8000,
    validate,
  });
  return { response, url };
}

export { readBody };
