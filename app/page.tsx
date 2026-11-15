import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { homeFeed, viewFromSearchParams } from "@/lib/navigation";
import Hacx from "@/components/hacx";
import { ClockProvider } from "@/components/time";
import { getItem, getItems, upstream, plain, frontPage } from "@/lib/hn";
async function requestOrigin() {
  if (process.env.HACX_ORIGIN) return new URL(process.env.HACX_ORIGIN).origin;
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") || requestHeaders.get("host") || "localhost:3000";
  const protocol = requestHeaders.get("x-forwarded-proto") || "https";
  return new URL(`${protocol}://${host.split(",")[0].trim()}`).origin;
}
export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const p = await searchParams,
    origin = await requestOrigin(),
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
  const p = await searchParams;
  const initialView = viewFromSearchParams(p);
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
    initialView.screen === "post" ? await getItem(initialView.id!).catch(() => null) : null;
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
