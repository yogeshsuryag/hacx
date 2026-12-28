"use client";

import { useCallback, useId, useMemo, useState, type MouseEvent } from "react";
import { ChevronDown, ChevronUp, ExternalLink, X } from "lucide-react";
import { buildCatchUp, type CatchUpEntry } from "@/lib/catch-up";
import type { Item } from "@/lib/hn";
import { viewURL } from "@/lib/navigation";
import { useApp } from "@/components/app-context";
import { Timestamp } from "@/components/time";
import { useCatchUp } from "@/hooks/use-catch-up";
import "./catch-up.css";

export type CatchUpProps = {
  items: readonly Item[];
  since: number;
  limit?: number;
  defaultOpen?: boolean;
  onOpenStory?: (id: number) => void;
  onOpenAuthor?: (username: string) => void;
  onDismiss?: () => void;
};

export type CatchUpFeedProps = {
  items: readonly Item[];
  active: boolean;
  owner?: string;
};

const isPlainClick = (e: MouseEvent) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

export function CatchUpFeed({ items, active, owner }: CatchUpFeedProps) {
  const { nav } = useApp();
  const { since, dismiss, ownerKey } = useCatchUp({ items, active, owner });
  const openStory = useCallback((id: number) => nav({ screen: "post", id }), [nav]);
  const openAuthor = useCallback((name: string) => nav({ screen: "profile", name }), [nav]);
  if (since === null) return null;
  return (
    <CatchUp
      key={`${ownerKey}:${since}`}
      items={items}
      since={since}
      defaultOpen={false}
      onOpenStory={openStory}
      onOpenAuthor={openAuthor}
      onDismiss={dismiss}
    />
  );
}

export function CatchUp({ items, since, limit = 5, defaultOpen = true, onOpenStory, onOpenAuthor, onDismiss }: CatchUpProps) {
  const uid = useId();
  const listId = `${uid}-list`;
  const [open, setOpen] = useState(defaultOpen);
  const [showAll, setShowAll] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const summary = useMemo(() => buildCatchUp(items, { since, limit }), [items, since, limit]);
  if (summary.totalItems === 0) return null;

  const visible = showAll ? summary.allGroups : summary.groups;
  const navHandler = <T,>(fn: ((arg: T) => void) | undefined, arg: T) => (e: MouseEvent<HTMLAnchorElement>) => {
    if (!fn || !isPlainClick(e)) return;
    e.preventDefault();
    fn(arg);
  };
  const meta = (entry: CatchUpEntry) => (
    <div className="catch-up-meta">
      {entry.by && (
        <a className="catch-up-author" href={viewURL({ screen: "profile", name: entry.by })} onClick={navHandler(onOpenAuthor, entry.by)}>
          {entry.by}
        </a>
      )}
      <Timestamp time={entry.time} />
      <span>{entry.score} pts</span>
      <span>{entry.comments} {entry.comments === 1 ? "comment" : "comments"}</span>
    </div>
  );

  return (
    <section className="catch-up" aria-label="Catch up since last visit">
      <div className="catch-up-head">
        <button type="button" className="catch-up-toggle" aria-expanded={open} aria-controls={open ? listId : undefined} onClick={() => setOpen((v) => !v)}>
          <span className="catch-up-heading">
            <strong>Catch up</strong>
            <span className="catch-up-summary">
              {summary.since > 0 && <>since <Timestamp time={summary.since} /> · </>}
              {summary.totalItems} new
              {summary.duplicateCount > 0 && ` · ${summary.duplicateCount} grouped`}
            </span>
          </span>
          {open ? <ChevronUp size={18} aria-hidden="true" /> : <ChevronDown size={18} aria-hidden="true" />}
        </button>
        {onDismiss && (
          <button type="button" className="catch-up-dismiss" aria-label="Dismiss catch up" onClick={onDismiss}>
            <X size={18} aria-hidden="true" />
          </button>
        )}
      </div>
      {open && (
        <div id={listId}>
          <ol className="catch-up-list">
            {visible.map((group) => {
              const { primary } = group;
              const isExpanded = Boolean(expanded[group.key]);
              const panelId = `${uid}-${primary.id}`;
              return (
                <li key={group.key} className="catch-up-item">
                  <a className="catch-up-title" href={primary.discussionHref} onClick={navHandler(onOpenStory, primary.id)}>{primary.title}</a>
                  {meta(primary)}
                  {((primary.url && primary.domain) || group.items.length > 1) && (
                    <div className="catch-up-links">
                      {primary.url && primary.domain && (
                        <a className="catch-up-source" href={primary.url} target="_blank" rel="noopener noreferrer" title={primary.url} aria-label={`${primary.domain} (opens in new tab)`}>
                          <ExternalLink size={14} aria-hidden="true" /><span>{primary.domain}</span>
                        </a>
                      )}
                      {group.items.length > 1 && (
                        <button type="button" className="catch-up-dup-toggle" aria-expanded={isExpanded} aria-controls={isExpanded ? panelId : undefined} onClick={() => setExpanded((prev) => ({ ...prev, [group.key]: !prev[group.key] }))}>
                          {group.items.length} discussions
                          {isExpanded ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
                        </button>
                      )}
                    </div>
                  )}
                  {group.items.length > 1 && isExpanded && (
                    <ul id={panelId} className="catch-up-dups">
                      {group.items.map((entry) => (
                        <li key={entry.id}>
                          <a className="catch-up-dup-title" href={entry.discussionHref} onClick={navHandler(onOpenStory, entry.id)}>{entry.title}</a>
                          {meta(entry)}
                          {entry.url && entry.domain && entry.url !== primary.url && (
                            <a className="catch-up-source" href={entry.url} target="_blank" rel="noopener noreferrer" title={entry.url} aria-label={`${entry.domain} (opens in new tab)`}>
                              <ExternalLink size={13} aria-hidden="true" /><span>{entry.domain}</span>
                            </a>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ol>
          {summary.allGroups.length > summary.groups.length && (
            <button type="button" className="catch-up-more" aria-expanded={showAll} aria-controls={listId} onClick={() => setShowAll((v) => !v)}>
              {showAll ? "Show fewer" : `Show all ${summary.allGroups.length}`}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
