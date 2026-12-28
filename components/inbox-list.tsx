"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ChevronRight, Search, X } from "lucide-react";
import { Avatar } from "@/components/common";
import type { Connection } from "@/lib/connections";
import "./inbox-list.css";

type Props = { rows: readonly Connection[]; open: (peer: string) => void };
type Filter = "all" | "requests" | "accepted";
const filters: readonly { id: Filter; label: string }[] = [
  { id: "all", label: "All" }, { id: "requests", label: "Requests" }, { id: "accepted", label: "Accepted" },
];
const stateText = { received: "Incoming request", sent: "Sent request", connected: "Direct message" } as const;
const byRecent = (a: Connection, b: Connection) => b.updated - a.updated || a.id.localeCompare(b.id);
const previewOf = (row: Connection) => (row.state === "connected" ? row.lastText || row.intro : row.intro).replace(/\s+/g, " ").trim();

function formatStamp(ts: number, now: number) {
  const date = new Date(ts), ref = new Date(now);
  const sameDay = date.getFullYear() === ref.getFullYear() && date.getMonth() === ref.getMonth() && date.getDate() === ref.getDate();
  const short = sameDay
    ? date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
    : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: date.getFullYear() !== ref.getFullYear() ? "numeric" : undefined });
  const full = date.toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  return { short, full, iso: date.toISOString() };
}

export function InboxList({ rows, open }: Props) {
  const uid = useId(), inputRef = useRef<HTMLInputElement>(null), listRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState(""), [filter, setFilter] = useState<Filter>("all"), [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const showTools = rows.length >= 6;
  const activeFilter: Filter = showTools ? filter : "all";
  const needle = showTools ? query.trim().replace(/^@/, "").toLowerCase() : "";
  const { groups, total, requestCount } = useMemo(() => {
    let reqs = 0;
    const received: Connection[] = [], connected: Connection[] = [], sent: Connection[] = [];
    for (const row of rows) {
      if (row.state !== "connected") reqs++;
      if ((activeFilter === "requests" && row.state === "connected") || (activeFilter === "accepted" && row.state !== "connected")) continue;
      if (needle && !row.peer.toLowerCase().includes(needle) && !previewOf(row).toLowerCase().includes(needle)) continue;
      (row.state === "received" ? received : row.state === "connected" ? connected : sent).push(row);
    }
    received.sort(byRecent); connected.sort(byRecent); sent.sort(byRecent);
    const list = [
      { key: "received", label: "Requests", items: received },
      { key: "connected", label: "Messages", items: connected },
      { key: "sent", label: "Sent", items: sent },
    ].filter(g => g.items.length > 0);
    return { groups: list, total: received.length + connected.length + sent.length, requestCount: reqs };
  }, [rows, activeFilter, needle]);

  if (!rows.length) return null;
  const onListKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey || !(e.target instanceof HTMLButtonElement) || !e.target.classList.contains("find-mail")) return;
    const items = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>("button.find-mail") ?? []);
    const i = items.indexOf(e.target);
    const next = i < 0 ? undefined : ({ ArrowDown: Math.min(i + 1, items.length - 1), ArrowUp: Math.max(i - 1, 0), Home: 0, End: items.length - 1 } as Record<string, number>)[e.key];
    if (next === undefined) return;
    e.preventDefault(); items[next]?.focus();
  };

  return <div className="inbox-list" ref={listRef} onKeyDown={onListKeyDown}>
    {showTools && <div className="inbox-tools">
      <div className="inbox-search">
        <Search size={15} aria-hidden="true" />
        <input ref={inputRef} type="search" value={query} placeholder="Filter handle or message"
          aria-label="Filter inbox by handle or message" maxLength={100}
          autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={e => { if (e.key === "Escape" && query) { e.stopPropagation(); setQuery(""); } }} />
        {query && <button type="button" aria-label="Clear inbox filter" onClick={() => { setQuery(""); inputRef.current?.focus(); }}><X size={15} /></button>}
      </div>
      <div className="inbox-filters" role="group" aria-label="Filter conversations">
        {filters.map(({ id, label }) => <button key={id} type="button" aria-pressed={activeFilter === id} onClick={() => setFilter(id)}>
          {label}{id === "requests" && requestCount > 0 && <span className="inbox-count">{requestCount}</span>}
        </button>)}
      </div>
    </div>}
    {groups.map(group => {
      const heading = groups.length > 1 || group.key === "received", headingId = `${uid}-${group.key}`;
      return <section key={group.key} className="inbox-group" aria-labelledby={heading ? headingId : undefined} aria-label={heading ? undefined : group.label}>
        {heading && <h2 id={headingId} className="inbox-section">{group.label} <span>{group.items.length}</span></h2>}
        {group.items.map(row => {
          const stamp = formatStamp(row.updated, now), preview = previewOf(row);
          const name = `@${row.peer}, ${stateText[row.state]}${row.unread ? ", unread" : ""}, ${stamp.full}`;
          return <button key={row.id} type="button" className="find-mail" data-state={row.state}
            data-unread={row.unread || undefined} aria-label={name} onClick={() => open(row.peer)}>
            <Avatar name={row.peer} size={42} />
            <span className="inbox-body">
              <span className="inbox-meta">
                <strong>@{row.peer}</strong>
                {row.state !== "connected" && <em>{row.state === "received" ? "Request" : "Sent"}</em>}
                <time dateTime={stamp.iso} title={stamp.full}>{stamp.short}</time>
              </span>
              <span className="inbox-preview">{preview}</span>
            </span>
            <span className="inbox-end" aria-hidden="true">{row.unread ? <i className="find-dot" /> : <ChevronRight size={15} />}</span>
          </button>;
        })}
      </section>;
    })}
    {showTools && !total && <div className="inbox-empty" role="status">
      <span>No matching conversations</span>
      <button type="button" onClick={() => { setQuery(""); setFilter("all"); inputRef.current?.focus(); }}>Clear</button>
    </div>}
  </div>;
}
