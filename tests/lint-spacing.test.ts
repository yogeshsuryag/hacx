import test from "node:test";
import assert from "node:assert/strict";
import { lintSpacingContent } from "../scripts/lint-spacing.mjs";

test("lintSpacingContent allows spacing tokens, 0, auto, percentages, and env()", () => {
  const css = `.card {
    padding: var(--s3) var(--page-gutter);
    margin: 0 auto var(--s4);
    gap: var(--s2);
    inset: 0;
    padding-bottom: env(safe-area-inset-bottom);
  }`;
  assert.deepEqual(lintSpacingContent(css, "components/card.css"), []);
});

test("lintSpacingContent rejects hardcoded px values in CSS margin, padding, gap, and inset", () => {
  const css = `.bad {
    padding: 10px 16px;
    margin-top: 14px;
    gap: 6px;
    inset-inline: 12px;
  }`;
  const violations = lintSpacingContent(css, "components/bad.css");
  assert.equal(violations.length, 4);
  assert.deepEqual(violations.map(v => v.property), ["padding", "margin-top", "gap", "inset-inline"]);
});

test("lintSpacingContent allows narrow documented spacing-ok exceptions and rejects undocumented ones", () => {
  const css = `.ok {
    padding-top: 2px; /* spacing-ok: optical hairline offset */
    /* spacing-ok: negative tap-target bleed */
    margin-left: -8px;
  }
  .bad {
    padding-top: 2px; /* spacing-ok: */
  }`;
  const violations = lintSpacingContent(css, "components/ex.css");
  assert.equal(violations.length, 1);
  assert.equal(violations[0].property, "padding-top");
});

test("lintSpacingContent catches hardcoded inline style spacing and arbitrary Tailwind px in TSX", () => {
  const tsx = `export function Demo() {
    return (
      <div className="p-[13px] gap-[6px]" style={{ paddingLeft: "14px", marginTop: 10, gap: "var(--s2)" }}>
        <span style={{ marginBottom: 0 }}>ok</span>
        <span style={{ paddingTop: "2px" }}> {/* spacing-ok: optical baseline */} </span>
      </div>
    );
  }`;
  const violations = lintSpacingContent(tsx, "components/demo.tsx");
  assert.equal(violations.length, 4);
  assert.deepEqual(violations.map(v => v.property), ["paddingLeft", "marginTop", "className", "className"]);
});

test("lintSpacingContent rejects hardcoded rem and em values in CSS and TSX", () => {
  const css = `.bad {
    padding: 0.75rem 1.25rem;
    margin-top: 1.5em;
    gap: 0.5rem;
  }`;
  const violations = lintSpacingContent(css, "components/bad-rem.css");
  assert.equal(violations.length, 3);
  assert.deepEqual(violations.map(v => v.property), ["padding", "margin-top", "gap"]);

  const tsx = `export function Demo() {
    return <div className="p-[1.25rem] gap-[0.6em]" style={{ marginBottom: "1.1rem", paddingInline: "0.75em" }} />;
  }`;
  const tsxViolations = lintSpacingContent(tsx, "components/bad-rem.tsx");
  assert.equal(tsxViolations.length, 4);
});
