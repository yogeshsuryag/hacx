"use client";

import styles from "./feed-sort.module.css";

function getSortLabel(feed: string): string | null {
  switch (feed) {
    case "show":
      return "Sort Show";
    case "ask":
      return "Sort Ask";
    case "job":
      return "Sort Jobs";
    default:
      return null;
  }
}

export function FeedSort({
  feed,
  order,
  onChange,
}: {
  feed: string;
  order: "default" | "top";
  onChange: (order: "default" | "top") => void;
}) {
  const label = getSortLabel(feed);
  if (!label) return null;

  const select = (next: "default" | "top") => {
    if (order !== next) onChange(next);
  };

  return (
    <div className={styles.row}>
      <div
        className={styles.group}
        role="group"
        aria-label={label}
        data-order={order}
      >
        <span className={styles.thumb} aria-hidden="true" />
        <button
          type="button"
          className={styles.button}
          aria-pressed={order === "default"}
          onClick={() => select("default")}
        >
          HN order
        </button>
        <button
          type="button"
          className={styles.button}
          aria-pressed={order === "top"}
          onClick={() => select("top")}
        >
          Top
        </button>
      </div>
    </div>
  );
}
