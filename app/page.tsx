import { cookies } from "next/headers";
import { homeFeed, viewFromSearchParams } from "@/lib/navigation";
import Hacx from "@/components/hacx";
import { ClockProvider } from "@/components/time";
import { getItem, getItems, upstream, plain } from "@/lib/hn";
import { JsonLd, SiteHead } from "@/components/site-head";
import { SeoLanding } from "@/components/seo-landing";
import { softwareJsonLd } from "@/lib/json-ld";
import { OG_IMAGE, SITE_DESCRIPTION, SITE_ORIGIN, SITE_TITLE, canonicalUrl } from "@/lib/site";

async function shareMeta(
  p: Record<string, string | string[] | undefined>,
  item?: Awaited<ReturnType<typeof getItem>> | null,
) {
  const id = Number(p.post),
    isPost = Number.isSafeInteger(id) && id > 0;
  let title = SITE_TITLE,
    description = SITE_DESCRIPTION;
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
    url: isPost ? canonicalUrl(`/?post=${id}`) : canonicalUrl("/"),
    image: isPost ? `${SITE_ORIGIN}/icons/icon-512.png` : OG_IMAGE,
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
  const meta = await shareMeta(p, initialItem);
  const home = initialView.screen === "home";
  return (
    <>
      <SiteHead title={meta.title} description={meta.description} url={meta.url} image={meta.image} />
      {home && <JsonLd data={softwareJsonLd()} />}
      {home && <SeoLanding />}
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
