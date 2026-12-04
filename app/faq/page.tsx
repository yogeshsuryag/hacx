import { JsonLd, SiteHead } from "@/components/site-head";
import { MarketingPage } from "@/components/marketing";
import { faqJsonLd } from "@/lib/json-ld";
import { FAQ, pageMeta } from "@/lib/site";

const meta = pageMeta(
  "/faq",
  "HacX FAQ: A Better Tech Twitter",
  "Is it safe to sign in? How do you install HacX on iPhone or Android? Answers about HacX, a better tech Twitter for Hacker News.",
);

export default function FaqPage() {
  return (
    <>
      <SiteHead {...meta} />
      <JsonLd data={faqJsonLd()} />
      <MarketingPage title="HacX FAQ">
        {FAQ.map(item => (
          <section key={item.q}>
            <h2>{item.q}</h2>
            <p>{item.a}</p>
          </section>
        ))}
        <h2>Still have a question?</h2>
        <p>
          Read <a href="/about">What is HacX?</a>, the <a href="/install">install guide</a> and the <a href="/privacy">privacy page</a>. The official Hacker News guidelines are at <a href="https://news.ycombinator.com/newsguidelines.html">news.ycombinator.com/newsguidelines.html</a>.
        </p>
      </MarketingPage>
    </>
  );
}
