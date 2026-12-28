import { JsonLd, SiteHead } from "@/components/site-head";
import { MarketingPage } from "@/components/marketing";
import { breadcrumbJsonLd } from "@/lib/json-ld";
import { pageMeta } from "@/lib/site";

const meta = pageMeta(
  "/blog",
  "hacx blog: Hacker News clients and a quieter tech feed",
  "Short reads about hacx: how it compares with other Hacker News clients, and what it offers as a quieter tech Twitter alternative.",
);
const breadcrumbs = breadcrumbJsonLd([
  { name: "hacx", path: "/" },
  { name: "Blog", path: "/blog" },
]);

export default function BlogIndexPage() {
  return (
    <>
      <SiteHead {...meta} />
      <JsonLd data={breadcrumbs} />
      <MarketingPage title="Blog">
        <h2><a href="/blog/hacker-news-clients">Hacker News clients compared</a></h2>
        <p>hacx, HACK, Octal, Harmonic and Hacki side by side: platform, price and key features, from each app’s own store listing.</p>
        <h2><a href="/blog/tech-twitter-alternative">A quieter tech Twitter alternative</a></h2>
        <p>What hacx offers: Hacker News in a free, ad-free X-style feed, installable from the browser as a web app.</p>
        <h2><a href="/blog/finding-old-hn-discussions">How to find old Hacker News discussions</a></h2>
        <p>Five reproducible, logged-out HN archive searches checked on 28 December 2026 — exact queries, sample threads, and real indexing gaps.</p>
        <h2><a href="/blog/how-hacx-keeps-hn-fast">How hacx keeps Hacker News fast</a></h2>
        <p>A source-level walkthrough of screen retention, anchored scroll restoration, For You loading, service-worker caching, and system fonts.</p>
        <h2>Topic digests</h2>
        <p>
          <a href="/tech-news">Tech news for developers</a>
          {" · "}
          <a href="/ai">AI news for developers</a>
          {" · "}
          <a href="/startups">Startup news &amp; Show HN</a>
          {" · "}
          <a href="/connect">AI community &amp; Find</a>
        </p>
        <p>
          <a href="/about">About hacx</a>
          {" · "}
          <a href="/faq">FAQ</a>
          {" · "}
          <a href="/install">Install</a>
        </p>
      </MarketingPage>
    </>
  );
}
