"use client";

import { useCallback, useSyncExternalStore } from "react";
import { canToggleSectionSort, isFixedTopSection, type SectionOrder, type TopSortableSection } from "@/lib/top-feed";
import { labelForHomeTab } from "@/lib/home-tabs";

import styles from "./feed-sort.module.css";

const orderChanged = "hacx-section-order";
const unsaved = new Map<string, SectionOrder>();

// A null server snapshot avoids starting the wrong sort before hydration.
export function useSectionOrder(feed: string) {
  const fixedTop = isFixedTopSection(feed);
  const key = canToggleSectionSort(feed) ? `hacx-feed-sort-${feed}` : "";
  const subscribe = useCallback((notify: () => void) => {
    if (!key) return () => {};
    const onStorage = (event: StorageEvent) => {
      if (event.key !== key && event.key !== null) return;
      unsaved.delete(key);
      notify();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(orderChanged, notify);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(orderChanged, notify);
    };
  }, [key]);
  const order = useSyncExternalStore(subscribe, (): SectionOrder => {
    if (fixedTop) return "top";
    if (!key) return "default";
    const fallback = unsaved.get(key);
    if (fallback) return fallback;
    try { return localStorage.getItem(key) === "top" ? "top" : "default"; }
    catch { return "default"; }
  }, () => (fixedTop ? "top" : null));
  const changeOrder = (next: SectionOrder) => {
    if (!key || next === order) return;
    try {
      localStorage.setItem(key, next);
      unsaved.delete(key);
    } catch {
      unsaved.set(key, next);
    }
    window.dispatchEvent(new Event(orderChanged));
  };
  return [order, changeOrder] as const;
}

export function FeedSort({ feed, order, onChange, hasInterests, busy }: {
  feed: TopSortableSection;
  order: SectionOrder;
  onChange: (order: SectionOrder) => void;
  hasInterests: boolean;
  busy: boolean;
}) {
  const jobs = feed === "job";
  const hint = hasInterests ? "Your topics first" : "Newest first";
  return (
    <div className={styles.row}>
      <span className={styles.status} role="status">
        {busy ? <>
          <span className="hacx-feed-spinner" aria-hidden="true" />
          <span className="sr-only">Loading {order === "top" ? "Top" : "HN order"}</span>
        </> : jobs && order === "top" ? hint : null}
      </span>
      <div className={styles.group} role="group" aria-label={`Sort ${labelForHomeTab(feed)}`} data-order={order}>
        <span className={styles.thumb} aria-hidden="true" />
        <button type="button" className={styles.button} aria-pressed={order === "default"} onClick={() => onChange("default")}>
          HN order
        </button>
        <button
          type="button"
          className={styles.button}
          aria-pressed={order === "top"}
          title={jobs ? hint : "Most points, then newest"}
          onClick={() => onChange("top")}
        >
          Top
        </button>
      </div>
    </div>
  );
}
