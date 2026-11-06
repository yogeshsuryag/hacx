import type { Metadata } from "next";
import { cookies } from "next/headers";
import { homeFeed } from "@/lib/navigation";
import Hacx from "@/components/hacx";
import { ClockProvider } from "@/components/time";
import { getItem, getItems, upstream, plain, frontPage } from "@/lib/hn";
const origin = "https://hacx.fastgnome256.chatgpt.site";
export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const p = await searchParams,
    id = Number(p.post);
  let title = "Hacx",
    description = "Hacker News";
  if (Number.isSafeInteger(id) && id > 0) {
    try {
      const item = await getItem(id);
      if (item) {
        title = `${plain(item.title || "A Hacker News conversation")} — Hacx`;
        description =
          plain(item.text || "").slice(0, 180) ||
          `${item.descendants || 0} replies · ${item.score || 0} points. Join the conversation on Hacx.`;
      }
    } catch {}
  }
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      siteName: "Hacx",
      url:
        Number.isSafeInteger(id) && id > 0 ? `${origin}/?post=${id}` : origin,
      images: [`${origin}/icons/icon-512.png`],
    },
    twitter: {
      card: "summary",
      title,
      description,
      images: [`${origin}/icons/icon-512.png`],
    },
  };
}
export default async function Home({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const p = await searchParams,
    id = Number(p.post);
  const initialView =
    Number.isSafeInteger(id) && id > 0
      ? { screen: "post", id }
      : typeof p.user === "string"
        ? { screen: "profile", name: p.user }
        : {
            screen: typeof p.view === "string" ? p.view : "home",
            q: typeof p.q === "string" ? p.q : undefined,
          };
  const jar = await cookies();
  const initialFeed =
    homeFeed(Array.isArray(p.feed) ? p.feed[0] : p.feed) ||
    homeFeed(jar.get("hacx_home_feed")?.value) || "foryou";
  const initialItems = initialView.screen !== "home" || initialFeed === "following"
    ? []
    : initialFeed === "foryou"
      ? await frontPage().catch(() => [])
      : await upstream<number[]>(`https://hacker-news.firebaseio.com/v0/${initialFeed}stories.json`, 30000)
          .then((ids) => getItems(ids.slice(0, 24)))
          .catch(() => []);
  const initialItem =
    initialView.screen === "post" ? await getItem(id).catch(() => null) : null;
  return (
    <ClockProvider initialNow={Date.now()}>
      <Hacx
        initialView={initialView}
        initialItems={initialItems}
        initialFeed={initialFeed}
        initialItem={initialItem || undefined}
      />
    </ClockProvider>
  );
}
