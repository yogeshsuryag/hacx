import { JsonLd, SiteHead } from "@/components/site-head";
import { MarketingPage } from "@/components/marketing";
import { breadcrumbJsonLd } from "@/lib/json-ld";
import { SITE_ORIGIN, pageMeta } from "@/lib/site";

const PATH = "/connect";
const TITLE = "Meet founders, builders and investors on hacx Find";
const DESCRIPTION =
  "Find founders, builders and investors from the Hacker News community. Browse public profiles by topic and startup stage, then send a private introduction.";

const meta = pageMeta(PATH, TITLE, DESCRIPTION);

const EXAMPLES = [
  { label: "Founder listing", text: "Looking for a design partner for a developer-tools beta." },
  { label: "Investor listing", text: "Pre-seed investor in developer tools and open source." },
  { label: "Builder listing", text: "Open to a founding engineer role at a seed-stage AI team." },
  {
    label: "Introduction",
    text: "We run 40 test suites on every deploy. Could we try your beta on one of them this week and share the results?",
  },
] as const;

const SECTIONS = [
  {
    q: "How does hacx Find work?",
    a: "Anyone can browse opt-in public profiles and filter by topic, role or startup stage. Active signals show who is hiring, raising funds or looking for collaborators. If you publish a profile, choose Shared focus to see people with an interest in common and compatible stage preferences. Roles are self-reported.",
  },
  {
    q: "Who can publish a listing?",
    a: "Signed-in Hacker News users can publish, edit or remove their own listing. Choose Founder, Investor or Builder, pick your topics and describe what you work on and who you want to meet. You can add work links and share when you are available. Signals for fundraising, hiring, co-founders and design partners expire automatically.",
  },
  {
    q: "How do private introductions work?",
    a: "Sign in to send someone a private introduction of up to 360 characters. You can introduce yourself without publishing a profile. The recipient accepts before either person can message. You can withdraw a pending introduction, decline one you receive, disconnect from the conversation or block someone.",
  },
  {
    q: "What are examples of specific asks?",
    a: "A useful introduction suggests a concrete next step.",
    examples: EXAMPLES,
  },
  {
    q: "Is hacx Find part of Hacker News?",
    a: "Find runs on hacx. Profiles and private messages are not posted to Hacker News. Find is separate from story-based Compare notes.",
  },
  {
    q: "Who uses hacx Find for AI, startup, and indie builder connections?",
    a: "Builders looking for a quieter AI builder community, indie builders seeking design partners, and founders looking to meet technical founders or AI engineers can list self-reported topics and startup stages. Browse public tech news, AI news, and Show HN launches first, then send an opt-in private introduction only when there is a concrete reason to talk.",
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

const breadcrumbs = breadcrumbJsonLd([
  { name: "hacx", path: "/" },
  { name: "Connect", path: PATH },
]);

export default function ConnectPage() {
  return (
    <>
      <SiteHead {...meta} />
      <JsonLd data={connectJsonLd} />
      <JsonLd data={breadcrumbs} />
      <MarketingPage title="Meet founders, builders and investors">
        <p>
          Use hacx Find to meet people from the Hacker News community. Start with a profile, send a private introduction and chat one-to-one if they accept.
        </p>
        <p><a className="marketing-cta" href="/feed?view=find" rel="nofollow">Open Find</a></p>
        {SECTIONS.map(section => (
          <section key={section.q}>
            <h2>{section.q}</h2>
            <p>{section.a}</p>
            {"examples" in section && (
              <ul>
                {section.examples.map(example => (
                  <li key={example.label}>
                    <strong>{example.label}</strong> · “{example.text}”
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
        <p>Read <a href="/privacy">how hacx handles profiles and messages</a>.</p>
        <p className="marketing-fine">Not affiliated with Y Combinator or X.</p>
      </MarketingPage>
    </>
  );
}
