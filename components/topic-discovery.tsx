"use client";

import React, { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Check, Hash, Plus, X } from "lucide-react";
import { topics } from "@/lib/hn";
import { MenuPopover, useMenuSheet } from "@/components/stories";
import "./topic-discovery.css";

export type TopicDiscoveryProps = {
  /** Currently selected Explore tab label (e.g. "For you", "AI & ML"). */
  activeTab: string;
  /** Currently followed topic names (from prefs.interests). */
  followed: string[];
  /** Switch Explore to the selected topic tab. */
  onSelectTopic: (topic: string) => void;
  /** Toggle follow state for a topic (updates prefs.interests). */
  onToggleFollow: (topic: string) => void;
  /** False while Explore is hidden inside ScreenCache; closes any open sheet cleanly. */
  active?: boolean;
  /** Optional list of topics to display; defaults to `topics` from @/lib/hn. */
  items?: readonly string[];
};

export type TopicFollowToggleProps = {
  topic: string;
  followed: boolean;
  onToggle: (topic: string) => void;
};

/** Compact inline follow toggle for an active Explore topic tab (44px tap target). */
export function TopicFollowToggle({ topic, followed, onToggle }: TopicFollowToggleProps) {
  return (
    <div className="topic-discovery-inline">
      <button
        type="button"
        className="topic-discovery-follow"
        aria-pressed={followed}
        onClick={() => onToggle(topic)}
      >
        <span className="topic-discovery-pill">
          {followed ? <Check size={14} aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />}
          <span>{followed ? "Following" : "Follow"} {topic}</span>
        </span>
      </button>
    </div>
  );
}

/**
 * Compact topic discovery trigger and accessible picker dialog for Explore.
 * Renders a bottom sheet on phones and an anchored popover on desktop via MenuPopover.
 */
export function TopicDiscovery({
  activeTab,
  followed,
  onSelectTopic,
  onToggleFollow,
  active = true,
  items = topics,
}: TopicDiscoveryProps) {
  const [open, setOpen] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const hadOpenRef = useRef(false);
  const sheet = useMenuSheet(open, setOpen);
  const dialogId = useId();

  const followedSet = new Set(followed);
  const followedCount = items.reduce((count, topic) => count + (followedSet.has(topic) ? 1 : 0), 0);

  useEffect(() => {
    if (!active && open) {
      hadOpenRef.current = false;
      setOpen(false);
    }
  }, [active, open]);

  useEffect(() => {
    if (open) {
      hadOpenRef.current = true;
      closeRef.current?.focus({ preventScroll: true });
    } else if (hadOpenRef.current) {
      hadOpenRef.current = false;
      if (active) triggerRef.current?.focus({ preventScroll: true });
    }
  }, [open, active]);

  const measureAnchor = () => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) {
      setAnchor(null);
      return;
    }
    const top = Math.min(Math.max(16, Math.round(rect.bottom + 6)), Math.max(16, window.innerHeight - 160));
    const right = Math.min(Math.max(16, Math.round(window.innerWidth - rect.right)), Math.max(16, window.innerWidth - 336));
    setAnchor({ top, right });
  };

  useLayoutEffect(() => {
    if (!open || !anchor) return;
    const host = innerRef.current?.closest<HTMLElement>(".topic-discovery-sheet");
    if (!host) return;
    host.style.setProperty("--topic-sheet-top", `${anchor.top}px`);
    host.style.setProperty("--topic-sheet-right", `${anchor.right}px`);
  }, [open, anchor]);

  useEffect(() => {
    if (!open) return;
    const onResize = () => measureAnchor();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [open]);

  const toggleOpen = () => {
    if (open) {
      sheet.close();
      return;
    }
    measureAnchor();
    setAnnouncement("");
    sheet.show();
  };

  const handleBrowse = (topic: string) => {
    onSelectTopic(topic);
    sheet.close();
  };

  const handleFollow = (topic: string) => {
    const nextFollowed = !followedSet.has(topic);
    onToggleFollow(topic);
    setAnnouncement(nextFollowed ? `Following ${topic}` : `Unfollowed ${topic}`);
  };

  const handleListKeyDown = (event: React.KeyboardEvent<HTMLUListElement>) => {
    const target = event.target as HTMLElement;
    const rows = Array.from(event.currentTarget.querySelectorAll<HTMLLIElement>("li"));
    const row = target.closest("li");
    const index = row ? rows.indexOf(row) : -1;
    if (index < 0) return;
    const isFollow = target.classList.contains("topic-discovery-follow");
    const selector = isFollow ? ".topic-discovery-follow" : ".topic-discovery-browse";
    let nextIndex = -1;
    if (event.key === "ArrowDown") nextIndex = (index + 1) % rows.length;
    else if (event.key === "ArrowUp") nextIndex = (index - 1 + rows.length) % rows.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = rows.length - 1;
    if (nextIndex < 0) return;
    event.preventDefault();
    const targetSelector = event.key === "Home" || event.key === "End" ? ".topic-discovery-browse" : selector;
    rows[nextIndex]?.querySelector<HTMLButtonElement>(targetSelector)?.focus({ preventScroll: true });
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="topic-discovery-trigger"
        aria-label={followedCount > 0 ? `Topics, ${followedCount} following` : "Topics"}
        aria-haspopup="dialog"
        aria-expanded={open && !sheet.closing}
        aria-controls={open ? dialogId : undefined}
        onClick={toggleOpen}
      >
        <Hash size={19} aria-hidden="true" />
        {followedCount > 0 && <span className="topic-discovery-dot" aria-hidden="true" />}
      </button>
      {open && (
        <MenuPopover
          close={sheet.close}
          closing={sheet.closing}
          role="dialog"
          modal
          label="Topics"
          className="topic-discovery-sheet"
        >
          <div ref={innerRef} id={dialogId} className="topic-discovery-sheet-inner">
            <div className="topic-discovery-heading">
              <div className="topic-discovery-title-group">
                <strong>Topics</strong>
                {followedCount > 0 && (
                  <span className="topic-discovery-count">{followedCount} following</span>
                )}
              </div>
              <button
                ref={closeRef}
                type="button"
                className="topic-discovery-close"
                aria-label="Close topics"
                onClick={sheet.close}
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            <ul className="topic-discovery-list" onKeyDown={handleListKeyDown}>
              {items.map((topic) => {
                const isActive = activeTab === topic;
                const isFollowed = followedSet.has(topic);
                return (
                  <li key={topic} className="topic-discovery-row">
                    <button
                      type="button"
                      className="topic-discovery-browse"
                      aria-current={isActive ? "true" : undefined}
                      onClick={() => handleBrowse(topic)}
                    >
                      <Hash size={17} aria-hidden="true" />
                      <span>{topic}</span>
                    </button>
                    <button
                      type="button"
                      className="topic-discovery-follow"
                      aria-pressed={isFollowed}
                      aria-label={`${isFollowed ? "Following" : "Follow"} ${topic}`}
                      onClick={() => handleFollow(topic)}
                    >
                      <span className="topic-discovery-pill">
                        {isFollowed ? <Check size={14} aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />}
                        <span>{isFollowed ? "Following" : "Follow"}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <span className="topic-discovery-sr" aria-live="polite" aria-atomic="true">
              {announcement}
            </span>
          </div>
        </MenuPopover>
      )}
    </>
  );
}
