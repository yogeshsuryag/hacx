"use client";
import { NoteInbox } from "@/components/compare-notes";
import { HacxName } from "@/components/hacx-name";
import { useState, useEffect, useRef, useCallback } from "react";
import { Bell, Settings, MessageCircle, Share2 } from "lucide-react";
import { type Item, plain } from "@/lib/hn";
import { read, viewURL, type BriefItemResponse } from "@/lib/client";
import { loadNotificationPage } from "@/lib/notifications-client";
import { mergeReplyItems, type ReplyCursor } from "@/lib/notification-types";
import { loadNotificationContexts } from "@/lib/notification-context";
import { useApp } from "@/components/app-context";
import { Avatar, Loading, Failure } from "@/components/common";
import { Timestamp } from "@/components/time";
import { VoteButton } from "@/components/vote-button";

export function Notifications({ active = true }: { active?: boolean }) {
  const { user, nav, login, vote, votes, notice } = useApp();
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
  const [prevActive, setPrevActive] = useState(active);
  const [prevUserId, setPrevUserId] = useState(user?.id);
  if (prevActive !== active || prevUserId !== user?.id) {
    setPrevActive(active);
    setPrevUserId(user?.id);
    if (!active || !user) setLoading(false);
  }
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
      async id => (await read<BriefItemResponse>(`/api/hn?action=item&id=${id}&brief=1`)).item,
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
    if (!active || !user) return;
    if (loaded.current !== refresh) void load();
    return () => request.current?.abort();
  }, [active, user?.id, refresh, load]);
  async function share(item: Item) {
    const url = `${location.origin}${viewURL({ screen: "post", id: item.parent || item.id })}`;
    try {
      if (navigator.share) await navigator.share({ url });
      else { await navigator.clipboard.writeText(url); notice("Link copied"); }
    } catch {}
  }
  return (
    <>
      <header className="notification-header">
        <h1 className="notification-title">Notifications</h1>
        <button className="notification-settings" aria-label="Notification settings" onPointerDown={() => { void import("@/components/settings"); }} onClick={() => nav({ screen: "settings" })}>
          <Settings size={20} />
        </button>
      </header>
      {!user ? (
        <section className="x-notifications-empty" aria-labelledby="notifications-empty-title">
          <div className="empty-icon" aria-hidden="true"><Bell size={24} strokeWidth={1.75} /></div>
          <h1 id="notifications-empty-title">Nothing to see here — yet</h1>
          <p>When there’s activity, it’ll show up here.</p>
          <button className="primary notification-signin" onPointerDown={() => { void import("@/components/dialogs"); }} onClick={login}>Sign in with Hacker News</button>
        </section>
      ) : (
        <>
          <NoteInbox key={user.id} owner={user.id} active={active} />
          <div className="x-notifications-list" aria-busy={loading}>
            {items.map(item => (
              <article className="notification" data-item-id={item.id} key={item.id}>
                <Avatar name={item.by} size={40} onClick={() => nav({ screen: "profile", name: item.by })} />
                <div className="notification-content">
                  <button className="notification-post" aria-label={`Reply from ${item.by}, ${plain(item.text).slice(0, 120)}`} onClick={() => nav({ screen: "post", id: item.parent || item.id })}>
                    <p className="notification-byline"><strong><HacxName username={item.by} /></strong><span> · <Timestamp time={item.time} /></span></p>
                    <p className="notification-replying">Replying to @{user.id}</p>
                    <p className="notification-text">{plain(item.text).slice(0, 220)}</p>
                    {item.parent && <p className="notification-context"><span>In reply to</span> {contexts[item.parent]
                      ? <><strong>{contexts[item.parent].by || "deleted"}</strong>: {plain(contexts[item.parent].text || contexts[item.parent].title || "").slice(0, 160)}</>
                      : `comment #${item.parent}`}</p>}
                  </button>
                  <div className="notification-actions" aria-label="Reply actions">
                    <button aria-label="Reply" onClick={() => nav({ screen: "post", id: item.parent || item.id })}><MessageCircle size={18} /></button>
                    <VoteButton liked={!!votes[item.id]?.liked} onVote={() => vote(item, !!votes[item.id]?.liked)} />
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
            <div className="empty-icon" aria-hidden="true"><Bell size={24} strokeWidth={1.75} /></div>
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
