"use client";
import React, { useState, useEffect, useRef, useLayoutEffect, memo, useId, useMemo } from "react";
import { Search, X, RefreshCw, WifiOff } from "lucide-react";
import { Style, Avatar as DiceBearAvatar } from "@dicebear/core";
import marbles from "@dicebear/styles/marbles.json" with { type: "json" };
import { plain, safeUrl } from "@/lib/hn";
import { prefetchProfile } from "@/lib/client";
import { useAvatarVersion } from "@/lib/hacx-users";
import { mediaUrl } from "@/lib/profile-media";

const MARBLES = new Style(marbles);
// topProbability 0 = never draw the hat/hair "top"; scale+translateY centre the
// sphere so it fills the round .avatar frame.
const MARBLE_OPTIONS = { topProbability: 0, scale: 1.38, translateY: -8.3 } as const;
const marbleCache = new Map<string, string>();

export function marbleSvg(seed: string): string {
  const cached = marbleCache.get(seed);
  if (cached) return cached;
  const svg = new DiceBearAvatar(MARBLES, { seed, ...MARBLE_OPTIONS })
    .toString()
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<metadata[\s\S]*?<\/metadata>/g, "");
  marbleCache.set(seed, svg);
  return svg;
}

export const Avatar = memo(function Avatar({
  name = "hn",
  size = 40,
  onClick,
  user = true,
}: {
  name?: string;
  size?: number;
  onClick?: () => void;
  /** False for non-user names (e.g. a site), which never get an uploaded photo. */
  user?: boolean;
}) {
  const photo = useAvatarVersion(user ? name : null);
  const [photoFailed, setPhotoFailed] = useState(false);
  const Tag = onClick ? "button" : "span";
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const svg = useMemo(() => {
    const prefix = `-${uid}-`;
    return marbleSvg(name)
      .replace(/id="([^"]+)"/g, `id="${prefix}$1"`)
      .replace(/url\(#([^)]+)\)/g, `url(#${prefix}$1)`)
      .replace(/href="#([^"]+)"/g, `href="#${prefix}$1"`);
  }, [name, uid]);
  return (
    <Tag
      className="avatar"
      style={{ width: size, height: size }}
      onClick={onClick}
      onPointerDown={onClick ? () => prefetchProfile(name) : undefined}
      aria-label={onClick ? `View ${name}'s profile` : undefined}
    >
      {photo && !photoFailed
        ? <img className="avatar-photo" src={mediaUrl(name, "avatar", photo)} width={size} height={size} loading="lazy" decoding="async" alt="" aria-hidden="true" onError={() => setPhotoFailed(true)} />
        : <span className="avatar-marble" aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} />}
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
        <div className="x-skeleton-row" key={n}>
          <i className="x-sk-avatar" aria-hidden="true" />
          <div className="x-sk-body">
            <div className="x-sk-meta" aria-hidden="true">
              <b className="x-sk-name" />
              <b className="x-sk-time" />
            </div>
            <div className="x-sk-lines" aria-hidden="true">
              {n % 2 ? (
                <>
                  <b className="x-sk-line" />
                  <b className="x-sk-line x-sk-line-short" />
                </>
              ) : (
                <b className="x-sk-line x-sk-line-medium" />
              )}
            </div>
            <div className="x-sk-actions" aria-hidden="true">
              <b className="x-sk-action" />
              <b className="x-sk-action x-sk-action-vote" />
              <b className="x-sk-action x-sk-action-short" />
              <b className="x-sk-action x-sk-action-short" />
            </div>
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
    <label className="setting-row">
      <span>
        <strong>{title}</strong>
        {description && <small>{description}</small>}
      </span>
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
    </label>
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
    el?.querySelector<HTMLElement>(':is(input,textarea,select,form button:not([type="button"])):not([disabled],[readonly],[type="hidden"],[tabindex="-1"],[aria-hidden="true"] *)')?.focus({ preventScroll: true });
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
    const behindDialog = () => document.querySelector("dialog[open]") && !ref.current?.closest("dialog[open]");
    const pointer = (event: PointerEvent) => {
      if (!behindDialog() && !ref.current?.contains(event.target as Node)) close();
    };
    const keyboard = (event: KeyboardEvent) => {
      if (behindDialog()) return;
      if (event.key === "Escape") {
        close(); ref.current?.querySelector<HTMLElement>("[aria-haspopup=menu], button[aria-expanded]")?.focus();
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
