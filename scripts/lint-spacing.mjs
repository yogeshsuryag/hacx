#!/usr/bin/env node
/**
 * Hacx Spacing Lint Rule
 * Enforces design-system spacing tokens (--s1..--s9, --page-gutter, --header-h, etc.)
 * across CSS (margin, padding, gap, inset*) and TSX (inline style spacing & Tailwind arbitrary px).
 *
 * Narrow exception syntax (requires a non-empty reason):
 *   CSS: block comment `spacing-ok: <reason>` (same line or immediately preceding line)
 *   TSX: // spacing-ok: <reason>     (same line or immediately preceding line)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const CSS_PROP_RE = /(?:^|[;{\s])((?:margin|padding|inset)(?:-(?:top|right|bottom|left|inline|block|inline-start|inline-end|block-start|block-end))?|(?:row-|column-)?gap)\s*:\s*([^;{}]+)(?:;|(?=\}))/gi;
const HARDCODED_UNIT_RE = /(?<![\w-])(-?(?:\d+\.?\d*|\.\d+))(?:px|rem|em)\b/gi;
const TSX_STYLE_SPACING_RE = /\b(margin(?:Top|Right|Bottom|Left|Inline|Block)?|padding(?:Top|Right|Bottom|Left|Inline|Block)?|gap|rowGap|columnGap|inset(?:Top|Right|Bottom|Left|Inline|Block)?)\s*:\s*(?:(["'`])([^"'`]*?(?:\d+\.?\d*|\.\d+)(?:px|rem|em)\b[^"'`]*?)\2|(-?[1-9]\d*(?:\.\d+)?))(?=[,\s}])/gi;
const TW_ARBITRARY_SPACING_RE = /\b(?:p|px|py|pt|pr|pb|pl|ps|pe|m|mx|my|mt|mr|mb|ml|ms|me|gap|gap-x|gap-y|space-x|space-y|inset|inset-x|inset-y)-\[[^\]]*(?:px|rem|em)[^\]]*\]/gi;

function hasValidException(lines, lineIdx, isTsx) {
  const cur = lines[lineIdx] || "";
  const prev = lineIdx > 0 ? lines[lineIdx - 1] : "";
  const re = isTsx
    ? /(?:\/\/|\/\*)\s*spacing-ok:\s*\S+/i
    : /\/\*\s*spacing-ok:\s*\S+.*?\*\//i;
  return re.test(cur) || re.test(prev);
}

function lineNumberAt(text, offset) {
  let line = 1;
  for (let i = 0; i < offset; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

export function lintSpacingContent(source, filePath) {
  const violations = [];
  const lines = source.split(/\r?\n/);
  const ext = path.extname(filePath).toLowerCase();

  if (ext === ".css") {
    // Strip block comments except spacing-ok comments so commented-out CSS isn't flagged
    const masked = source.replace(/\/\*[\s\S]*?\*\//g, (m) =>
      /spacing-ok:/i.test(m) ? m : m.replace(/[^\n]/g, " ")
    );
    CSS_PROP_RE.lastIndex = 0;
    let m;
    while ((m = CSS_PROP_RE.exec(masked)) !== null) {
      const prop = m[1].toLowerCase();
      const val = m[2].trim();
      const pxMatches = [...val.matchAll(HARDCODED_UNIT_RE)].filter((pm) => parseFloat(pm[1]) !== 0);
      if (pxMatches.length === 0) continue;

      const line = lineNumberAt(masked, m.index + m[0].indexOf(prop));
      if (hasValidException(lines, line - 1, false)) continue;

      violations.push({
        file: filePath,
        line,
        property: prop,
        value: val,
        found: pxMatches.map((pm) => pm[0]),
        message: `Hardcoded spacing "${pxMatches.map((pm) => pm[0]).join(", ")}" in "${prop}: ${val}". Use --s1..--s9 / --page-gutter tokens, 0/auto, or add /* spacing-ok: <reason> */.`,
      });
    }
  } else if (ext === ".tsx" || ext === ".ts" || ext === ".jsx") {
    TSX_STYLE_SPACING_RE.lastIndex = 0;
    let m;
    while ((m = TSX_STYLE_SPACING_RE.exec(source)) !== null) {
      const line = lineNumberAt(source, m.index);
      if (hasValidException(lines, line - 1, true)) continue;
      // Only flag inside style={{ ... }} or object literals on lines containing style= or near style=
      const ctxWindow = source.slice(Math.max(0, m.index - 180), m.index + 20);
      if (!/style\s*=\s*\{\{/.test(ctxWindow)) continue;
      const val = m[3] ?? m[4];
      violations.push({
        file: filePath,
        line,
        property: m[1],
        value: val,
        found: [val],
        message: `Hardcoded inline style spacing "${m[1]}: ${val}". Use CSS spacing tokens (--s1..--s9) or add // spacing-ok: <reason>.`,
      });
    }
    TW_ARBITRARY_SPACING_RE.lastIndex = 0;
    while ((m = TW_ARBITRARY_SPACING_RE.exec(source)) !== null) {
      const line = lineNumberAt(source, m.index);
      if (hasValidException(lines, line - 1, true)) continue;
      violations.push({
        file: filePath,
        line,
        property: "className",
        value: m[0],
        found: [m[0]],
        message: `Arbitrary spacing class "${m[0]}". Use spacing tokens (--s1..--s9) or add // spacing-ok: <reason>.`,
      });
    }
  }

  return violations;
}

function collectFiles(rootDir, subDirs) {
  const results = [];
  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === "dist" || entry.name === ".next" || entry.name === "vendor") continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(css|tsx)$/.test(entry.name)) results.push(full);
    }
  }
  for (const sub of subDirs) walk(path.join(rootDir, sub));
  return results.sort();
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const rootDir = process.cwd();
  const files = collectFiles(rootDir, ["app", "components"]);
  const allViolations = [];
  for (const file of files) {
    const rel = path.relative(rootDir, file);
    const src = fs.readFileSync(file, "utf8");
    allViolations.push(...lintSpacingContent(src, rel));
  }
  if (allViolations.length > 0) {
    for (const v of allViolations) {
      console.error(`${v.file}:${v.line}  error  ${v.message}`);
    }
    console.error(`\n✖ ${allViolations.length} spacing violation(s) found across ${new Set(allViolations.map(v => v.file)).size} file(s).`);
    process.exit(1);
  }
  console.log(`✓ Spacing lint passed (${files.length} files checked, 0 violations).`);
}
