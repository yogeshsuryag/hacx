"use client";
import { useState, useEffect, useRef, useCallback } from "react";
import { Settings, MessageCircle, ArrowBigUp, Share2 } from "lucide-react";
import { type Item, plain } from "@/lib/hn";
import { read } from "@/lib/client";
import { loadNotificationPage } from "@/lib/notifications-client";
import { mergeReplyItems, type ReplyCursor } from "@/lib/notification-types";
import { loadNotificationContexts } from "@/lib/notification-context";
import { useApp } from "@/components/app-context";
import { Avatar, Loading, Failure } from "@/components/common";
import { Timestamp } from "@/components/time";

export function Notifications({ active = true }: { active?: boolean }) {
  const { user, nav, login, vote, votes, notice } = useApp();
  const [tab, setTab] = useState<"all" | "mentions">("all");
  const [items, setItems] = useState<Item[]>([]);
  const [next, setNext] = useState<ReplyCursor>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [progress, setProgress] = useState(0);
  const [contexts, setContexts] = useState<Record<number, Item>>({});
  const request = useRef<AbortController | null>(null);
  const contextRequests = useRef(new Set<number>());
  const owner = useRef(user?.id);
  const loaded = useRef(-1);
  const failedCursor = useRef<ReplyCursor | undefined>(undefined);
  useEffect(() => {
    if (owner.current === user?.id) return;
    owner.current = user?.id;
    request.current?.abort();
    setItems([]);
    setNext(undefined);
    setContexts({});
    setError("");
    setProgress(0);
    loaded.current = -1;
    failedCursor.current = undefined;
  }, [user?.id]);
  useEffect(() => {
    const parents = items.map(item => item.parent).filter((id): id is number => id !== undefined);
    let current = true;
    void loadNotificationContexts(parents, new Set(Object.keys(contexts).map(Number)), contextRequests.current,
      async id => (await read<{ item: Item }>(`/api/hn?action=item&id=${id}`)).item,
      (id, item) => { if (current && owner.current === user?.id) setContexts(previous => ({ ...previous, [id]: item })); });
    return () => { current = false; };
  }, [items]);
  const load = useCallback(async (before?: ReplyCursor) => {
    if (!user) return;
    request.current?.abort();
    failedCursor.current = before;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setProgress(0);
    setError("");
    try {
      const page = await loadNotificationPage(user.id, {
        before, fresh: true, signal: controller.signal,
        onProgress: (result) => {
          setProgress(result.total ? Math.round(result.scanned / result.total * 100) : 100);
          setItems(previous => result.complete && !before ? result.items
            : mergeReplyItems(previous, result.items));
        },
      });
      if (controller.signal.aborted) return;
      setNext(page.next);
      loaded.current = refresh;
    } catch (e) {
      if (!controller.signal.aborted) setError((e as Error).message);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [user?.id, refresh]);
  useEffect(() => {
    const refreshNotifications = () => { if (active && user) setRefresh(value => value + 1); };
    addEventListener("hacx-refresh-feed", refreshNotifications);
    return () => removeEventListener("hacx-refresh-feed", refreshNotifications);
  }, [active, user?.id]);
  useEffect(() => {
    if (!active) return;
    if (!user) { setLoading(false); return; }
    if (loaded.current !== refresh) void load();
    else setLoading(false);
    return () => request.current?.abort();
  }, [active, user?.id, refresh, load]);
  const mentions = items.filter(item => item.parent && contexts[item.parent]?.by?.toLowerCase() === user?.id.toLowerCase());
  const visibleItems = tab === "mentions" ? mentions : items;
  async function share(item: Item) {
    const url = `${location.origin}/?post=${item.parent || item.id}`;
    try {
      if (navigator.share) await navigator.share({ url });
      else { await navigator.clipboard.writeText(url); notice("Link copied"); }
    } catch {}
  }
  return (
    <>
      <h1 className="notification-title">Notifications</h1>
      <button className="notification-settings" aria-label="Notification settings" onClick={() => nav({ screen: "settings" })}>
        <Settings size={21} />
      </button>
      {!user ? (
        <section className="x-notifications-empty" aria-labelledby="notifications-empty-title">
          <h1 id="notifications-empty-title">Nothing to see here — yet</h1>
          <p>When there’s activity, it’ll show up here.</p>
          <button className="primary notification-signin" onClick={login}>Sign in with Hacker News</button>
        </section>
      ) : (
        <>
          <div className="notification-tabs" role="tablist" aria-label="Notification filters" onKeyDown={event => {
            const tabs = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
            const index = tabs.indexOf(document.activeElement as HTMLButtonElement);
            const next = event.key === "ArrowRight" ? (index + 1) % tabs.length
              : event.key === "ArrowLeft" ? (index + tabs.length - 1) % tabs.length
              : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : -1;
            if (next >= 0) { event.preventDefault(); tabs[next].focus(); tabs[next].click(); }
          }}>
            <button role="tab" aria-selected={tab === "all"} tabIndex={tab === "all" ? 0 : -1} onClick={() => setTab("all")}>All</button>
            <button role="tab" aria-selected={tab === "mentions"} tabIndex={tab === "mentions" ? 0 : -1} onClick={() => setTab("mentions")}>Mentions</button>
          </div>
          <div className="x-notifications-list" aria-busy={loading}>
            {visibleItems.map(item => (
              <article className="notification" data-item-id={item.id} key={item.id}>
                <Avatar name={item.by} size={40} onClick={() => nav({ screen: "profile", name: item.by })} />
                <div className="notification-content">
                  <button className="notification-post" aria-label={`Reply from ${item.by}, ${plain(item.text).slice(0, 120)}`} onClick={() => nav({ screen: "post", id: item.parent || item.id })}>
                    <p className="notification-byline"><strong>{item.by}</strong><span> · <Timestamp time={item.time} /></span></p>
                    <p className="notification-replying">Replying to @{user.id}</p>
                    <p className="notification-text">{plain(item.text).slice(0, 220)}</p>
                    {item.parent && <p className="notification-context"><span>In reply to</span> {contexts[item.parent]
                      ? <><strong>{contexts[item.parent].by || "deleted"}</strong>: {plain(contexts[item.parent].text || contexts[item.parent].title || "").slice(0, 160)}</>
                      : `comment #${item.parent}`}</p>}
                  </button>
                  <div className="notification-actions" aria-label="Reply actions">
                    <button aria-label="Reply" onClick={() => nav({ screen: "post", id: item.parent || item.id })}><MessageCircle size={18} /></button>
                    <button aria-label={votes[item.id]?.liked ? "Upvoted" : "Upvote"} aria-pressed={!!votes[item.id]?.liked} onClick={() => void vote(item, !!votes[item.id]?.liked)}><ArrowBigUp size={18} fill={votes[item.id]?.liked ? "currentColor" : "none"} /></button>
                    <button aria-label="Share reply" onClick={() => void share(item)}><Share2 size={18} /></button>
                  </div>
                </div>
              </article>
            ))}
          </div>
          {loading && (items.length ? (
            <div className="notification-progress" role="status" aria-live="polite">
              <span>Checking for replies · {progress}%</span>
              <progress max={100} value={progress} aria-label="Checking for replies" />
            </div>
          ) : <Loading label="Checking your HN comments for replies" />)}
          {error && <Failure message={error} retry={() => void load(failedCursor.current)} />}
          {!loading && !error && !items.length && !next && <section className="x-notifications-empty">
            <h1>No notifications yet</h1><p>Replies to your Hacker News conversations will show up here.</p>
          </section>}
          {!loading && !error && next && (
            <button className="load-more" onClick={() => void load(next)}>Older replies</button>
          )}
        </>
      )}
    </>
  );
}
