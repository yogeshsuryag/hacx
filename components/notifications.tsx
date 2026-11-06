"use client";
import { useState, useEffect, useRef, useCallback } from "react";
import { Bell, MessageCircle, ChevronRight, RefreshCw, CheckCheck } from "lucide-react";
import { type Item, plain } from "@/lib/hn";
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
  const request = useRef<AbortController | null>(null);
  const loaded = useRef(-1);
  const failedCursor = useRef<ReplyCursor | undefined>(undefined);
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
        <Empty icon={Bell} action={
          <button className="primary notification-signin" onClick={login}>Sign in with Hacker News</button>
        } />
      ) : (
        <>
          <div aria-busy={loading}>
            {items.map(item => (
              <button className="notification" data-item-id={item.id} key={item.id}
                onClick={() => nav({ screen: "post", id: item.id })}>
                <MessageCircle size={23} />
                <div>
                  <Avatar name={item.by} size={32} />
                  <p><strong>{item.by}</strong> replied to your conversation{" "}
                    <span>· <Timestamp time={item.time} /></span></p>
                  <p className="muted">{plain(item.text).slice(0, 220)}</p>
                </div>
                <ChevronRight size={17} />
              </button>
            ))}
          </div>
          {loading && (items.length ? (
            <div className="notification-progress" role="status">
              <progress max={100} value={progress} aria-label="Finding replies" />
            </div>
          ) : <Loading label="Finding replies" />)}
          {error && <Failure message={error} retry={() => void load(failedCursor.current)} />}
          {!loading && !error && !items.length && !next && <Empty icon={CheckCheck} title="No replies" />}
          {!loading && !error && next && (
            <button className="load-more" onClick={() => void load(next)}>Older replies</button>
          )}
        </>
      )}
    </>
  );
}
