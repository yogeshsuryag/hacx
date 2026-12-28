import { JsonLd, SiteHead } from "@/components/site-head";
import { MarketingPage } from "@/components/marketing";
import { breadcrumbJsonLd, faqJsonLd } from "@/lib/json-ld";
import { FAQ, pageMeta } from "@/lib/site";

const meta = pageMeta(
  "/faq",
  "hacx FAQ: A Better Tech Twitter",
  "Answers about hacx: Hacker News in an X-style feed, heart upvotes, Find introductions, Compare notes, sign-in safety and iPhone/Android install.",
);
const breadcrumbs = breadcrumbJsonLd([
  { name: "hacx", path: "/" },
  { name: "FAQ", path: "/faq" },
]);

export default function FaqPage() {
  return (
    <>
      <SiteHead {...meta} />
      <JsonLd data={faqJsonLd()} />
      <JsonLd data={breadcrumbs} />
      <MarketingPage title="hacx FAQ">
        {FAQ.map(item => (
          <section key={item.q}>
            <h2>{item.q}</h2>
            <p>{item.a}</p>
          </section>
        ))}
        <h2>Still have a question?</h2>
        <p>
          Read <a href="/about">What is hacx?</a>, the <a href="/connect">connect guide</a>, the <a href="/install">install guide</a> and the <a href="/privacy">privacy page</a>, or browse <a href="/feed?view=find" rel="nofollow">Find</a>. The official Hacker News guidelines are at <a href="https://news.ycombinator.com/newsguidelines.html">news.ycombinator.com/newsguidelines.html</a>.
        </p>
      </MarketingPage>
    </>
  );
}
