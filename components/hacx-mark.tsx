"use client";
import { useId } from "react";

/** Uncut Geist 600 x strokes (two parallelograms). SVG y-down for HacxX. */
const SLASH = "M46 531H192L576 0H431Z";
const BACKSLASH = "M54 0H199L583 531H438Z";
const LETTERS = {
  h: { d: "M70 710V0H200V296C200 384 240 433 311 433C379 433 402 384 402 296V0H531V341C531 456 469 542 353 542C290 542 232 519 200 462V710Z", adv: 601 },
  a: { d: "M50 369 182 361C195 419 231 449 287 449C356 449 390 410 391 330L242 300C118 275 42 242 42 139C42 45 126 -12 232 -12C324 -12 384 28 408 80C418 -2 503 -1 544 -1L574 0V94H554C534 94 521 102 521 133V314C521 463 440 542 287 542C157 542 71 478 50 369ZM175 143C175 204 226 211 293 224L393 242V236C393 131 339 79 267 79C205 79 175 107 175 143Z", adv: 605 },
  c: { d: "M417 335 550 342C536 466 431 542 304 542C146 542 42 433 42 265C42 97 146 -12 304 -12C435 -12 539 67 554 195L420 201C410 130 363 93 304 93C222 93 175 156 175 265C175 374 222 437 304 437C360 437 407 401 417 335Z", adv: 586 },
};
const X_ADV = 630;
const WORD_ADV = LETTERS.h.adv + LETTERS.a.adv + LETTERS.c.adv + X_ADV;
const VIEW_H = 722;

function XClips({ uid }: { uid: string }) {
  return (
    <defs>
      <clipPath id={`${uid}-slash`}>
        <rect className="hacx-clip-slash" x="46" y="0" width="530" height="531" />
      </clipPath>
      <clipPath id={`${uid}-backslash`}>
        <rect className="hacx-clip-backslash" x="54" y="0" width="529" height="531" />
      </clipPath>
    </defs>
  );
}

export function HacxX({ className, title, loader = false }: { className?: string; title?: string; loader?: boolean }) {
  const uid = useId().replace(/:/g, "");
  return (
    <svg className={`hacx-x-icon${loader ? " hacx-mark" : ""}${className ? ` ${className}` : ""}`} viewBox="0 0 630 531" fill="currentColor" role={title ? "img" : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <XClips uid={uid} />
      <g className="hacx-x">
        {loader ? (
          <>
            <path className="hacx-x-track" d={SLASH} />
            <path className="hacx-x-track" d={BACKSLASH} />
          </>
        ) : null}
        <path className="slash" d={SLASH} clipPath={`url(#${uid}-slash)`} />
        <path className="backslash" d={BACKSLASH} clipPath={`url(#${uid}-backslash)`} />
      </g>
    </svg>
  );
}

export function HacxWordmark({
  className,
  cap = 24,
  loader = false,
  title = "hacx",
}: {
  className?: string;
  cap?: number;
  loader?: boolean;
  title?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const height = cap * (VIEW_H / 710);
  const width = cap * (WORD_ADV / 710);
  let x = 0;
  const letterPaths = (["h", "a", "c"] as const).map((ch) => {
    const node = <path key={ch} d={LETTERS[ch].d} transform={`translate(${x})`} />;
    x += LETTERS[ch].adv;
    return node;
  });
  return (
    <svg
      className={`hacx-wordmark${loader ? " hacx-mark" : ""}${className ? ` ${className}` : ""}`}
      viewBox={`0 0 ${WORD_ADV} ${VIEW_H}`}
      width={width}
      height={height}
      fill="currentColor"
      role="img"
      aria-label={title}
    >
      <g transform="translate(0 710) scale(1 -1)">{letterPaths}</g>
      <g className="hacx-x" transform={`translate(${x})`}>
        <clipPath id={`${uid}-slash`}>
          <rect className="hacx-clip-slash" x="46" y="179" width="530" height="531" />
        </clipPath>
        <clipPath id={`${uid}-backslash`}>
          <rect className="hacx-clip-backslash" x="54" y="179" width="529" height="531" />
        </clipPath>
        {loader ? (
          <>
            <path className="hacx-x-track" d="M46 710H192L576 179H431Z" />
            <path className="hacx-x-track" d="M54 179H199L583 710H438Z" />
          </>
        ) : null}
        <path className="slash" d="M46 710H192L576 179H431Z" clipPath={`url(#${uid}-slash)`} />
        <path className="backslash" d="M54 179H199L583 710H438Z" clipPath={`url(#${uid}-backslash)`} />
      </g>
    </svg>
  );
}
