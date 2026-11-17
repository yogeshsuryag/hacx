"use client";
import React, { useState, useEffect, useRef, useLayoutEffect, useId, memo } from "react";
import { Search, X, RefreshCw, WifiOff } from "lucide-react";
import { plain, safeUrl } from "@/lib/hn";

// FNV-1a: cheap, deterministic and dependency-free. Every orb visual derives
// from this one seed so a name always renders the same avatar.
function avatarSeed(name: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) {
    h ^= name.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const ORB_BLOBS = [
  "M20 62c7-14 21-19 33-12s17 22 9 34-26 15-38 6-11-19-4-28z",
  "M56 18c14 1 25 14 22 28S63 69 49 65 30 48 34 34s11-16 22-16z",
  "M20 40c10-11 26-11 36 1s8 30-4 38-30 6-38-8 0-24 6-31z",
  "M40 22c12-6 28 0 34 14s0 32-14 38-32 0-38-14 6-32 18-38z",
];

function Orb({ seed }: { seed: number }) {
  // Gradient ids must be unique per instance in lists; useId gives a stable,
  // SSR-safe base. Strip React's colons so the ids are plain SVG fragments.
  const uid = useId().replace(/:/g, "");
  const hue = seed % 360;
  const hue2 = (hue + 30 + ((seed >>> 8) % 41)) % 360; // +30..70deg
  const cx = 30 + ((seed >>> 16) % 11); // highlight x: 30..40%
  const cy = 25 + ((seed >>> 24) % 11); // highlight y: 25..35%
  const light = `hsl(${hue} 85% 78%)`;
  const base = `hsl(${hue} 70% 55%)`;
  const dark = `hsl(${hue2} 65% 30%)`;
  const rim = `hsl(${hue2} 80% 62%)`;
  return (
    <svg className="avatar-orb" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={`${uid}-base`} cx={`${cx}%`} cy={`${cy}%`} r="78%">
          <stop offset="0%" stopColor={light} />
          <stop offset="52%" stopColor={base} />
          <stop offset="100%" stopColor={dark} />
        </radialGradient>
        <radialGradient id={`${uid}-spec`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fff" stopOpacity=".55" />
          <stop offset="100%" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${uid}-rim`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={rim} stopOpacity="0" />
          <stop offset="100%" stopColor={rim} stopOpacity=".35" />
        </linearGradient>
      </defs>
      <circle cx="50" cy="50" r="50" fill={`url(#${uid}-base)`} />
      <path d={ORB_BLOBS[(seed >>> 4) % 4]} fill="#fff" opacity=".12" />
      <ellipse cx={cx} cy={cy} rx="24" ry="20" fill={`url(#${uid}-spec)`} />
      <ellipse cx="50" cy="93" rx="36" ry="18" fill={`url(#${uid}-rim)`} />
    </svg>
  );
}

export const Avatar = memo(function Avatar({
  name = "hn",
  size = 40,
  onClick,
}: {
  name?: string;
  size?: number;
  onClick?: () => void;
}) {
  const seed = avatarSeed(name);
  const Tag = onClick ? "button" : "span";
  return (
    <Tag
      className="avatar"
      style={
        {
          width: size,
          height: size,
          "--hue": seed % 360,
        } as React.CSSProperties
      }
      onClick={onClick}
      aria-label={onClick ? `View ${name}'s profile` : undefined}
    >
      <Orb seed={seed} />
    </Tag>
  );
});

export function Rich({
  html,
  className = "",
}: {
  html?: string;
  className?: string;
}) {
  const [nodes, setNodes] = useState<React.ReactNode>(plain(html || ""));
  useEffect(() => {
    const doc = new DOMParser().parseFromString(html || "", "text/html");
    function render(n: Node, key: number): React.ReactNode {
      if (n.nodeType === 3) return n.textContent;
      if (n.nodeType !== 1) return null;
      const el = n as Element,
        tag = el.tagName.toLowerCase(),
        children = Array.from(el.childNodes).map((c, i) => render(c, i));
      if (["script", "style", "iframe", "object", "svg", "img"].includes(tag))
        return null;
      if (tag === "a") {
        const href = safeUrl(el.getAttribute("href") || "");
        return href ? (
          <a
            key={key}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
          >
            {children}
          </a>
        ) : (
          children
        );
      }
      if (tag === "br") return <br key={key} />;
      if (
        [
          "p",
          "i",
          "em",
          "b",
          "strong",
          "pre",
          "code",
          "blockquote",
          "br",
          "ul",
          "ol",
          "li",
        ].includes(tag)
      )
        return React.createElement(tag, { key }, children);
      return <React.Fragment key={key}>{children}</React.Fragment>;
    }
    setNodes(Array.from(doc.body.childNodes).map((n, i) => render(n, i)));
  }, [html]);
  return <div className={`rich ${className}`}>{nodes}</div>;
}

export function Empty({
  icon: Icon = Search,
  title,
  children,
  action,
}: {
  icon?: typeof Search;
  title?: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Icon size={30} />
      </div>
      {title && <h2>{title}</h2>}
      {children && <div className="empty-description">{children}</div>}
      {action}
    </div>
  );
}

export function Loading({
  label = "Loading stories",
  inline = false,
  feed = false,
  loading = true,
  action,
}: {
  label?: string;
  inline?: boolean;
  // The feed loader is a bare, persistent X spinner: it stays mounted across
  // page loads so the CSS animation never restarts mid-scroll.
  feed?: boolean;
  loading?: boolean;
  action?: React.ReactNode;
}) {
  if (inline) return (
    <div
      className={`loading-inline${feed ? " feed-spinner" : ""}`}
      role={loading ? "status" : undefined}
      aria-label={loading ? label : undefined}
      aria-busy={loading}
      data-loading={loading || undefined}
    >
      <span className="hacx-feed-spinner" aria-hidden="true" />
      {!feed && <span className="loading-inline-label">{label}</span>}
      {action}
    </div>
  );
  return (
    <div className="skeletons" aria-label={label} role="status">
      {[1, 2, 3, 4].map((n) => (
        <div className={`x-skeleton-row${n % 2 ? " with-media" : ""}`} key={n}>
          <i className="x-sk-avatar" aria-hidden="true" />
          <div className="x-sk-body">
            <div className="x-sk-meta" aria-hidden="true">
              <b className="x-sk-name" />
              <b className="x-sk-handle" />
              <b className="x-sk-time" />
            </div>
            <b className="x-sk-line" aria-hidden="true" />
            <b className="x-sk-line x-sk-line-short" aria-hidden="true" />
            <div className="x-sk-actions" aria-hidden="true">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((dot) => (
                <i className={dot % 2 ? "wide" : ""} key={dot} />
              ))}
            </div>
            {n % 2 ? <div className="x-sk-media" aria-hidden="true" /> : null}
          </div>
        </div>
      ))}
    </div>
  );
}

export function Failure({
  message,
  retry,
  title = "Couldn’t load this just yet",
  retryLabel = "Try again",
  action,
}: {
  message: string;
  retry: () => void;
  title?: string;
  retryLabel?: string;
  action?: React.ReactNode;
}) {
  return (
    <Empty
      icon={WifiOff}
      title={title}
      action={
        <>
          <button className="outline" onClick={retry}>
            <RefreshCw size={16} />
            {retryLabel}
          </button>
          {action}
        </>
      }
    >
      {message}
    </Empty>
  );
}

export function Toggle({
  checked,
  onChange,
  title,
  description,
  disabled = false,
  busy = false,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  title: string;
  description?: string;
  disabled?: boolean;
  busy?: boolean;
}) {
  return (
    <div className="setting-row">
      <div>
        <strong>{title}</strong>
        {description && <p>{description}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={title}
        aria-busy={busy}
        disabled={disabled || busy}
        className={`toggle ${checked ? "on" : ""}`}
        onClick={() => onChange(!checked)}
      >
        <span />
      </button>
    </div>
  );
}

let openDialogs = 0;
let previousOverflow = "";

export function Dialog({
  close,
  children,
  label,
  className = "",
}: {
  close: () => void;
  children: React.ReactNode;
  label: string;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    el?.showModal();
    const viewport = window.visualViewport;
    const syncViewport = () => {
      if (className.includes("composer-dialog") && viewport) {
        el?.style.setProperty("--composer-viewport-height", `${viewport.height}px`);
      }
    };
    syncViewport();
    viewport?.addEventListener("resize", syncViewport);
    viewport?.addEventListener("scroll", syncViewport);
    el?.querySelector<HTMLElement>('input:not([disabled]):not([readonly]),textarea:not([disabled]):not([readonly]),select:not([disabled]),form button:not([type="button"]):not([disabled])')?.focus({ preventScroll: true });
    if (openDialogs++ === 0) previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      viewport?.removeEventListener("resize", syncViewport);
      viewport?.removeEventListener("scroll", syncViewport);
      if (--openDialogs === 0) document.body.style.overflow = previousOverflow;
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={`dialog ${className}`}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="dialog-inner">
        <button
          className="icon-button dialog-close"
          onClick={close}
          aria-label="Close dialog"
        >
          <X size={21} />
        </button>
        {children}
      </div>
    </dialog>
  );
}


export function useDismissMenu(open: boolean, close: () => void, ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open || !ref.current?.getClientRects().length) return;
    const pointer = (event: PointerEvent) => {
      if (!document.querySelector("dialog[open]") && !ref.current?.contains(event.target as Node)) close();
    };
    const keyboard = (event: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      if (event.key === "Escape") {
        close(); ref.current?.querySelector<HTMLElement>("[aria-haspopup=menu]")?.focus();
        event.preventDefault();
        return;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const items = Array.from(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') || []);
        if (!items.length) return;
        const index = items.indexOf(document.activeElement as HTMLElement);
        const next = index < 0 ? (event.key === "ArrowDown" ? 0 : items.length - 1) : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
        items[next].focus();
        event.preventDefault();
      }
    };
    document.addEventListener("pointerdown", pointer);
    document.addEventListener("keydown", keyboard);
    return () => {
      document.removeEventListener("pointerdown", pointer);
      document.removeEventListener("keydown", keyboard);
    };
  }, [open, close, ref]);
}
