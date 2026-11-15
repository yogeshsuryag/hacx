"use client";
import { useState, useEffect, useRef, useCallback } from "react";
import { Bell, MessageCircle, ChevronRight, RefreshCw, CheckCheck } from "lucide-react";
import { type Item, plain } from "@/lib/hn";
import { read } from "@/lib/client";
import { loadNotificationPage } from "@/lib/notifications-client";
import { mergeReplyItems, type ReplyCursor } from "@/lib/notification-types";
import { useApp } from "@/components/app-context";
import { Avatar, Empty, Loading, Failure } from "@/components/common";
import { Timestamp } from "@/components/time";

export function Notifications({ active = true }: { active?: boolean }) {
  const { user, nav, login } = useApp();
  const [items, setItems] = useState<Item[]>([]);
  const [next, setNext] = useState<ReplyCursor>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [progress, setProgress] = useState(0);
  const [contexts, setContexts] = useState<Record<number, Item>>({});
  const request = useRef<AbortController | null>(null);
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
    const parents = [...new Set(items.map(item => item.parent).filter((id): id is number => id !== undefined))];
    let current = true;
    void Promise.all(parents.map(async id => {
      try { return (await read<{ item: Item }>(`/api/hn?action=item&id=${id}`)).item; }
      catch { return undefined; }
    })).then(found => {
      if (!current) return;
      setContexts(previous => Object.fromEntries([
        ...Object.entries(previous).filter(([id]) => parents.includes(Number(id))),
        ...found.filter((item): item is Item => Boolean(item)).map(item => [item.id, item]),
      ]));
    });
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
    if (!active) return;
    if (!user) { setLoading(false); return; }
    if (loaded.current !== refresh) void load();
    else setLoading(false);
    return () => request.current?.abort();
  }, [active, user?.id, refresh, load]);
  return (
    <>
      <header className="page-header">
        <h1>Notifications</h1>
        <button className="icon-button notification-refresh" aria-label="Refresh notifications"
          disabled={!user || loading} onClick={() => setRefresh(value => value + 1)}>
          <RefreshCw size={18} />
        </button>
      </header>
      {!user ? (
        <Empty icon={Bell} title="Verified replies to your HN conversations"
          action={<><p>Sign in to find replies to comments you’ve written.</p>
            <button className="primary notification-signin" onClick={login}>Sign in with Hacker News</button></>} />
      ) : (
        <>
          <div aria-busy={loading}>
            {items.map(item => (
              <button className="notification" data-item-id={item.id} key={item.id}
                onClick={() => nav({ screen: "post", id: item.parent || item.id })}>
                <MessageCircle size={23} />
                <div>
                  <Avatar name={item.by} size={32} />
                  <p><strong>{item.by}</strong> replied to your HN conversation{" "}
                    <span>· <Timestamp time={item.time} /></span></p>
                  <p className="muted">{plain(item.text).slice(0, 220)}</p>
                  {item.parent && <p className="notification-context"><span>In reply to</span> {contexts[item.parent]
                    ? <><strong>{contexts[item.parent].by || "deleted"}</strong>: {plain(contexts[item.parent].text || contexts[item.parent].title || "").slice(0, 160)}</>
                    : `comment #${item.parent}`}</p>}
                </div>
                <ChevronRight size={17} />
              </button>
            ))}
          </div>
          {loading && (items.length ? (
            <div className="notification-progress" role="status" aria-live="polite">
              <span>Checking for replies · {progress}%</span>
              <progress max={100} value={progress} aria-label="Checking for replies" />
            </div>
          ) : <Loading label="Checking your HN comments for replies" />)}
          {error && <Failure message={error} retry={() => void load(failedCursor.current)} />}
          {!loading && !error && !items.length && !next && <Empty icon={CheckCheck}
            title="No verified replies yet">
            <p>Replies to your Hacker News conversations will appear here.</p>
            <button className="text-link notification-explore" onClick={() => nav({ screen: "home" })}>Back to Home</button>
          </Empty>}
          {!loading && !error && next && (
            <button className="load-more" onClick={() => void load(next)}>Older replies</button>
          )}
        </>
      )}
    </>
  );
}
