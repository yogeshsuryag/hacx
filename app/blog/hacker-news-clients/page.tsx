import { JsonLd, SiteHead } from "@/components/site-head";
import { MarketingPage } from "@/components/marketing";
import { breadcrumbJsonLd } from "@/lib/json-ld";
import { SITE_ORIGIN, pageMeta } from "@/lib/site";

const PATH = "/blog/hacker-news-clients";
const TITLE = "Hacker News clients compared: hacx, HACK, Octal, Harmonic and Hacki";
const DESCRIPTION =
  "A neutral comparison of five Hacker News clients: hacx, HACK, Octal, Harmonic and Hacki. Platform, price and key features, taken from each app’s own store page.";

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
  { name: "Hacker News clients compared", path: PATH },
]);

export default function HackerNewsClientsPage() {
  return (
    <>
      <SiteHead {...meta} />
      <JsonLd data={blogPosting} />
      <JsonLd data={breadcrumbs} />
      <MarketingPage title="Hacker News clients compared">
        <p>
          There are several good ways to read Hacker News on a phone. This page compares hacx with four
          popular clients: HACK, Octal, Harmonic and Hacki. The facts about the other apps come from
          each app’s own store listing, linked below. Every one of them is a capable reader, and the
          right choice depends mostly on your platform and how much you like to customize.
        </p>
        <h2>At a glance</h2>
        <ul>
          <li><strong>hacx</strong>: web app (PWA) for any modern browser on iPhone, Android and desktop. Free, no ads. Hacker News in an X-style feed, with For You, Latest and Top, and an in-app article reader with the discussion a swipe away.</li>
          <li><strong>HACK</strong>: iPhone, iPad and Mac. Free download with in-app purchases, no ads or subscriptions. Nested comment threads, swipe to upvote or favorite, reply notifications, Algolia search and many theme and font options.</li>
          <li><strong>Octal</strong>: iPhone and iPad. Free download with a one-time Octal Premium in-app purchase, no ads. Native design, fully threaded collapsible comments, search, and an optional two-pane layout on iPad.</li>
          <li><strong>Harmonic</strong>: Android. Open source. Material 3 design, full login for voting, commenting and submitting, reader mode, link previews and extensive customization.</li>
          <li><strong>Hacki</strong>: Android, on Google Play. Hacker News login, favorites sync, search inside threads, offline mode, polls and accent color and font customization.</li>
        </ul>
        <h2>hacx</h2>
        <p>
          hacx is a free web app, so there is nothing to download from an app store: open hacx.tech and
          add it to your home screen. It puts Hacker News stories and discussions in a feed that feels
          like X, with For You, Latest and Top. You can read the article inside the app, keep the
          discussion a swipe away, bookmark stories, and sign in with your Hacker News account to vote
          and reply. It has a dark theme and no ads.
        </p>
        <h2>HACK</h2>
        <p>
          HACK is a native client for iPhone, iPad and Mac. Its App Store listing describes nested
          comment threads, swiping on stories and comments to upvote and favorite, push notifications
          for replies, search powered by the Algolia API, and a wide range of color, font and layout
          settings. It is free to download with in-app purchases, and says it has no ads and no
          subscriptions.{" "}
          <a href="https://apps.apple.com/us/app/hacker-news-hn-reader-hack/id1464477788">HACK on the App Store</a>
        </p>
        <h2>Octal</h2>
        <p>
          Octal is a native client for iPhone and iPad focused on design, speed and usability. Its App
          Store listing mentions voting, threaded and collapsible comments, submitting posts, search,
          dark mode including a true black option, and an optional two-pane layout on iPad. It is free
          to download, with Octal Premium as a one-time in-app purchase for advanced features, and says
          it has no ads, subscriptions or tracking.{" "}
          <a href="https://apps.apple.com/us/app/octal-for-hacker-news/id1308885491">Octal on the App Store</a>
        </p>
        <h2>Harmonic</h2>
        <p>
          Harmonic is an open-source client for Android with a Material 3 Expressive design. Its Google
          Play listing highlights full login functionality (vote, comment, submit, favorite), strong
          theming, reader mode, link previews and a large set of settings.{" "}
          <a href="https://play.google.com/store/apps/details?id=com.simon.harmonichackernews">Harmonic on Google Play</a>
        </p>
        <h2>Hacki</h2>
        <p>
          Hacki is a Hacker News client on Google Play, with an F-Droid version as well. Its Play
          listing lists Hacker News account login, favorites sync, search across Hacker News and inside
          threads, ancestor lookup, offline mode, notifications for new replies, polls, true dark mode
          and accent color and font customization.{" "}
          <a href="https://play.google.com/store/apps/details?id=com.jiaqifeng.hacki">Hacki on Google Play</a>
        </p>
        <h2>Which one should you pick?</h2>
        <p>
          If you want a native iOS app with deep customization, HACK and Octal are well established. If
          you are on Android and want an open-source app with many settings, Harmonic and Hacki are
          strong options. If you like the feel of X and want to read Hacker News in a browser or as an
          installed web app on any platform, without an app store, hacx is built for that.
        </p>
        <p>
          <a href="/blog/tech-twitter-alternative">A quieter tech Twitter alternative</a>
          {" · "}
          <a href="/about">About hacx</a>
          {" · "}
          <a href="/faq">FAQ</a>
          {" · "}
          <a href="/install">Install</a>
        </p>
        <p className="marketing-fine">Not affiliated with Y Combinator, HACK, Octal, Harmonic or Hacki.</p>
      </MarketingPage>
    </>
  );
}
