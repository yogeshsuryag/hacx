import { JsonLd, SiteHead } from "@/components/site-head";
import { MarketingPage } from "@/components/marketing";
import { breadcrumbJsonLd } from "@/lib/json-ld";
import { SITE_ORIGIN, pageMeta } from "@/lib/site";

const PATH = "/startups";
const TITLE = "Startup news & Show HN launches — What builders shipped | hacx";
const DESCRIPTION =
  "What builders shipped: a dated review of Show HN launches with primary links, community feedback, and open gaps reported in the Hacker News comments.";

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
  { name: "Startups & Show HN", path: PATH },
]);

const LAUNCHES = [
  {
    id: 51059526,
    title: "Show HN: Touch screens for Home Assistant – esphome / lvgl",
    source: "https://github.com/MaxGramser/homeassistant_espscreen",
    sourceLabel: "github.com",
    points: 257,
    comments: 67,
    by: "tuct",
    date: "2026-12-26",
    commentId: 51060708,
    commentBy: "balloob",
    summary:
      "Open-source ESPHome + LVGL interface for dedicated Home Assistant touch screens. Home Assistant founder Paulus Schoutsen (balloob) joined the thread, pointing out that open local data access lets hardware hackers build custom interfaces directly. Readers also shared alternative routes like flashing LineageOS on older tablets.",
  },
  {
    id: 51051890,
    title: "Show HN: Rogue – Edit open-weight language models without using a refusal vector",
    source: "https://github.com/italianconcerto/roguelm",
    sourceLabel: "github.com",
    points: 97,
    comments: 16,
    by: "johnnysilicio",
    date: "2026-12-25",
    commentId: 51059649,
    commentBy: "erdesigns",
    summary:
      "Developer tool for editing open-weight language models without relying on a refusal vector. Main early gap noted in the comments: readers asked for clearer conceptual documentation beyond the README and concrete notes on unintended side effects when rotating concept directions.",
  },
  {
    id: 51051252,
    title: "Show HN: Rejigged – New designs from Technic sets you already own",
    source: "https://rejigged.app/",
    sourceLabel: "rejigged.app",
    points: 93,
    comments: 26,
    by: "watersb1323",
    date: "2026-12-25",
    commentId: 51054409,
    commentBy: "dpedu",
    summary:
      "Consumer web app that generates alternate builds from existing LEGO Technic parts lists. Early users praised the free trial output (a moving dragonfly from set 42004-1) and flagged two clear next steps: downloadable PDF build instructions and differentiation against established human-authored MOC marketplaces.",
  },
] as const;

export default function StartupsPage() {
  return (
    <>
      <SiteHead {...meta} />
      <JsonLd data={jsonLd} />
      <JsonLd data={breadcrumbs} />
      <MarketingPage title="What builders shipped">
        <p>
          An occasional field report of early-stage tools and Show HN launches on Hacker News — what builders put out, what users actually liked, and the first limitation or request surfaced in the thread. Counts reflect public snapshots; we do not imply endorsement or affiliation with any listed project.
        </p>
        <p><strong>Edition #1 · 28 December 2026</strong></p>

        {LAUNCHES.map(launch => (
          <section key={launch.id}>
            <h2><a href={launch.source}>{launch.title}</a></h2>
            <p>
              Source: <code>{launch.sourceLabel}</code> · posted {launch.date} by <code>{launch.by}</code> ·{" "}
              <a href={`https://news.ycombinator.com/item?id=${launch.id}`}>
                HN thread ({launch.points} points, {launch.comments} comments)
              </a>
            </p>
            <p>
              {launch.summary}{" "}
              (<a href={`https://news.ycombinator.com/item?id=${launch.commentId}`}>comment by <code>{launch.commentBy}</code></a>)
            </p>
          </section>
        ))}

        <h2>Meet founders and technical builders</h2>
        <p>
          Shipping something early? Publish an opt-in Founder, Builder, or Investor listing on <a href="/connect">hacx Find</a> with an expiring signal for design partners, hiring, or fundraising. Private introductions stay closed until the recipient accepts.
        </p>
        <p><a className="marketing-cta" href="/feed?feed=show" rel="nofollow">Browse Show HN live</a></p>
        <p>
          <a href="/tech-news">Tech news for developers</a>
          {" · "}
          <a href="/ai">AI news for developers</a>
          {" · "}
          <a href="/connect">Connect on Find</a>
          {" · "}
          <a href="/blog/finding-old-hn-discussions">Research past launches</a>
        </p>
      </MarketingPage>
    </>
  );
}
