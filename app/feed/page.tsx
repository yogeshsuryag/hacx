import { cookies } from "next/headers";
import { FEED_PATH, homeFeed, viewFromSearchParams } from "@/lib/navigation";
import { isFixedTopSection } from "@/lib/top-feed";
import Hacx from "@/components/hacx";
import { ClockProvider } from "@/components/time";
import { getItem, getItems, upstream, plain } from "@/lib/hn";
import { SiteHead } from "@/components/site-head";
import { OG_IMAGE, SITE_DESCRIPTION, SITE_ORIGIN, SITE_TITLE, canonicalUrl } from "@/lib/site";

async function shareMeta(
  p: Record<string, string | string[] | undefined>,
  item?: Awaited<ReturnType<typeof getItem>> | null,
) {
  const id = Number(p.post),
    isPost = Number.isSafeInteger(id) && id > 0;
  let title = SITE_TITLE,
    description = SITE_DESCRIPTION;
  const view = Array.isArray(p.view) ? p.view[0] : p.view;
  if (!isPost && view === "find") {
    // Keep member identities and private tab state out of social previews.
    return {
      title: "Find founders, builders and investors on hacx",
      description: "Meet people from the Hacker News community through opt-in profiles and private introductions.",
      url: canonicalUrl("/connect"),
      image: OG_IMAGE,
      imageWidth: 1200,
      imageHeight: 630,
    };
  }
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
    url: isPost ? canonicalUrl(`${FEED_PATH}?post=${id}`) : canonicalUrl(FEED_PATH),
    image: isPost ? `${SITE_ORIGIN}/icons/icon-512.png` : OG_IMAGE,
    imageWidth: isPost ? 512 : 1200,
    imageHeight: isPost ? 512 : 630,
  };
}

async function currentTime() {
  return Date.now();
}

export default async function FeedPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const p = await searchParams;
  const initialView = viewFromSearchParams(p);
  const jar = await cookies();
  const initialNow = await currentTime();
  const initialFeed =
    homeFeed(Array.isArray(p.feed) ? p.feed[0] : p.feed) ||
    homeFeed(jar.get("hacx_home_feed")?.value) || "foryou";
  // For you is ranked on the device (follows + local signals), so server HTML
  // in HN order would be reshuffled right after hydration (a visible layout
  // shift). It starts from the loading state instead; other feeds stay SSR'd.
  const initialItems = initialView.screen !== "home" || initialFeed === "following" || initialFeed === "foryou" || isFixedTopSection(initialFeed)
    ? []
    : await upstream<number[] | null>(`https://hacker-news.firebaseio.com/v0/${initialFeed}stories.json`, 30000)
          .then((ids) => (Array.isArray(ids) ? getItems(ids.slice(0, 24)) : []))
          .catch(() => []);
  const initialItem =
    initialView.screen === "post" ? await getItem(initialView.id!).catch(() => null) : null;
  const meta = await shareMeta(p, initialItem);
  return (
    <>
      <SiteHead
        title={meta.title}
        description={meta.description}
        url={meta.url}
        image={meta.image}
        imageWidth={meta.imageWidth}
        imageHeight={meta.imageHeight}
        robots="noindex, follow"
      />
      <ClockProvider initialNow={initialNow}>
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
