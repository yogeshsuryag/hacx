import { JsonLd, SiteHead } from "@/components/site-head";
import { MarketingPage } from "@/components/marketing";
import { SITE_ORIGIN, pageMeta } from "@/lib/site";

const PATH = "/connect";
const TITLE = "hacx Find: Meet founders, builders and investors on Hacker News";
const DESCRIPTION =
  "Meet founders, builders and investors on Hacker News with hacx Find. Browse opt-in profiles by topic, role, stage or shared fit and send a private introduction.";

const meta = pageMeta(PATH, TITLE, DESCRIPTION);

const EXAMPLES = [
  { label: "Founder listing", text: "Looking for a design partner for a developer-tools beta." },
  { label: "Investor listing", text: "Pre-seed investor in developer tools and open source." },
  { label: "Builder listing", text: "Open to a founding engineer role at a seed-stage AI team." },
  {
    label: "Introduction",
    text: "Hi — I saw your listing about design partners. I build payment infrastructure and would value 20 minutes to compare notes.",
  },
] as const;

const SECTIONS = [
  {
    q: "How does hacx Find work?",
    a: "Find is hacx’s directory for meeting founders, investors and builders from the Hacker News community. Anyone can browse opt-in public profiles and filter by topic, role, stage or shared fit. Save profiles you want to revisit. Roles are self-reported, and you do not need a story to take part.",
  },
  {
    q: "Who can publish a listing?",
    a: "Signed-in Hacker News users can publish, edit or remove their own listing. Choose Founder, Investor or Builder, pick topics and stages, and say what you are building and what you are looking for. Company and website are optional.",
  },
  {
    q: "How do private introductions work?",
    a: "Send a listed profile a private introduction of up to 360 characters. The recipient accepts before either person can message. You can withdraw a pending introduction, decline one you receive, disconnect from the conversation or block someone.",
  },
  {
    q: "What are examples of specific asks?",
    a: "Good listings and introductions say exactly what you want:",
    examples: EXAMPLES,
  },
  {
    q: "Is hacx Find part of Hacker News?",
    a: "No. Find is Hacx-only. Listings and introductions are not posted to Hacker News, and Find is separate from story-based Compare notes.",
  },
] as const;

const connectJsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebPage",
      "@id": `${SITE_ORIGIN}${PATH}#webpage`,
      "url": `${SITE_ORIGIN}${PATH}`,
      "name": TITLE,
      "description": DESCRIPTION,
      "isPartOf": {
        "@type": "WebSite",
        "@id": `${SITE_ORIGIN}/#website`,
        "name": "hacx",
        "url": `${SITE_ORIGIN}/`,
      },
      "about": { "@id": `${SITE_ORIGIN}/#app` },
      "publisher": { "@id": `${SITE_ORIGIN}/#organization` },
      "inLanguage": "en",
    },
    {
      "@type": "FAQPage",
      "@id": `${SITE_ORIGIN}${PATH}#faq`,
      "url": `${SITE_ORIGIN}${PATH}`,
      "isPartOf": { "@id": `${SITE_ORIGIN}${PATH}#webpage` },
      "mainEntity": SECTIONS.map(section => ({
        "@type": "Question",
        "name": section.q,
        "acceptedAnswer": {
          "@type": "Answer",
          "text": "examples" in section
            ? `${section.a} ${section.examples.map(example => `${example.label}: “${example.text}”`).join(" ")}`
            : section.a,
        },
      })),
    },
  ],
};

export default function ConnectPage() {
  return (
    <>
      <SiteHead {...meta} />
      <JsonLd data={connectJsonLd} />
      <MarketingPage title="Meet founders, builders and investors on Hacker News">
        <p>
          hacx Find helps people in the Hacker News community meet founders, investors and builders
          through opt-in public profiles and private introductions.
        </p>
        {SECTIONS.map(section => (
          <section key={section.q}>
            <h2>{section.q}</h2>
            <p>{section.a}</p>
            {"examples" in section && (
              <ul>
                {section.examples.map(example => (
                  <li key={example.label}>
                    <strong>{example.label}:</strong> “{example.text}”
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
        <p><a className="marketing-cta" href="/feed?view=find">Open Find</a></p>
        <p className="marketing-fine">Not affiliated with Y Combinator or X.</p>
      </MarketingPage>
    </>
  );
}
