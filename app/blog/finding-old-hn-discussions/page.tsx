import { JsonLd, SiteHead } from "@/components/site-head";
import { MarketingPage } from "@/components/marketing";
import { breadcrumbJsonLd } from "@/lib/json-ld";
import { SITE_ORIGIN, pageMeta } from "@/lib/site";

const PATH = "/blog/finding-old-hn-discussions";
const TITLE = "How to find old Hacker News discussions reliably";
const DESCRIPTION =
  "Five reproducible, logged-out Hacker News archive searches checked on 28 December 2026 — exact queries, useful threads, and real indexing gaps.";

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
  { name: "Finding old HN discussions", path: PATH },
]);

const QUERIES = [
  {
    topic: "Infrastructure trade-offs",
    query: "sqlite production wal",
    hits: 9,
    title: "SQLite in Production: Optimizing WAL Mode, Concurrency, and VFS Layers",
    date: "2026-07-29",
    by: "ankitg12",
    points: 260,
    comments: 77,
    id: 49094346,
    note: "Clean technical hit, followed by a 2021 walkthrough (id 27237919, 83 points). Exact multi-word matching kept total hits small (9), so broader queries like “sqlite wal” will surface more threads.",
  },
  {
    topic: "Show HN launch lessons",
    query: "Show HN launch lessons",
    hits: 45,
    title: "Slonbase update: Lessons from the Show HN launch, trade-offs, and what's next",
    date: "2026-11-10",
    by: "ayeshrodz",
    points: 2,
    comments: 0,
    id: 50435281,
    note: "Relevance ranking put a recent 2-point post above older threads with comments. Sorting or filtering by discussion volume helps avoid quiet follow-ups when you want practitioner feedback.",
  },
  {
    topic: "Pricing debates",
    query: "saas pricing mistakes",
    hits: 16,
    title: "SaaS Pricing: Our Big Free Plan Mistake",
    date: "2015-06-29",
    by: "AliCollins",
    points: 57,
    comments: 52,
    id: 9798726,
    note: "All three top hits were reposts of the same 2015 Hubstaff article — and the top result points to a legacy stfi.re proxy URL that frequently breaks over time. Expect duplicate submissions and link rot on older topics.",
  },
  {
    topic: "Open-source maintenance",
    query: "open source maintainer burnout",
    hits: 12,
    title: "Saying 'No' to burnout as an open source maintainer",
    date: "2020-02-09",
    by: "geerlingguy",
    points: 3,
    comments: 0,
    id: 22283850,
    note: "Two of the top three hits were identical links submitted two days apart (3 points vs 2 points). The thread with comments sat higher only as an Ask HN on monetization (id 32095836, 5 comments).",
  },
  {
    topic: "Database outage post-mortems",
    query: "post-mortem outage database",
    hits: 7,
    title: "Postmortem of database outage of January 31",
    date: "2017-02-10",
    by: "mbrain",
    points: 377,
    comments: 257,
    id: 13619714,
    note: "Hyphenation splits results: querying “post-mortem” missed threads written as “postmortem” except where the word appeared elsewhere, leaving only 7 total matches. Retry without hyphens when searching incidents.",
  },
] as const;

export default function FindingOldHnDiscussionsPage() {
  return (
    <>
      <SiteHead {...meta} />
      <JsonLd data={blogPosting} />
      <JsonLd data={breadcrumbs} />
      <MarketingPage title="How to find old Hacker News discussions">
        <p>
          Before picking a database, setting pricing, or launching on Show HN, it is worth checking what engineers already argued about the last time someone tried it. Public search on Hacker News works logged out — no account required — and stays separate from the live <code>For You</code>, <code>Latest</code>, and <code>Top</code> feeds.
        </p>
        <p>
          On <strong>28 December 2026</strong>, I ran five logged-out public queries against the Algolia HN Search API (<code>tags=story</code>, 3 results per query) to record exact hit counts, top threads, and where archive search falls short.
        </p>

        <h2>Five reproducible queries (checked 2026-12-28)</h2>
        {QUERIES.map(item => (
          <section key={item.query}>
            <h3>{item.topic}: <code>{item.query}</code> ({item.hits} total hits)</h3>
            <p>
              Sample thread:{" "}
              <a href={`https://news.ycombinator.com/item?id=${item.id}`}>
                {item.title}
              </a>{" "}
              ({item.date}, by <code>{item.by}</code>, {item.points} points, {item.comments} comments).
            </p>
            <p>{item.note}</p>
          </section>
        ))}

        <h2>Reading long threads without losing your place</h2>
        <p>
          Once you find a relevant thread in hacx Explore, open it alongside the built-in reader mode to scan article headings from a contents menu, collapse noisy subtrees, and save useful discussions as local bookmarks (synced when signed in). hacx retains scroll position anchored to the visible row when you jump between search results and threads.
        </p>

        <h2>Real limits to expect</h2>
        <ul>
          <li><strong>Indexing delays and narrow matching:</strong> search uses Algolia’s index, so brand-new items can lag and punctuation (like <code>post-mortem</code> vs <code>postmortem</code>) shrinks result sets sharply.</li>
          <li><strong>Duplicate submissions:</strong> popular essays appear multiple times with comments split across different IDs.</li>
          <li><strong>External link rot:</strong> older high-point stories often point to dead domains or defunct URL proxies, even though the HN comments survive.</li>
          <li><strong>Deleted or moderated comments:</strong> deleted text leaves gaps in older debates.</li>
        </ul>

        <p><a className="marketing-cta" href="/feed">Try Explore in the feed</a></p>
        <p>
          <a href="/blog/tech-twitter-alternative">A quieter tech Twitter alternative</a>
          {" · "}
          <a href="/blog/how-hacx-keeps-hn-fast">How hacx keeps HN fast</a>
          {" · "}
          <a href="/about">About hacx</a>
          {" · "}
          <a href="/faq">FAQ</a>
        </p>
      </MarketingPage>
    </>
  );
}
