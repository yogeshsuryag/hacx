import { cookies, headers } from "next/headers";
import { homeFeed, viewFromSearchParams } from "@/lib/navigation";
import Hacx from "@/components/hacx";
import { ClockProvider } from "@/components/time";
import { getItem, getItems, upstream, plain } from "@/lib/hn";
async function requestOrigin() {
  if (process.env.HACX_ORIGIN) return new URL(process.env.HACX_ORIGIN).origin;
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") || requestHeaders.get("host") || "localhost:3000";
  const protocol = requestHeaders.get("x-forwarded-proto") || "https";
  return new URL(`${protocol}://${host.split(",")[0].trim()}`).origin;
}
async function shareMeta(
  p: Record<string, string | string[] | undefined>,
  origin: string,
  item?: Awaited<ReturnType<typeof getItem>> | null,
) {
  const id = Number(p.post),
    isPost = Number.isSafeInteger(id) && id > 0;
  let title = "Hacx",
    description = "Hacker News";
  if (isPost) {
    try {
      const post = item !== undefined ? item : await getItem(id);
      if (post) {
        title = `${plain(post.title || "A Hacker News conversation")} — Hacx`;
        description =
          plain(post.text || "").slice(0, 180) ||
          `${post.descendants || 0} replies · ${post.score || 0} points. Join the conversation on Hacx.`;
      }
    } catch {}
  }
  return {
    title,
    description,
    url: isPost ? `${origin}/?post=${id}` : origin,
    image: `${origin}/icons/icon-512.png`,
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
  // For you is ranked on the device (follows + local signals), so server HTML
  // in HN order would be reshuffled right after hydration (a visible layout
  // shift). It starts from the loading state instead; other feeds stay SSR'd.
  const initialItems = initialView.screen !== "home" || initialFeed === "following" || initialFeed === "foryou"
    ? []
    : await upstream<number[]>(`https://hacker-news.firebaseio.com/v0/${initialFeed}stories.json`, 30000)
          .then((ids) => getItems(ids.slice(0, 24)))
          .catch(() => []);
  const initialItem =
    initialView.screen === "post" ? await getItem(initialView.id!).catch(() => null) : null;
  const meta = await shareMeta(p, await requestOrigin(), initialItem);
  return (
    <>
      <title>{meta.title}</title>
      <meta name="description" content={meta.description} />
      <meta property="og:title" content={meta.title} />
      <meta property="og:description" content={meta.description} />
      <meta property="og:url" content={meta.url} />
      <meta property="og:image" content={meta.image} />
      <meta name="twitter:title" content={meta.title} />
      <meta name="twitter:description" content={meta.description} />
      <meta name="twitter:image" content={meta.image} />
      <ClockProvider initialNow={Date.now()}>
        <Hacx
          initialView={initialView}
          initialItems={initialItems}
          initialFeed={initialFeed}
          initialItem={initialItem || undefined}
        />
      </ClockProvider>
    </>
  );
}
