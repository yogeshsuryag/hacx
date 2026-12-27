"use client";
import { type ReactNode, type Ref, type PointerEvent as ReactPointerEvent } from "react";
import { Bookmark, MessageCircle, MoreVertical, Share, UserPlus } from "lucide-react";
import { plain, type Item } from "@/lib/hn";
import { useApp } from "@/components/app-context";
import { Avatar } from "@/components/common";
import { VoteButton } from "./vote-button";

/** X Follow pill: white, person-plus icon; "Following" once followed. */
export function FollowPill({ name }: { name: string }) {
  const { saved, follow } = useApp();
  const on = saved.some(s => s.kind === "follow" && s.target === name);
  return <button className={`x-follow${on ? " is-on" : ""}`} aria-pressed={on} aria-label={on ? `Unfollow ${name}` : `Follow ${name}`} onClick={() => follow(name)}>
    {!on && <UserPlus size={17} strokeWidth={2.25} aria-hidden="true" />}{on ? "Following" : "Follow"}
  </button>;
}

function BarButton({ label, onClick, children, active }: { label: string; onClick: () => void; children: ReactNode; active?: boolean }) {
  return <button className={`article-bar-button${active ? " is-active" : ""}`} aria-label={label} aria-pressed={active} onClick={onClick}>{children}</button>;
}

export function ArticleBar({
  id,
  item,
  onOpenPost,
  sourceUrl,
  collapsed,
  barRef,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
}: {
  id: number;
  item?: Item;
  onOpenPost: () => void;
  sourceUrl?: string;
  collapsed?: boolean;
  barRef?: Ref<HTMLElement | null>;
  onPointerDown?: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerMove?: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp?: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerCancel?: (event: ReactPointerEvent<HTMLElement>) => void;
}) {
  const { saved, bookmark, vote, votes, notice } = useApp();
  const isSaved = saved.some(s => s.kind === "bookmark" && s.target === String(id));
  const liked = !!votes[id]?.liked;
  const score = votes[id]?.score ?? item?.score ?? 0;
  const share = async () => {
    const url = sourceUrl || item?.url || `https://news.ycombinator.com/item?id=${id}`;
    try {
      if (navigator.share) await navigator.share({ title: item?.title, url });
      else { await navigator.clipboard.writeText(url); notice("Link copied"); }
    } catch { /* A dismissed share sheet is not an error. */ }
  };
  const by = item?.by || "";
  const original = sourceUrl || item?.url || `https://news.ycombinator.com/item?id=${id}`;
  const title = item?.title ? plain(item.title) : "";
  return <nav className="article-bar" aria-label="Article actions" ref={barRef}
    data-collapsed={collapsed || undefined}
    onPointerDown={onPointerDown}
    onPointerMove={onPointerMove}
    onPointerUp={onPointerUp}
    onPointerCancel={onPointerCancel}>
    <button className="article-bar-handle" aria-label="Open post" onClick={onOpenPost}><span /></button>
    <div className="article-bar-author">
      <Avatar name={by || "hn"} size={48} />
      <span className="article-byline-text"><strong>{by}</strong><span>{by && `@${by}`}</span></span>
      {by && <FollowPill name={by} />}
      <a className="article-bar-more" href={original} target="_blank" rel="noopener noreferrer" aria-label="Open original"><MoreVertical size={18} /></a>
    </div>
    {title ? <p className="article-bar-title">{title}</p> : null}
    <div className="article-bar-actions">
    <BarButton label="Replies" onClick={onOpenPost}><MessageCircle size={19} /><span>{item?.descendants ?? 0}</span></BarButton>
    <VoteButton liked={liked} disabled={!item} size={20} className="article-bar-button" onVote={() => item ? vote(item, liked) : Promise.resolve(false)}><span>{score}</span></VoteButton>
    <BarButton label={isSaved ? "Remove bookmark" : "Bookmark"} active={isSaved} onClick={() => { if (item) bookmark(item); }}><Bookmark size={19} /></BarButton>
    <BarButton label="Share" onClick={() => void share()}><Share size={19} /></BarButton>
    </div>
  </nav>;
}
