"use client";
import { useEffect, useRef, useState, type RefObject } from "react";
import { Copy, Globe, MoreVertical, RotateCw, X } from "lucide-react";
import { useApp } from "@/components/app-context";

export function BrowserIsland({
  domain,
  url,
  collapsed,
  hidden,
  onClose,
  onReload,
  closeRef,
}: {
  domain: string;
  url: string;
  collapsed?: boolean;
  hidden?: boolean;
  onClose: () => void;
  onReload: () => void;
  closeRef?: RefObject<HTMLButtonElement | null>;
}) {
  const { notice } = useApp();
  const [menu, setMenu] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const onPointer = (event: PointerEvent) => {
      if (wrap.current && !wrap.current.contains(event.target as Node)) setMenu(false);
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setMenu(false); };
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      notice("Link copied");
    } catch { /* clipboard may be blocked */ }
    setMenu(false);
  };

  return (
    <div className={`browser-island${hidden ? " is-hidden" : ""}`} data-collapsed={collapsed || undefined}>
      <button ref={closeRef} className="browser-island-close" aria-label="Close browser" onClick={onClose}>
        <X size={20} strokeWidth={2.4} />
      </button>
      <div className="browser-island-center" ref={wrap}>
        <button
          type="button"
          className="browser-island-pill"
          aria-label={`${domain || "Page"} menu`}
          aria-haspopup="menu"
          aria-expanded={menu}
          onClick={() => setMenu(open => !open)}
        >
          <span className="browser-island-domain">{domain || "hacx"}</span>
          <MoreVertical size={16} strokeWidth={2.2} aria-hidden="true" />
        </button>
        {menu && (
          <div className="browser-island-menu" role="menu">
            <a role="menuitem" href={url} target="_blank" rel="noopener noreferrer" onClick={() => setMenu(false)}>
              <Globe size={18} />Open in browser
            </a>
            <button type="button" role="menuitem" onClick={() => void copy()}>
              <Copy size={18} />Copy link
            </button>
          </div>
        )}
      </div>
      <button className="browser-island-reload" aria-label="Reload page" onClick={onReload}>
        <RotateCw size={18} strokeWidth={2.4} />
      </button>
    </div>
  );
}
