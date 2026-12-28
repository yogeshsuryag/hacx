import { JsonLd, SiteHead } from "@/components/site-head";
import { MarketingPage } from "@/components/marketing";
import { breadcrumbJsonLd } from "@/lib/json-ld";
import { SITE_ORIGIN, pageMeta } from "@/lib/site";

const PATH = "/tech-news";
const TITLE = "Tech news for developers — curated HN discussions | hacx";
const DESCRIPTION =
  "A dated selection of engineering stories from Hacker News: primary sources paired with one substantive technical comment from each thread. No ads, no algorithmic outrage.";

const meta = pageMeta(PATH, TITLE, DESCRIPTION);

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "CollectionPage",
  "@id": `${SITE_ORIGIN}${PATH}#webpage`,
  url: `${SITE_ORIGIN}${PATH}`,
  name: TITLE,
  description: DESCRIPTION,
  datePublished: "2026-12-28",
  dateModified: "2026-12-28",
  isPartOf: {
    "@type": "WebSite",
    "@id": `${SITE_ORIGIN}/#website`,
    name: "hacx",
    url: `${SITE_ORIGIN}/`,
  },
  publisher: { "@id": `${SITE_ORIGIN}/#organization` },
  about: { "@id": `${SITE_ORIGIN}/#app` },
};

const breadcrumbs = breadcrumbJsonLd([
  { name: "hacx", path: "/" },
  { name: "Tech news", path: PATH },
]);

const STORIES = [
  {
    id: 51087429,
    title: "OpenSSH 10.7",
    source: "https://www.openssh.org/releasenotes.html",
    sourceLabel: "openssh.org",
    points: 348,
    comments: 82,
    by: "hellcow",
    commentId: 51088215,
    commentBy: "yayachiken",
    excerpt:
      "Raised the practical operational question around moving back to ECDSA: whether nonce reuse remains a realistic risk now that Linux fixed early boot urandom quirks, and what non-obvious guidance still applies.",
  },
  {
    id: 51080048,
    title: "M4 Max on Linux: up to 2.8× the battery life",
    source: "https://axxzywastaken.github.io/aurora-feed/",
    sourceLabel: "axxzywastaken.github.io",
    points: 709,
    comments: 343,
    by: "cwaffles",
    commentId: 51080388,
    commentBy: "kbuck",
    excerpt:
      "Noted that if the measurements hold up outside the author’s setup, Apple hardware running Linux becomes a much stronger daily driver for engineers who want Unix configurability without sacrificing battery life.",
  },
  {
    id: 51086990,
    title: "A SpaceX Odyssey: Hacking the Starlink User Terminal",
    source: "https://events.ccc.de/congress/2026/hub/en/event/40c3-3336-a-spacex-odyssey-hacking-the-starlink-user-terminal/",
    sourceLabel: "events.ccc.de",
    points: 159,
    comments: 21,
    by: "ersinesen",
    commentId: 51091115,
    commentBy: "george_max",
    excerpt:
      "Highlighted the disclosure response: SpaceX patched the issue the same day, paid $100k, and brought the researchers to Redmond to harden the stack with PAC, MDWE, and seccomp — far faster than typical router vendors.",
  },
  {
    id: 51085553,
    title: "Insecure RSA Keys in China's Passport-Issuing Certificates",
    source: "https://blog.hboeck.de/archives/911-Insecure-RSA-Keys-in-Chinas-Passport-issuing-certificates.html",
    sourceLabel: "blog.hboeck.de",
    points: 159,
    comments: 20,
    by: "hannob",
    commentId: 51086463,
    commentBy: "cube00",
    excerpt:
      "Questioned why the affected hostnames were not updated or redirected for the embedded CRL paths before asking the researcher not to disclose, given the mismatch was only in the path.",
  },
] as const;

export default function TechNewsPage() {
  return (
    <>
      <SiteHead {...meta} />
      <JsonLd data={jsonLd} />
      <JsonLd data={breadcrumbs} />
      <MarketingPage title="Tech news without the noise">
        <p>
          A dated digest of engineering stories and primary sources surfaced by Hacker News — selected for substance, paired with one real comment from each thread. No ads, no engagement bait, and no auto-generated summaries pretending to be news coverage.
        </p>
        <p><strong>Edition: 28 December 2026</strong> · Counts reflect public HN snapshots taken that day.</p>

        {STORIES.map(story => (
          <section key={story.id}>
            <h2><a href={story.source}>{story.title}</a></h2>
            <p>
              Source: <code>{story.sourceLabel}</code> ·{" "}
              <a href={`https://news.ycombinator.com/item?id=${story.id}`}>
                HN thread ({story.points} points, {story.comments} comments)
              </a>{" "}
              · submitted by <code>{story.by}</code>
            </p>
            <p>
              <strong>From the discussion</strong> (<code>{story.commentBy}</code>,{" "}
              <a href={`https://news.ycombinator.com/item?id=${story.commentId}`}>comment</a>):{" "}
              {story.excerpt}
            </p>
          </section>
        ))}

        <h2>Read live tech news in an X-style feed</h2>
        <p>
          Browse <code>Top</code>, <code>Latest</code>, and <code>For You</code> directly in <a href="/feed">hacx</a> with zero account required. Read articles inside the built-in reader and swipe straight to nested comments.
        </p>
        <p><a className="marketing-cta" href="/feed">Open the feed</a></p>
        <p>
          <a href="/ai">AI news for developers</a>
          {" · "}
          <a href="/startups">Startup news &amp; Show HN</a>
          {" · "}
          <a href="/connect">Connect with builders</a>
          {" · "}
          <a href="/blog/tech-twitter-alternative">Tech Twitter alternative</a>
        </p>
      </MarketingPage>
    </>
  );
}
