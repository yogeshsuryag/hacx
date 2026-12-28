import { JsonLd, SiteHead } from "@/components/site-head";
import { MarketingPage } from "@/components/marketing";
import { breadcrumbJsonLd } from "@/lib/json-ld";
import { SITE_ORIGIN, pageMeta } from "@/lib/site";

const PATH = "/blog/how-hacx-keeps-hn-fast";
const TITLE = "How hacx keeps Hacker News fast on the web";
const DESCRIPTION =
  "A source-level walkthrough of how hacx retains tab state, caps cached threads, restores scroll position, serves system fonts, and handles offline reads as a PWA.";

const meta = pageMeta(PATH, TITLE, DESCRIPTION);

const blogPosting = {
  "@context": "https://schema.org",
  "@type": "BlogPosting",
  "@id": `${SITE_ORIGIN}${PATH}#post`,
  headline: TITLE,
  description: DESCRIPTION,
  url: `${SITE_ORIGIN}${PATH}`,
  mainEntityOfPage: `${SITE_ORIGIN}${PATH}`,
  datePublished: "2026-12-28",
  dateModified: "2026-12-28",
  author: { "@id": `${SITE_ORIGIN}/#organization` },
  publisher: { "@id": `${SITE_ORIGIN}/#organization` },
  about: { "@id": `${SITE_ORIGIN}/#app` },
  isPartOf: {
    "@type": "WebSite",
    "@id": `${SITE_ORIGIN}/#website`,
    name: "hacx",
    url: `${SITE_ORIGIN}/`,
  },
};

const breadcrumbs = breadcrumbJsonLd([
  { name: "hacx", path: "/" },
  { name: "Blog", path: "/blog" },
  { name: "How hacx keeps Hacker News fast", path: PATH },
]);

export default function HowHacxKeepsHnFastPage() {
  return (
    <>
      <SiteHead {...meta} />
      <JsonLd data={blogPosting} />
      <JsonLd data={breadcrumbs} />
      <MarketingPage title="How hacx keeps Hacker News fast">
        <p>
          Reading Hacker News in a mobile web app breaks down in predictable places: going back loses your scroll spot, switching tabs refetches stories you just read, and custom web fonts shift layouts on slow connections. Below is how hacx handles those parts in code today, along with what has and has not been verified on physical phones.
        </p>

        <h2>1. Bounded screen retention instead of unlimited tabs</h2>
        <p>
          In <code>lib/screen-cache.ts</code>, hacx keeps visited top-level tabs alive (<code>home</code>, <code>explore</code>, <code>find</code>, <code>bookmarks</code>, <code>notifications</code>, and <code>settings</code>) so switching back does not discard loaded pages. Detail screens (<code>post</code>, <code>reader</code>, and <code>profile</code>) are capped at the <strong>four most recent</strong> entries via <code>retainScreens()</code>; older ones are evicted so memory stays bounded.
        </p>
        <p>
          Discussion UI state (which comment subtrees are collapsed or expanded) is stored separately in an in-memory map capped at <strong>8 threads</strong> and <strong>500 IDs</strong> per thread (<code>setDiscussionUI()</code>).
        </p>

        <h2>2. Anchored scroll restoration</h2>
        <p>
          Instead of saving only <code>window.scrollY</code>, <code>captureScroll()</code> records the first visible <code>[data-item-id]</code> row below the active sticky <code>.page-header</code> and its pixel offset. When you return, <code>restoreScroll()</code> restores <code>window.scrollY</code> and nudges by the row delta only when it is under <code>120px</code>, avoiding sudden jumps if a hidden feed pane is still settling its layout.
        </p>

        <h2>3. Why For You skips server-side story HTML</h2>
        <p>
          In <code>app/feed/page.tsx</code>, public HN feeds (<code>top</code>, <code>new</code>, <code>best</code>, <code>ask</code>, <code>show</code>, and <code>job</code>) server-render up to 24 items right away. The <code>For You</code> feed does not: it ranks stories on your device using your local follows and signals. Rendering HN’s default order on the server and reshuffling it after hydration would create a visible layout shift, so <code>For You</code> intentionally starts from a loading state instead.
        </p>
        <p>
          Feed choices persist through explicit URL parameters (<code>lib/navigation.ts</code>) and a non-secret <code>hacx_home_feed</code> cookie, while legacy query URLs on <code>/</code> permanently redirect to <code>/feed</code>.
        </p>

        <h2>4. Careful service-worker caching</h2>
        <p>
          <code>public/sw.js</code> (<code>hacx-v10</code>) precaches the launch shell (<code>/</code>, <code>/feed</code>, icons, and manifest) and serves static assets (<code>.js</code>, <code>.css</code>, <code>.png</code>, <code>.svg</code>, <code>.woff</code>/<code>.woff2</code>) cache-first. For navigation and public HN data (<code>/api/hn</code>, <code>/api/preview</code>), it tries the network first and falls back to cache when offline or on <code>5xx</code> responses.
        </p>
        <p>
          Cache writes run in the background and are capped at <strong>300 entries</strong>, evicting older <code>/api/hn</code> responses while keeping shell files intact. Requests for <code>/api/account</code>, <code>/api/push</code>, <code>/api/social</code>, <code>/api/notifications</code>, auth routes, explicit refreshes, and <code>no-store</code>/<code>private</code> responses bypass the cache completely.
        </p>

        <h2>5. Platform system fonts</h2>
        <p>
          hacx uses a platform UI font stack rather than downloading externally hosted web fonts. That eliminates extra font requests, speeds up first paint, and prevents fallback-to-webfont text reflow. Reading text sits at 15px, author names at 14px, metadata at 13px, and inputs at 16px or larger to avoid mobile browser auto-zoom.
        </p>

        <h2>Honest verification limits</h2>
        <p>
          The behaviors above come from the repository source and automated unit/fixture tests. Per the project README, browser journeys run against a <strong>synthetic offline loopback fixture</strong> at desktop and phone-sized viewports — they do not prove installed PWA behavior on physical iPhones or Android phones. Live authenticated HN writes and real-device Web Push delivery also still require manual verification.
        </p>

        <p><a className="marketing-cta" href="/feed">Open the feed</a></p>
        <p>
          <a href="/blog/hacker-news-clients">Hacker News clients compared</a>
          {" · "}
          <a href="/blog/finding-old-hn-discussions">Finding old HN discussions</a>
          {" · "}
          <a href="/install">Install</a>
          {" · "}
          <a href="/privacy">Privacy</a>
        </p>
      </MarketingPage>
    </>
  );
}
