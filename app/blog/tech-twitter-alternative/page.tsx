import { JsonLd, SiteHead } from "@/components/site-head";
import { MarketingPage } from "@/components/marketing";
import { breadcrumbJsonLd } from "@/lib/json-ld";
import { ENTITY, FEATURES, SITE_ORIGIN, SUPPORTING, pageMeta } from "@/lib/site";

const PATH = "/blog/tech-twitter-alternative";
const TITLE = "A quieter tech Twitter alternative: hacx";
const DESCRIPTION =
  "hacx puts Hacker News stories and discussions in a free, ad-free X-style feed. A quieter tech feed you can install from the browser as a web app.";

const meta = pageMeta(PATH, TITLE, DESCRIPTION);

const blogPosting = {
  "@context": "https://schema.org",
  "@type": "BlogPosting",
  "@id": `${SITE_ORIGIN}${PATH}#post`,
  headline: TITLE,
  description: DESCRIPTION,
  url: `${SITE_ORIGIN}${PATH}`,
  mainEntityOfPage: `${SITE_ORIGIN}${PATH}`,
  datePublished: "2026-12-10",
  dateModified: "2026-12-10",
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
  { name: "A quieter tech Twitter alternative", path: PATH },
]);

export default function TechTwitterAlternativePage() {
  return (
    <>
      <SiteHead {...meta} />
      <JsonLd data={blogPosting} />
      <JsonLd data={breadcrumbs} />
      <MarketingPage title="A quieter tech Twitter alternative">
        <p>{ENTITY}</p>
        <h2>Tech news, without the noise</h2>
        <p>
          Tech Twitter is where a lot of people follow technology news, but it can be loud. hacx is
          built for reading tech news in a calmer way. The stories and discussion come from Hacker
          News, where the community votes on what rises, and hacx presents them in a feed that feels
          like X. If you like the feel of X but want the stories and comments of Hacker News, hacx is
          for you.
        </p>
        <h2>Hacker News in an X-style feed</h2>
        <p>{SUPPORTING}</p>
        <ul>{FEATURES.map(item => <li key={item}>{item}</li>)}</ul>
        <h2>Free, with no ads</h2>
        <p>
          hacx is free and has no ad feed. It is not a social network: you read, bookmark and reply to
          Hacker News, and you do not build an audience or post your own updates. You can read it
          alongside tech Twitter or instead of scrolling it.
        </p>
        <h2>A web app you install from the browser</h2>
        <p>
          hacx is a progressive web app. Open hacx.tech in Safari on iPhone or Chrome on Android and add
          it to your home screen. There is no app-store listing. Step by step: <a href="/install">install guide</a>.
        </p>
        <p><a className="marketing-cta" href="/feed">Open the feed</a></p>
        <p>
          <a href="/blog/hacker-news-clients">Hacker News clients compared</a>
          {" · "}
          <a href="/about">About hacx</a>
          {" · "}
          <a href="/faq">FAQ</a>
          {" · "}
          <a href="/install">Install</a>
        </p>
        <p className="marketing-fine">Not affiliated with Y Combinator or X.</p>
      </MarketingPage>
    </>
  );
}
