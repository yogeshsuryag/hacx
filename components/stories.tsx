"use client";
import { HacxName } from "@/components/hacx-name";
import { AuthorActions } from "./author-actions";
import { DetailTime, Timestamp } from "./time";
import { SourcePreview } from "./source-preview";
import { VoteButton } from "./vote-button";
import { useState, useEffect, useLayoutEffect, useRef, useCallback, type ReactNode, type PointerEvent as ReactPointerEvent, type MouseEvent as ReactMouseEvent } from "react";
import { createPortal } from "react-dom";
import {
  Bookmark,
  BookOpen,
  MoreHorizontal,
  ArrowUpRight,
  MessageCircle,
  Repeat2,
  Share2,
  Check,
  ExternalLink,
  Link2,
  Trash2,
  LoaderCircle,
  EyeOff,
  CircleHelp,
  VolumeX,
  ThumbsUp,
} from "lucide-react";
import { type Item, type ThreadNode, type ThreadTree, type ItemResponse, type ChildrenResponse, plain, safeUrl, domain } from "@/lib/hn";
import { trackSignal, undoNotInterestedSignal } from "@/lib/foryou/client";
import { useForYouDwell } from "@/hooks/use-foryou-signals";
import { collapseOut } from "@/lib/motion";
import { HacxPost, api, prefetchDiscussion, read, displayedItem, type Saved } from "@/lib/client";
import { useApp } from "@/components/app-context";
import "./recommendations.css";
import { Avatar, Dialog, Rich, useDismissMenu } from "@/components/common";
import { mergeRetainedItems, remainingIds } from "@/lib/retained-items";
import { runOwnedVoteOperation, type VoteSession } from "@/lib/vote-operation";
import { getDiscussionUI, setCommentCollapsed } from "@/lib/screen-cache";
import { viewURL } from "@/lib/client";

const seenStories = new Map<number, Item>();
export function rememberedStory(id: number) {
  return seenStories.get(id);
}

type SavedIndex = {
  bookmarked: Set<string>;
  hidden: Set<string>;
  read: Set<string>;
  followed: string[];
  followedSet: Set<string>;
};
const savedIndexes = new WeakMap<readonly Saved[], SavedIndex>();
export function savedLookup(saved: readonly Saved[]): SavedIndex {
  const cached = savedIndexes.get(saved);
  if (cached) return cached;
  const bookmarked = new Set<string>();
  const hidden = new Set<string>();
  const read = new Set<string>();
  const followed: string[] = [];
  const followedSet = new Set<string>();
  for (const entry of saved) {
    if (entry.kind === "bookmark") bookmarked.add(entry.target);
    else if (entry.kind === "hidden") hidden.add(entry.target);
    else if (entry.kind === "read") read.add(entry.target);
    else if (entry.kind === "follow" && !followedSet.has(entry.target)) {
      followedSet.add(entry.target);
      followed.push(entry.target);
    }
  }
  const index = { bookmarked, hidden, read, followed, followedSet };
  savedIndexes.set(saved, index);
  return index;
}

export function MenuPopover({ close, closing, children, role = "menu", label, className, modal }: {
  close: () => void;
  closing?: boolean;
  children: ReactNode;
  role?: string;
  label?: string;
  className?: string;
  modal?: boolean;
}) {
  // Portalled to the body so the mobile bottom sheet is positioned against the
  // viewport, not against a post cell with paint containment. `closing` keeps
  // the sheet mounted for its 180ms --ease-in exit before the owner unmounts it.
  const sheetRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; y: number; t: number; dy: number; moved: boolean; h: number; samples: { y: number; t: number }[] } | null>(null);
  const swallowClick = useRef(false);
  // className is owned by React, so the drag-dismiss flag must be rendered
  // with the closing classes rather than added with classList.add.
  const [flung, setFlung] = useState(false);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    swallowClick.current = false;
    if (closing || !window.matchMedia("(max-width: 600px)").matches) return;
    const sheet = sheetRef.current;
    if (!sheet) return;
    drag.current = { id: event.pointerId, y: event.clientY, t: event.timeStamp, dy: 0, moved: false, h: sheet.offsetHeight, samples: [{ y: event.clientY, t: event.timeStamp }] };
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    const sheet = sheetRef.current;
    if (!state || state.id !== event.pointerId || !sheet) return;
    // Keep only the last ~100ms of moves so a held finger cannot carry a stale
    // fling into the release.
    state.samples.push({ y: event.clientY, t: event.timeStamp });
    while (state.samples.length > 1 && event.timeStamp - state.samples[0].t > 100) state.samples.shift();
    const raw = event.clientY - state.y;
    const dy = raw >= 0 ? raw : Math.max(-24, raw * 0.2);
    state.dy = dy;
    if (Math.abs(raw) > 4) {
      if (!state.moved) {
        state.moved = true;
        // Capture only once this is a real drag: capturing on pointerdown
        // retargets the tap's click and would break the menu items.
        sheet.setPointerCapture(event.pointerId);
      }
      sheet.classList.add("is-dragging");
      sheet.style.transform = `translateY(${dy}px)`;
      if (backdropRef.current) backdropRef.current.style.opacity = String(1 - Math.min(1, Math.max(0, dy) / state.h));
    }
  };
  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state || state.id !== event.pointerId) return;
    drag.current = null;
    const sheet = sheetRef.current;
    const backdrop = backdropRef.current;
    const samples = state.samples;
    const last = samples[samples.length - 1];
    const v = samples.length >= 2
      ? (last.y - samples[0].y) / Math.max(1, last.t - samples[0].t)
      : state.dy / Math.max(1, event.timeStamp - state.t);
    if (state.moved) swallowClick.current = true;
    if (state.dy > 0 && (state.dy > state.h * 0.25 || v > 0.11)) {
      // Start both exits where the finger left them: the sheet at its dragged
      // offset and the dim at its current opacity, with the flick's speed.
      const dim = backdrop ? Number(backdrop.style.opacity || "1") : 1;
      backdrop?.style.setProperty("--backdrop-from", String(dim));
      const duration = state.h > 0 ? Math.max(120, Math.round(180 * (1 - state.dy / state.h))) : 180;
      if (sheet) sheet.style.animationDuration = `${duration}ms`;
      if (backdrop) backdrop.style.animationDuration = `${duration}ms`;
      setFlung(true);
      sheet?.style.setProperty("--sheet-from", `${state.dy}px`);
      if (sheet) { sheet.style.transform = ""; sheet.classList.remove("is-dragging"); }
      if (backdrop) backdrop.style.opacity = "";
      close();
    } else {
      if (sheet) { sheet.classList.remove("is-dragging"); sheet.style.transform = ""; }
      if (backdrop) backdrop.style.opacity = "";
    }
  };
  const onClickCapture = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!swallowClick.current) return;
    swallowClick.current = false;
    event.preventDefault();
    event.stopPropagation();
  };

  return createPortal(<div onPointerDown={event => event.stopPropagation()}>
    <div ref={backdropRef} className={`menu-sheet-backdrop${closing ? " is-closing" : ""}${flung ? " is-flung" : ""}`} aria-hidden="true" onClick={close} />
    <div
      ref={sheetRef}
      className={`popover menu-sheet${className ? ` ${className}` : ""}${closing ? " is-closing" : ""}${flung ? " is-flung" : ""}`}
      role={role}
      aria-label={label}
      aria-modal={modal ? "true" : undefined}
      onKeyDown={(event) => { if (event.key === "Escape") close(); }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onClickCapture={onClickCapture}
    >{children}</div>
  </div>, document.body);
}

/* Keeps a bottom-sheet menu mounted for its 180ms --ease-in exit. All dismiss
   paths (backdrop, Escape, item activation) go through the same close(). */
export function useMenuSheet(open: boolean, setOpen: (value: boolean) => void) {
  const [closing, setClosing] = useState(false);
  // Owners focus() the trigger when a sheet closes. Remember whether the
  // dismissal came from a pointer so that return focus can opt out of the
  // focus ring; keyboard dismissal still gets one. React passes the MouseEvent
  // when close is used directly as onClick; pointer clicks have detail > 0
  // while keyboard-activated clicks have detail 0.
  const pointerClosed = useRef(false);
  const close = useCallback((source?: unknown) => {
    if (source === true || (typeof source === "object" && source !== null && "detail" in source && (source as { detail: number }).detail > 0)) {
      pointerClosed.current = true;
    }
    if (closing) return;
    setClosing(true);
    window.setTimeout(() => { setOpen(false); setClosing(false); }, 180);
  }, [closing, setOpen]);
  const toggle = useCallback(() => {
    if (open) close();
    else { setClosing(false); setOpen(true); }
  }, [open, close, setOpen]);
  const show = useCallback(() => { setClosing(false); setOpen(true); }, [setOpen]);
  return { closing, close, pointerClosed, toggle, show };
}

function PopIcon({ on, children }: { on: boolean; children: ReactNode }) {
  const [pop, setPop] = useState(false);
  const wasOn = useRef(on);
  useEffect(() => {
    if (on && !wasOn.current) setPop(true);
    wasOn.current = on;
  }, [on]);
  return <span className="pop-icon" data-pop={pop || undefined}
    onAnimationEnd={event => { if (event.target === event.currentTarget) setPop(false); }}>
    {children}
  </span>;
}

/* Count roll: only a genuine value change triggers the 200ms translate/opacity
   roll; the initial render never animates. */
function CountRoll({ value }: { value: number }) {
  const [shown, setShown] = useState(value);
  const [previous, setPrevious] = useState<number | null>(null);
  const last = useRef(value);
  useEffect(() => {
    if (last.current === value) return;
    const old = last.current;
    last.current = value;
    setPrevious(old);
    setShown(value);
    // Keyed only on `value`, so the state updates above cannot clear this timer.
    const timer = window.setTimeout(() => setPrevious(null), 200);
    return () => window.clearTimeout(timer);
  }, [value]);
  return (
    <span className="count-roll" data-rolling={previous !== null || undefined}>
      <span className="count-roll-current">{shown || ""}</span>
      {previous !== null && <span className="count-roll-prev" aria-hidden="true">{previous || ""}</span>}
    </span>
  );
}

export function Story({
  item: original,
  detail = false,
  reason,
  muteSource,
  trackDwell = false,
}: {
  item: Item;
  detail?: boolean;
  reason?: string;
  muteSource?: (url: string) => void;
  trackDwell?: boolean;
}) {
  const { nav, saved, bookmark, vote, compose, notice, votes, itemUpdates } = useApp();
  const item = displayedItem(original, itemUpdates[original.id]);
  const liked = votes[item.id]?.liked || false;
  const [more, setMore] = useState(false);
  const [explaining, setExplaining] = useState(false);
  const menu = useMenuSheet(more, setMore);
  const menuRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  useForYouDwell(cardRef, item, trackDwell && !detail);
  useDismissMenu(more, menu.close, menuRef);
  const isSaved = savedLookup(saved).bookmarked.has(String(item.id));
  const open = () => {
    trackSignal(item, "open_post");
    nav({ screen: "post", id: item.id });
  };
  const openReader = () => nav({ screen: "reader", id: item.id });
  const url = safeUrl(item.url);
  const prefetch = () => {
    prefetchDiscussion(item.id);
  };
  const avatar = (
    <Avatar
      name={item.by}
      onClick={() => nav({ screen: "profile", name: item.by })}
    />
  );
  async function like() {
    const succeeded = await vote(item, liked);
    if (succeeded && !liked) trackSignal(item, "upvote");
    return succeeded;
  }
  async function share() {
    const url = `${location.origin}${viewURL({ screen: "post", id: item.id })}`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: plain(item.title || "HN discussion"),
          url,
        });
      } else {
        await navigator.clipboard.writeText(url);
        notice("Link copied");
      }
      trackSignal(item, "share");
    } catch {}
  }
  if (!detail) {
    seenStories.delete(item.id);
    seenStories.set(item.id, original);
    if (seenStories.size > 80) seenStories.delete(seenStories.keys().next().value!);
  }
  if (item.deleted) return <article className="story deleted-item" data-item-id={item.id}><p>Post deleted</p></article>;
  return (
    <article
      ref={cardRef}
      data-item-id={item.id}
      className={`story ${detail ? "story-detail" : ""}`}
      // Feed cells: tapping the body (text-only Ask/Show HN has no link card)
      // opens the post. Buttons, links and the link card keep their own action.
      onPointerDown={detail ? undefined : (event) => {
        const target = event.target as HTMLElement;
        if (target.closest("a, .avatar, input, textarea, select")) return;
        prefetch();
      }}
      onClick={detail ? undefined : (event) => {
        const target = event.target as HTMLElement;
        if (event.defaultPrevented || target.closest("a,button,input,textarea,select,[contenteditable=true]")) return;
        if (getSelection()?.toString()) return;
        open();
      }}
    >
      <div className="story-layout">
        {detail ? avatar : (
          <div className="story-side">
            {avatar}
          </div>
        )}
        <div className="story-main">
          <div className="story-meta">
            <button
              className="author"
              onClick={() => nav({ screen: "profile", name: item.by })}
            >
              <HacxName username={item.by}>{item.by || "Hacker News"}</HacxName>
            </button>
            <span>·</span>
            <Timestamp time={item.time} />
            <div className="story-menu" ref={menuRef}>
              <button
                className="icon-button"
                aria-label="Post options"
                aria-haspopup="menu"
                aria-expanded={more}
                onClick={menu.toggle}
              >
                <MoreHorizontal size={18} />
              </button>
              {more && (
                <MenuPopover close={menu.close} closing={menu.closing}>
                  <AuthorActions item={item} close={menu.close} />
                  <button
                    role="menuitem"
                    onClick={() => { compose(item, true); menu.close(); }}
                  >
                    <Repeat2 size={18} />
                    Repost or quote
                  </button>
                  {url && <button role="menuitem" onClick={() => { openReader(); menu.close(); }}><BookOpen size={18} />Read in Hacx</button>}
                  {!detail && <>
                    <button
                      role="menuitem"
                      onClick={() => {
                        menu.close();
                        notice("You’ll see fewer posts like this", { label: "Undo", undo: () => undoNotInterestedSignal(item.id) });
                        // In For you the post leaves the feed: collapse it first
                        // so the posts below glide up (other feeds keep it).
                        if (trackDwell) collapseOut(cardRef.current, () => trackSignal(item, "not_interested"));
                        else trackSignal(item, "not_interested");
                      }}
                    >
                      <EyeOff size={18} />
                      Not interested in this post
                    </button>
                    <button
                      role="menuitem"
                      onClick={() => {
                        trackSignal(item, "show_more");
                        menu.close();
                        notice("Got it — more like this in For you");
                      }}
                    >
                      <ThumbsUp size={18} />
                      Show more like this
                    </button>
                  </>}
                  {trackDwell && <button role="menuitem" onClick={() => {
                    menu.close();
                    setExplaining(true);
                  }}><CircleHelp size={18} />Why this post?</button>}
                  {url && muteSource && <button role="menuitem" onClick={() => {
                    menu.close();
                    muteSource(url);
                  }}><VolumeX size={18} /><span className="story-mute-label">Mute {domain(url)}</span></button>}
                  <ItemAccountActions item={item} close={menu.close} />
                  <button
                    role="menuitem"
                    onClick={() => {
                      if (!isSaved) trackSignal(item, "bookmark");
                      bookmark(item);
                      menu.close();
                    }}
                  >
                    <Bookmark size={18} />
                    {isSaved ? "Remove bookmark" : "Bookmark"}
                  </button>
                  <a
                    role="menuitem"
                    href={`https://news.ycombinator.com/item?id=${item.id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => trackSignal(item, "open_post")}
                  >
                    <ExternalLink size={18} />
                    View on Hacker News
                  </a>
                  <button
                    role="menuitem"
                    onClick={() => {
                      void share();
                      menu.close();
                    }}
                  >
                    <Link2 size={18} />
                    Share post
                  </button>
                </MenuPopover>
              )}
            </div>
          </div>
          <button
            className="story-title"
            onClick={open}
            onMouseEnter={prefetch}
          >
            {plain(item.title || "Comment")}
          </button>
          {item.text && (
            <Rich html={item.text} className={detail ? "" : "story-excerpt"} />
          )}
          {url && <SourcePreview key={item.id} item={item} detail={detail} />}
          {detail && (
            <div className="detail-timestamp">
              <DetailTime time={item.time} />
              {typeof item.score === "number" && <> · <b>{item.score.toLocaleString()}</b> points</>}
            </div>
          )}
          {detail && <div className="story-actions">
            <button
              aria-label={`${item.descendants || 0} replies. Open discussion`}
              onClick={open}
            >
              <MessageCircle size={18} />
              <span>{item.descendants ?? (item.kids?.length || "")}</span>
            </button>
            <VoteButton liked={liked} keyboard onVote={like}>
              <CountRoll value={votes[item.id]?.score ?? item.score ?? 0} />
            </VoteButton>
            <div className="story-actions-end">
              <button
                className={isSaved ? "bookmarked" : ""}
                aria-label={isSaved ? "Remove bookmark" : "Bookmark post"}
                aria-pressed={isSaved}
                onClick={() => {
                  if (!isSaved) trackSignal(item, "bookmark");
                  bookmark(item);
                }}
              >
                <PopIcon on={isSaved}><Bookmark size={18} fill={isSaved ? "currentColor" : "none"} /></PopIcon>
              </button>
              <button aria-label="Share post" onClick={() => void share()}>
                <Share2 size={18} />
              </button>
            </div>
          </div>}
        </div>
      </div>
      {!detail && <div className="story-actions">
        <button
          data-kbd="reply"
          aria-label={`${item.descendants ?? (item.kids?.length || 0)} replies`}
          onClick={open}
        >
          <MessageCircle size={18} />
          <span>{item.descendants ?? (item.kids?.length || "")}</span>
        </button>
        <VoteButton liked={liked} keyboard onVote={like}>
          <CountRoll value={votes[item.id]?.score ?? item.score ?? 0} />
        </VoteButton>
        <div className="story-actions-end">
          <button
            className={isSaved ? "bookmarked" : ""}
            aria-label={isSaved ? "Remove bookmark" : "Bookmark post"}
            aria-pressed={isSaved}
            onClick={() => {
              if (!isSaved) trackSignal(item, "bookmark");
              bookmark(item);
            }}
          >
            <PopIcon on={isSaved}><Bookmark size={18} fill={isSaved ? "currentColor" : "none"} /></PopIcon>
          </button>
          <button aria-label="Share post" onClick={() => void share()}>
            <Share2 size={18} />
          </button>
        </div>
      </div>}
      {explaining && <Dialog label="Why this post?" className="feed-explanation" close={() => setExplaining(false)}>
        <h2>Why this post?</h2>
        <p>{reason === "Something different" ? "A different topic from your usual reading." : reason || "A recent Hacker News story picked using points, replies and age."}</p>
        <p>For You uses your followed topics and reading activity on this device. We mix in other sources and authors.</p>
        <div>
          <button type="button" onClick={() => { setExplaining(false); nav({screen: "settings"}); }}>Manage topics</button>
          <button type="button" onClick={() => setExplaining(false)}>Done</button>
        </div>
      </Dialog>}
    </article>
  );
}

function ItemAccountActions({ item, close }: { item: Item; close: () => void }) {
  const { user } = useApp();
  if (!user || item.deleted) return null;
  return <ItemAccountActionsInner key={`${user.id}:${item.id}`} userId={user.id} item={item} close={close} />;
}

function ItemAccountActionsInner({ userId, item, close }: { userId: string; item: Item; close: () => void }) {
  const { notice } = useApp();
  const [actions, setActions] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false), [confirm, setConfirm] = useState("");
  useEffect(() => {
    if (!confirm) return;
    const timer = setTimeout(() => setConfirm(""), 4000);
    return () => clearTimeout(timer);
  }, [confirm]);
  const current = useRef<VoteSession>({ owner: "", epoch: 0 }), pending = useRef(false);
  useEffect(() => {
    let active = true;
    const session = { owner: userId, epoch: current.current.epoch + 1 };
    current.current = session;
    void api<{ actions: Record<string, string> }>(`/api/account/actions?owner=${encodeURIComponent(userId)}&id=${item.id}`)
      .then(result => { if (active && current.current.owner === userId) setActions(result.actions); })
      .catch(() => {});
    return () => {
      active = false;
      current.current = { owner: "", epoch: session.epoch + 1 };
    };
  }, [userId, item.id]);
  const path = (action: string) => Object.values(actions).find(href => { try { return new URL(href).pathname === action; } catch { return false; } });
  const entries = [
    ["favorite", "/fave", "/unfave", "Favorite", "Remove favorite"],
    ["hide", "/hide", "/unhide", "Hide", "Unhide"],
    ["flag", "/flag", "/unflag", "Flag", "Unflag"],
  ] as const;
  async function perform(action: string, desired?: boolean) {
    if (pending.current) return;
    pending.current = true;
    const session: VoteSession = { ...current.current };
    setBusy(true);
    await runOwnedVoteOperation({
      session,
      isCurrent: expected => current.current.owner === expected.owner && current.current.epoch === expected.epoch,
      run: () => api("/api/account/actions", { action, id: item.id, owner: session.owner, ...(desired === undefined ? {} : { desired }) }),
      onSuccess: () => { notice(`${action === "vouch" ? "Vouched on" : action === "downvote" ? "Downvoted on" : desired ? (action === "favorite" ? "Favorited on" : action === "hide" ? "Hidden on" : "Flagged on") : (action === "favorite" ? "Favorite removed on" : action === "hide" ? "Unhidden on" : "Unflagged on")} Hacker News`); close(); },
      onFailure: error => notice((error as Error).message),
    });
    pending.current = false;
    setBusy(false);
  }
  return <>
    {entries.map(([action, onPath, offPath, onLabel, offLabel]) => {
      const href = path(onPath) || path(offPath);
      if (!href) return null;
      const desired = new URL(href).pathname === onPath;
      return <button key={action} disabled={busy} onClick={() => {
        if (!(desired && action === "flag")) setConfirm("");
        if (desired && action === "flag") {
          if (confirm === action) void perform(action, desired);
          else setConfirm(action);
          return;
        }
        void perform(action, desired);
      }}>{confirm === action ? `Confirm ${onLabel.toLowerCase()}` : desired ? onLabel : offLabel}</button>;
    })}
    {path("/vouch") && <button disabled={busy} onClick={() => { setConfirm(""); void perform("vouch"); }}>Vouch</button>}
    {path("/vote") && new URL(path("/vote")!).searchParams.get("how") === "down" && <button disabled={busy} onClick={() => {
      if (confirm && confirm !== "downvote") setConfirm("");
      if (confirm === "downvote") void perform("downvote");
      else setConfirm("downvote");
    }}>{confirm === "downvote" ? "Confirm downvote" : "Downvote"}</button>}
  </>;
}

export function Comment({ item: original, depth = 0, detail = false, postId, initialThread }: { item: Item; depth?: number; detail?: boolean; postId?: number; initialThread?: ThreadNode }) {
  const { nav, vote, compose, votes, itemUpdates, publication, publicationParent, notice } = useApp();
  const [fresh, setFresh] = useState<{ source: Item; item: Item }>();
  const item = displayedItem(fresh?.source === original ? fresh.item : original, itemUpdates[original.id]);
  const liked = votes[item.id]?.liked || false;
  const [collapsed, setCollapsed] = useState(() => postId ? getDiscussionUI(postId).collapsed.includes(original.id) : false),
    [children, setChildren] = useState<Item[]>(() => initialThread?.children.map(node => node.item) || []),
    [threadNodes, setThreadNodes] = useState<ThreadNode[]>(() => initialThread?.children || []),
    [threadMore, setThreadMore] = useState(initialThread?.more),
    [requested, setRequested] = useState<number[]>(() => initialThread?.children.map(node => node.item.id) || []),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [more, setMore] = useState(false);
  const menu = useMenuSheet(more, setMore);
  const menuRef = useRef<HTMLDivElement>(null);
  // r22: the thread line ends 4px above the last direct reply's avatar.
  // Offsets (not rects) so a running screen transform never skews the read.
  const subtreeRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const subtree = subtreeRef.current;
    if (!subtree || !children.length) return;
    const measure = () => {
      const avatar = subtree.querySelector<HTMLElement>(":scope > .comment-subtree-content > .comment-children > .comment:last-child > .comment-head > .avatar");
      let y = 0;
      let node: HTMLElement | null = avatar;
      while (node && node !== subtree) { y += node.offsetTop; node = node.offsetParent as HTMLElement | null; }
      if (avatar && node === subtree) subtree.style.setProperty("--thread-end", `${Math.max(0, y - 4)}px`);
      else subtree.style.removeProperty("--thread-end");
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(subtree);
    return () => observer.disconnect();
  }, [children.length]);
  const lastPublication = useRef(publication);
  const originalRef = useRef(original);
  const hasRequested = useRef(requested.length > 0);
  useEffect(() => {
    originalRef.current = original;
    hasRequested.current = requested.length > 0;
  }, [original, requested.length]);
  useDismissMenu(more, menu.close, menuRef);
  useEffect(() => {
    if (lastPublication.current === publication) return;
    lastPublication.current = publication;
    if (detail || publicationParent !== original.id) return;
    const source = originalRef.current;
    let active = true;
    void read<ItemResponse>(`/api/hn?action=item&id=${original.id}`, true)
      .then(result => {
        if (!active) return;
        setFresh({ source, item: result.item });
        if (hasRequested.current) {
          setChildren(previous => mergeRetainedItems(previous, result.comments));
          setRequested(previous => [...new Set([...previous, ...(result.item.kids || []).slice(0, result.loaded ?? 30)])]);
        }
      }).catch(() => {});
    return () => { active = false; };
  }, [publication, publicationParent, original.id, detail]);
  const remaining = remainingIds(item.kids, requested);
  async function load() {
    setBusy(true);
    setError("");
    try {
      if (threadMore) {
        const d = await read<ThreadTree>(`/api/hn?action=thread&cursor=${encodeURIComponent(threadMore)}`);
        setChildren(x => mergeRetainedItems(x, d.children.map(node => node.item)));
        setThreadNodes(nodes => [...nodes, ...d.children]);
        setThreadMore(d.more);
        setRequested(previous => [...new Set([...previous, ...d.children.map(node => node.item.id)])]);
      } else {
        const ids = remaining.slice(0, 15);
        const d = await read<ChildrenResponse>(`/api/hn?action=children&ids=${ids.join(",")}`);
        setChildren(x => mergeRetainedItems(x, d.items));
        setRequested(previous => [...new Set([...previous, ...ids])]);
      }
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }
  return (
    <div data-item-id={item.id} className={`comment depth-${Math.min(depth, 4)}`} tabIndex={0} aria-label={`Open reply by ${item.by || "deleted user"}`} onClick={event => { if (event.defaultPrevented || (event.target as HTMLElement).closest(".comment") !== event.currentTarget || (event.target as HTMLElement).closest("a,button,input,textarea,select,[contenteditable=true]")) return; if (getSelection()?.toString()) return; nav({ screen: "post", id: item.id }); }} onKeyDown={event => { if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return; event.preventDefault(); nav({ screen: "post", id: item.id }); }}>
      <div className="comment-head">
        <Avatar
          name={item.deleted ? "?" : item.by}
          size={40}
          onClick={item.by && !item.deleted ? () => nav({ screen: "profile", name: item.by }) : undefined}
        />
        {item.deleted ? <span className="author">[deleted]</span> : <button
          className="author"
          onClick={() => nav({ screen: "profile", name: item.by })}
        >
          <HacxName username={item.by}>{item.by || "[deleted]"}</HacxName>
        </button>}
        {item.time > 0 && <span>· <Timestamp time={item.time} /></span>}
        {!item.deleted && <div className="story-menu comment-menu" ref={menuRef}>
          <button className="icon-button" aria-label="Reply options" aria-haspopup="menu" aria-expanded={more} onClick={menu.toggle}><MoreHorizontal size={18} /></button>
          {more && <MenuPopover close={menu.close} closing={menu.closing}><button role="menuitem" onClick={() => { const next = !collapsed; setCollapsed(next); if (postId) setCommentCollapsed(postId, item.id, next); menu.close(); }}>{collapsed ? "Show thread" : "Collapse thread"}</button><AuthorActions item={item} close={menu.close} /><ItemAccountActions item={item} close={menu.close} /><a role="menuitem" href={`https://news.ycombinator.com/item?id=${item.id}`} target="_blank" rel="noopener noreferrer"><ExternalLink size={18} />View on Hacker News</a></MenuPopover>}
        </div>}
        <button
          className="comment-collapse"
          aria-label={collapsed ? "Expand reply" : "Collapse reply"}
          aria-expanded={!collapsed}
          onClick={() => {
            const next = !collapsed;
            setCollapsed(next);
            if (postId) setCommentCollapsed(postId, item.id, next);
          }}
        >
          {collapsed ? `+ ${item.kids?.length || ""}` : "−"}
        </button>
      </div>
      <div ref={subtreeRef} className={`comment-subtree${collapsed ? " is-collapsed" : ""}`} inert={collapsed}>
        <div className="comment-subtree-content">
          {item.deleted ? <p className="muted">Comment deleted</p> : <Rich html={item.text} />}
          {!item.deleted && <div className="comment-actions">
            <button aria-label="Reply" data-kbd="reply" onClick={() => compose(item)}><MessageCircle size={18} /></button>
            <VoteButton liked={liked} keyboard onVote={() => vote(item, liked)} />
            <button aria-label="Share reply" onClick={async () => { const url = new URL(viewURL({ screen: "post", id: item.id }), location.origin).href; try { if (navigator.share) await navigator.share({ url }); else { await navigator.clipboard.writeText(url); notice("Copied to clipboard"); } } catch (error) { if ((error as DOMException).name !== "AbortError") notice((error as Error).message || "Could not share reply"); } }}><Share2 size={18} /></button>
            <button aria-label="More reply options" onClick={menu.show}><MoreHorizontal size={18} /></button>
          </div>}
          {children.length > 0 && (
            <div className="comment-children">
              {children.map((c) => (
                <Comment key={c.id} item={c} depth={depth + 1} postId={postId} initialThread={threadNodes.find(node => node.item.id === c.id)} />
              ))}
            </div>
          )}
          {!detail && (threadMore || remaining.length > 0) && (
            <button
              className="load-replies"
              onClick={() => void load()}
              disabled={busy}
            >
              {busy ? (
                <LoaderCircle size={14} className="spin" />
              ) : (
                <span className="thread-line" />
              )}
              {busy
                ? "Loading…"
                : threadMore ? "Show more replies" : `Show ${remaining.length} ${requested.length ? "more " : ""}replies`}
            </button>
          )}
          {error && <p className="inline-error">{error}</p>}
        </div>
      </div>
    </div>
  );
}

export function Poll({ ids }: { ids: number[] }) {
  const { vote, votes, user } = useApp();
  const [result, setResult] = useState<{ key: string; items: Item[]; error: string }>({
    key: "",
    items: [],
    error: "",
  }),
    [busy, setBusy] = useState<string[]>([]),
    [reload, setReload] = useState(0);
  const pending = useRef(new Set<string>());
  const firstChoice = useRef<HTMLButtonElement>(null), retryFocus = useRef(false);
  const owner = user?.id || "guest";
  const idsKey = ids.join(",");
  const requestKey = `${idsKey}:${reload}`;
  const isCurrent = result.key === requestKey;
  const items = idsKey && isCurrent ? result.items : [];
  const error = idsKey && isCurrent ? result.error : "";
  const loading = Boolean(idsKey) && !isCurrent;
  useLayoutEffect(() => {
    if (loading || error || !retryFocus.current) return;
    retryFocus.current = false;
    if (document.activeElement === document.body && firstChoice.current?.getClientRects().length)
      firstChoice.current.focus({ preventScroll: true });
  }, [loading, error]);
  useEffect(() => {
    if (!idsKey) return;
    let active = true;
    void read<ChildrenResponse>(`/api/hn?action=children&ids=${idsKey}`)
      .then((d) => {
        if (active) setResult({ key: requestKey, items: d.items, error: "" });
      })
      .catch((e) => {
        if (active) setResult({ key: requestKey, items: [], error: (e as Error).message || "Could not load poll options" });
      });
    return () => { active = false; };
  }, [idsKey, requestKey]);
  const scores = items.map((item) => votes[item.id]?.score ?? item.score ?? 0);
  const total = scores.reduce((sum, score) => sum + score, 0);
  async function choose(item: Item) {
    const key = `${owner}:${item.id}`;
    if (pending.current.has(key)) return;
    pending.current.add(key);
    setBusy((previous) => [...previous, key]);
    try {
      await vote(item, votes[item.id]?.liked || false);
    } finally {
      pending.current.delete(key);
      setBusy((previous) => previous.filter((value) => value !== key));
    }
  }
  return (
    <div className="poll">
      {loading && <p>Loading poll…</p>}
      {error && (
        <div className="inline-error" role="alert">
          <span>{error}</span>
          <button onClick={(event) => {
            retryFocus.current = document.activeElement === event.currentTarget;
            setReload((value) => value + 1);
          }}>Retry</button>
        </div>
      )}
      {!loading && !error && items.map((item, index) => {
        const score = scores[index];
        const liked = votes[item.id]?.liked || false;
        const voting = busy.includes(`${owner}:${item.id}`);
        return (
          <button
            key={item.id}
            ref={index === 0 ? firstChoice : undefined}
            disabled={voting}
            aria-busy={voting}
            aria-pressed={liked}
            aria-label={`${plain(item.text)}${liked ? ", remove vote on Hacker News" : ", vote on Hacker News"}`}
            onClick={() => void choose(item)}
          >
            <span
              className="poll-bar"
              style={{ width: `${total ? (score / total) * 100 : 0}%` }}
            />
            <span>
              {plain(item.text)} {liked && <Check size={14} />}
              {voting && <LoaderCircle size={14} className="spin" />}
            </span>
            <b>{score}</b>
          </button>
        );
      })}
      {!loading && !error && <small>{total} votes on Hacker News</small>}
    </div>
  );
}

export function SocialPost({
  post,
  remove,
}: {
  post: HacxPost;
  remove: () => void;
}) {
  const { user, nav, notice } = useApp();
  return (
    <article className="social-post">
      <div className="social-by">
        <Repeat2 size={14} />
        <button onClick={() => nav({ screen: "profile", name: post.username })}>
          <HacxName username={post.username} />
        </button>
        <span>
          {post.body ? "quoted" : "reposted"} ·{" "}
          <Timestamp time={Math.floor(post.created / 1000)} />
        </span>
        {user?.id === post.username && (
          <button
            aria-label="Delete Hacx post"
            className="icon-button"
            onClick={async () => {
              try {
                await api("/api/social", {
                  action: "deletePost",
                  id: post.id,
                  owner: user?.id,
                });
                remove();
                notice("Hacx post removed");
              } catch (e) {
                notice((e as Error).message);
              }
            }}
          >
            <Trash2 size={14} />
          </button>
        )}
      </div>
      {post.body && <p className="social-body">{post.body}</p>}
      {post.item ? (
        <Story item={post.item} />
      ) : (
        <button
          className="text-link"
          onClick={() => nav({ screen: "post", id: post.item_id })}
        >
          View original post
          <ArrowUpRight size={14} />
        </button>
      )}
    </article>
  );
}
