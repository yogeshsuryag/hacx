"use client";
import { useState, useEffect, useLayoutEffect, useRef } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  MessageCircle,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { type Item, plain } from "@/lib/hn";
import { FeedResponse, read, displayedItem } from "@/lib/client";
import { useApp } from "@/components/app-context";
import { Empty, Loading, Failure } from "@/components/common";
import { Story, Comment, Poll } from "@/components/stories";
import { mergeRetainedItems, remainingIds } from "@/lib/retained-items";
import { captureScroll, restoreScroll, type ScrollPosition, getDiscussionUI, setDiscussionUI } from "@/lib/screen-cache";
import { backPolicy } from "@/lib/history";

export function Discussion({
  id,
  initialItem,
  active = true,
}: {
  id: number;
  initialItem?: Item;
  active?: boolean;
}) {
  const { nav, compose, markRead, loadVotes, saved, publication, publicationParent, itemUpdates } = useApp();
  const lastPublication = useRef(publication);
  const visible = useRef(active), anchor = useRef<ScrollPosition | null>(null);
  visible.current = active;
  const resume = useRef(
    (
      saved.find((s) => s.kind === "read" && s.target === String(id))?.data as
        | { scroll?: number }
        | undefined
    )?.scroll || 0,
  );
  const [data, setData] = useState<{ item: Item; comments: Item[]; loaded?: number } | null>(
      initialItem ? { item: initialItem, comments: [], loaded: 0 } : null,
    ),
    [error, setError] = useState(""),
    [attempt, setAttempt] = useState(0),
    [related, setRelated] = useState<Item[]>([]),
    [requested, setRequested] = useState<number[]>(() => getDiscussionUI(id).requested),
    [sort, setSort] = useState("ranked"),
    [extra, setExtra] = useState(false);
  useEffect(() => {
    let active = true;
    setError("");
    read<{ item: Item; comments: Item[]; loaded?: number }>(
      `/api/hn?action=item&id=${id}`,
      attempt > 0,
    )
      .then((d) => {
        if (!active) return;
        setData(previous => previous ? { ...d, comments: mergeRetainedItems(previous.comments, d.comments) } : d);
        setRequested(previous => [...new Set([...previous, ...(d.item.kids || []).slice(0, d.loaded ?? 30)])]);
        markRead(d.item);
        const words = plain(d.item.title || "")
          .replace(/^(Show|Ask) HN:\s*/, "")
          .split(" ")
          .filter((w) => w.length > 3)
          .slice(0, 4)
          .join(" ");
        if (words)
          void read<FeedResponse>(
            `/api/hn?action=search&q=${encodeURIComponent(words)}`,
          )
            .then((r) => {
              if (active)
                setRelated(r.items.filter((i) => i.id !== id).slice(0, 4));
            })
            .catch(() => {});
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [id, attempt]);
  useEffect(() => {
    if (lastPublication.current === publication) return;
    lastPublication.current = publication;
    if (!publicationParent) return;
    let active = true;
    void read<{ item: Item; comments: Item[]; loaded?: number }>(`/api/hn?action=item&id=${id}`, true)
      .then(fresh => {
        if (!active) return;
        if (visible.current) anchor.current = captureScroll(document.getElementById("main"));
        setData(previous => previous ? { ...fresh, comments: mergeRetainedItems(previous.comments, fresh.comments) } : fresh);
        setRequested(previous => [...new Set([...previous, ...(fresh.item.kids || []).slice(0, fresh.loaded ?? 30)])]);
      }).catch(() => {});
    return () => { active = false; };
  }, [id, publication, publicationParent]);
  useLayoutEffect(() => {
    if (anchor.current && visible.current) restoreScroll(document.getElementById("main"), anchor.current);
    anchor.current = null;
  }, [data]);
  useEffect(() => {
    const state = getDiscussionUI(id);
    setDiscussionUI(id, { ...state, requested });
  }, [id, requested]);
  useEffect(() => {
    loadVotes(id);
  }, [id, loadVotes]);
  useEffect(() => {
    if (!data || !active) return;
    const frame = requestAnimationFrame(() => {
      if (resume.current > 0) window.scrollTo({ top: resume.current });
      resume.current = 0;
    });
    let timer: ReturnType<typeof setTimeout>;
    const onScroll = () => {
      clearTimeout(timer);
      timer = setTimeout(() => markRead(data.item, window.scrollY), 1500);
    };
    addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      removeEventListener("scroll", onScroll);
    };
  }, [data, markRead, active]);
  const item = data?.item ? displayedItem(data.item, itemUpdates[data.item.id]) : undefined;
  const remaining = remainingIds(item?.kids, requested);
  return (
    <>
      <header className="page-header">
        <button
          className="icon-button"
          aria-label="Go back"
          onClick={() => {
            backPolicy(history.state, () => history.back(), () => nav({ screen: "home" }, { replace: true } as { focus?: boolean }));
          }}
        >
          <ArrowLeft size={21} />
        </button>
        <h1>Post</h1>
        <button
          className="icon-button"
          aria-label="Refresh discussion"
          onClick={() => setAttempt((x) => x + 1)}
        >
          <RefreshCw size={18} />
        </button>
      </header>
      {error && !data ? (
        <Failure message={error} retry={() => setAttempt((x) => x + 1)} />
      ) : !data ? (
        <Loading />
      ) : (
        <div>
          {item?.type === "comment" ? (
            <>
              <div className="context-note">
                <MessageCircle size={15} /> A reply in a Hacker News
                conversation{" "}
                {item.parent && (
                  <button
                    onClick={() => nav({ screen: "post", id: item.parent })}
                  >
                    View parent
                    <ArrowUpRight size={14} />
                  </button>
                )}
              </div>
              <Comment item={item} detail />
            </>
          ) : (
            <Story item={item!} detail />
          )}
          {!!item?.parts?.length && <Poll ids={item.parts} />}
          {!item?.deleted && <button className="reply-prompt" onClick={() => compose(item)}>
            <span>Join the conversation</span>
            <span className="small-primary">Reply</span>
          </button>}
          <div className="section-label">
            <strong>{item?.descendants ?? data.comments.length} replies</strong>
            <select
              aria-label="Sort replies"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
            >
              <option value="ranked">HN ranking</option>
              <option value="new">Newest first</option>
            </select>
          </div>
          {data.comments.length ? (
            [...data.comments]
              .sort((a, b) => (sort === "new" ? (b.time || 0) - (a.time || 0) : 0))
              .map((c) => <Comment key={c.id} item={c} postId={id} />)
          ) : (
            <Empty icon={MessageCircle} title="Start the conversation" />
          )}
          {error && <Failure message={error} retry={() => setAttempt((x) => x + 1)} />}
          {remaining.length > 0 && (
            <button
              className="load-more"
              disabled={extra}
              onClick={async () => {
                setExtra(true);
                try {
                  const ids = remaining.slice(0, 30);
                  const r = await read<{ items: Item[] }>(
                    `/api/hn?action=children&ids=${ids.join(",")}`,
                  );
                  setData((d) =>
                    d ? { ...d, comments: mergeRetainedItems(d.comments, r.items) } : d,
                  );
                  setRequested(previous => [...new Set([...previous, ...ids])]);
                  setError("");
                } catch (e) {
                  setError((e as Error).message);
                }
                setExtra(false);
              }}
            >
              Load more replies
            </button>
          )}
          {related.length > 0 && (
            <>
              <div className="related-heading">
                <Sparkles size={18} />
                <div>
                  <h2>Related posts</h2>
                </div>
              </div>
              {related.map((i) => (
                <Story key={i.id} item={i} />
              ))}
            </>
          )}
        </div>
      )}
    </>
  );
}
