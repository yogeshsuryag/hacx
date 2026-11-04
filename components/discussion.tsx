"use client";
import { useState, useEffect, useRef } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  MessageCircle,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { type Item, plain } from "@/lib/hn";
import { FeedResponse, read } from "@/lib/client";
import { useApp } from "@/components/app-context";
import { Empty, Loading, Failure } from "@/components/common";
import { Story, Comment, Poll } from "@/components/stories";

export function Discussion({
  id,
  initialItem,
}: {
  id: number;
  initialItem?: Item;
}) {
  const { nav, compose, markRead, loadVotes, saved } = useApp();
  const resume = useRef(
    (
      saved.find((s) => s.kind === "read" && s.target === String(id))?.data as
        | { scroll?: number }
        | undefined
    )?.scroll || 0,
  );
  const [data, setData] = useState<{ item: Item; comments: Item[] } | null>(
      initialItem ? { item: initialItem, comments: [] } : null,
    ),
    [error, setError] = useState(""),
    [attempt, setAttempt] = useState(0),
    [related, setRelated] = useState<Item[]>([]),
    [sort, setSort] = useState("ranked"),
    [extra, setExtra] = useState(false);
  useEffect(() => {
    let active = true;
    setData(initialItem ? { item: initialItem, comments: [] } : null);
    setError("");
    setRelated([]);
    read<{ item: Item; comments: Item[] }>(
      `/api/hn?action=item&id=${id}`,
      attempt > 0,
    )
      .then((d) => {
        if (!active) return;
        setData(d);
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
    loadVotes(id);
  }, [id, loadVotes]);
  useEffect(() => {
    if (!data) return;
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
  }, [data, markRead]);
  const item = data?.item;
  return (
    <>
      <header className="page-header">
        <button
          className="icon-button"
          aria-label="Go back"
          onClick={() => {
            if (history.state?.hacx) history.back();
            else nav({ screen: "home" });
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
      {error ? (
        <Failure message={error} retry={() => setAttempt((x) => x + 1)} />
      ) : !data ? (
        <Loading />
      ) : (
        <div className="screen-enter">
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
              <Comment item={item} />
            </>
          ) : (
            <Story item={item!} detail />
          )}
          {!!item?.parts?.length && <Poll ids={item.parts} />}
          <button className="reply-prompt" onClick={() => compose(item)}>
            <span>Join the conversation</span>
            <span className="small-primary">Reply</span>
          </button>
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
              .sort((a, b) => (sort === "new" ? b.time - a.time : 0))
              .map((c) => <Comment key={c.id} item={c} />)
          ) : (
            <Empty icon={MessageCircle} title="Start the conversation">
              A thoughtful reply can be the beginning of a great discussion.
            </Empty>
          )}
          {(item?.kids?.length || 0) > data.comments.length && (
            <button
              className="load-more"
              disabled={extra}
              onClick={async () => {
                setExtra(true);
                try {
                  const r = await read<{ items: Item[] }>(
                    `/api/hn?action=children&ids=${item!.kids!.slice(data.comments.length, data.comments.length + 30).join(",")}`,
                  );
                  setData((d) =>
                    d ? { ...d, comments: [...d.comments, ...r.items] } : d,
                  );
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
                  <h2>Keep exploring</h2>
                  <p>Related conversations from the archive</p>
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
