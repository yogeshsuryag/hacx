import { JsonLd, SiteHead } from "@/components/site-head";
import { MarketingPage } from "@/components/marketing";
import { breadcrumbJsonLd, softwareJsonLd } from "@/lib/json-ld";
import { ENTITY, FEATURES, SITE_DESCRIPTION, pageMeta } from "@/lib/site";

const meta = pageMeta("/about", "What is hacx? A Better Tech Twitter", SITE_DESCRIPTION);
const breadcrumbs = breadcrumbJsonLd([
  { name: "hacx", path: "/" },
  { name: "About", path: "/about" },
]);

export default function AboutPage() {
  return (
    <>
      <SiteHead {...meta} />
      <JsonLd data={softwareJsonLd({ aboutPage: true })} />
      <JsonLd data={breadcrumbs} />
      <MarketingPage title="What is hacx?">
        <p>{ENTITY}</p>
        <h2>Who is hacx for?</h2>
        <p>
          People who read Hacker News, especially on a phone, and people on tech Twitter who are tired of the noise and want a quieter way to follow high-signal tech stories and the discussion around them. If you like the feel of X but want the stories and comments of Hacker News, hacx is for you.
        </p>
        <h2>What does “a better tech Twitter” mean?</h2>
        <p>
          It means a quieter way to follow tech news, not a public microblogging network. Hacker News supplies the community-voted stories and comments; hacx presents them in an X-style layout with no ad feed. Optional private connections happen through <a href="/feed?view=find" rel="nofollow">Find</a> (no story needed) or story-based Compare notes.
        </p>
        <h2>What can you do in hacx?</h2>
        <ul>{FEATURES.map(item => <li key={item}>{item}</li>)}</ul>
        <h2>How does hacx relate to Hacker News?</h2>
        <p>
          Stories and comments come from Hacker News. Upvotes (shown as heart icons) and replies write to Hacker News through your own account. Find and Compare notes live on hacx only and never post to Hacker News. The official site stays at <a href="https://news.ycombinator.com/">news.ycombinator.com</a>, and its guidelines apply to what you post there.
        </p>
        <h2>What hacx is not</h2>
        <ul>
          <li>Members choose their own roles on Find. Check a profile before sharing sensitive details.</li>
          <li>Not the 1997 Doom total conversion called <a href="https://www.mobygames.com/game/42197/hacx/">Hacx</a>, and not HacxGPT.</li>
        </ul>
        <h2>How do I install it?</h2>
        <p>
          hacx is a web app. Open hacx.tech in Safari on iPhone or Chrome on Android and add it to your home screen. There is no app-store listing. Step by step: <a href="/install">install guide</a>.
        </p>
        <p>
          <a href="/connect">Connect</a>
          {" · "}
          <a href="/tech-news">Tech news</a>
          {" · "}
          <a href="/ai">AI news</a>
          {" · "}
          <a href="/startups">Startups</a>
          {" · "}
          <a href="/blog">Blog</a>
          {" · "}
          <a href="/faq">FAQ</a>
          {" · "}
          <a href="/install">Install</a>
          {" · "}
          <a href="/privacy">Privacy</a>
          {" · "}
          <a href="/feed">Open the feed</a>
          {" · "}
          <a href="/feed?view=find" rel="nofollow">Find</a>
        </p>
        <p className="marketing-fine">Not affiliated with Y Combinator or X.</p>
      </MarketingPage>
    </>
  );
}
