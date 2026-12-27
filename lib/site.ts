/** Canonical public origin. Share tags always use this host, never workers.dev. */
export const SITE_ORIGIN = "https://hacx.tech";

export const APP_VERSION = "0.1.0";
export const APP_VERSION_LABEL = `Public Beta · v${APP_VERSION}`;

export const SITE_TITLE = "hacx: A Better Tech Twitter (Hacker News in an X-style feed)";
export const SITE_DESCRIPTION =
  "hacx is a better tech Twitter: Hacker News stories and discussions in a fast X-style feed. Free, no ads, installs as an app.";

export const OG_IMAGE = `${SITE_ORIGIN}/icons/og-1200x630.png`;

export function canonicalUrl(path = "/") {
  if (path === "/" || path === "") return `${SITE_ORIGIN}/`;
  return `${SITE_ORIGIN}${path.startsWith("/") ? path : `/${path}`}`;
}

export function pageMeta(path: string, title: string, description: string) {
  const url = canonicalUrl(path);
  return { title, description, url, image: OG_IMAGE };
}

export const FEATURES = [
  "X-style home feed and post views, with For You, Latest and Top",
  "Threaded replies",
  "Bookmarks, saved on your device and synced when you sign in",
  "Notifications",
  "Read the article inside the app, with the discussion one swipe away",
  "Sign in with your Hacker News account to upvote (heart icon) and reply",
  "Find: opt-in Founder, Investor and Builder profiles for direct private introductions",
  "Compare notes: optional private story-based exchanges between two signed-in readers",
  "Install from the browser as a progressive web app (PWA); no app store",
  "Dark theme, no ads",
] as const;

/** Shared entity sentence for the homepage, About, FAQ, llms.txt and JSON-LD. */
export const ENTITY =
  "hacx is a better tech Twitter: Hacker News stories and discussions in a fast X-style feed.";

export const SUPPORTING =
  "Follow For You, Latest and Top, read the article in the app, and keep the discussion a swipe away. Sign in with your existing Hacker News account to vote and reply.";

export const FAQ: { q: string; a: string }[] = [
  {
    q: "What is hacx?",
    a: ENTITY,
  },
  {
    q: "Is hacx a Twitter or X alternative?",
    a: "For reading tech news, yes; as a public posting network, no. hacx puts Hacker News stories and discussions in an X-style feed with no ads or audience to build. For direct one-to-one introductions with other tech readers, use Find at hacx.tech/feed?view=find.",
  },
  {
    q: "Is it safe to sign in to hacx with my Hacker News account?",
    a: "You sign in with your existing Hacker News account so you can vote and reply. Use a password you do not reuse anywhere else, and read the hacx privacy page for how sign-in is handled.",
  },
  {
    q: "Is there an official Hacker News app?",
    a: "Hacker News does not have a dedicated official app. Y Combinator's own YC app includes a minimal Hacker News reader, and most people read Hacker News in a browser, from a home-screen shortcut, or in a third-party client such as hacx.",
  },
  {
    q: "How do I install hacx on my iPhone?",
    a: "Open hacx.tech in Safari, tap the Share button, then tap Add to Home Screen. hacx then opens from your home screen like an app, with no app store.",
  },
  {
    q: "How do I install hacx on Android?",
    a: "Open hacx.tech in Chrome, tap the three-dot menu, then tap Install app or Add to Home screen. hacx then opens from your home screen like an app, with no app store.",
  },
  {
    q: "Is hacx free? Does it have ads?",
    a: "hacx is free and has no ads.",
  },
  {
    q: "How is hacx different from X?",
    a: "X is a social network for public posts, followers and ads. hacx shows community-voted Hacker News stories and discussions in a similar layout, with no ad feed. Optional private connections happen through Find or story-based Compare notes.",
  },
  {
    q: "How is hacx different from Bluesky, Mastodon and Threads?",
    a: "Bluesky, Mastodon and Threads are social networks for posting and following people. hacx is not a network: it puts Hacker News stories and discussion in an X-style feed. If you want to talk with developers in public, use one of those. If you want a quieter stream of tech stories and discussion to read, use hacx. Many people use both.",
  },
  {
    q: "How is hacx different from the Hacker News website and other Hacker News apps?",
    a: "hacx shows the same stories and comments as news.ycombinator.com in an X-style feed, with threaded replies, bookmarks and notifications. Native apps such as HACK, Octal, Harmonic and Hacki are installed from an app store, while hacx is a web app you add to your home screen from the browser. If you want a native app, pick one of those. If you like the X-style layout, try hacx.",
  },
  {
    q: "Can I vote and reply on Hacker News from hacx?",
    a: "Yes. Sign in with your existing Hacker News account to upvote stories and comments (shown as a heart icon) and reply on Hacker News. Hearts represent real Hacker News upvotes, not a separate hacx counter.",
  },
  {
    q: "What is Find on hacx?",
    a: "Find (hacx.tech/feed?view=find) is hacx's opt-in directory for direct private introductions, with no story required. Anyone can browse public listings. Signed-in Hacker News users can publish, edit or remove their own profile with a self-reported role (Founder, Investor or Builder), topics, stages, optional company or website, and what they are looking for. Filter by topic, role, stage or shared fit, and save profiles. Find lives on hacx only and never posts to Hacker News. Guide: hacx.tech/connect.",
  },
  {
    q: "How do private introductions work in Find?",
    a: "Send a private introduction up to 360 characters to any listed profile. The recipient must accept before messages open. You can withdraw a pending introduction, decline a request, disconnect or block at any time. Roles are self-reported, not verified by hacx.",
  },
  {
    q: "How is Find different from Compare notes?",
    a: "Compare notes pairs two signed-in readers who each write about the same Hacker News story; notes and usernames appear only after matching, with up to 40 alternating replies. Find requires no story and uses opt-in public profiles for direct private introductions. Both live only on hacx and never post to Hacker News.",
  },
  {
    q: "Is hacx the Doom game Hacx or HacxGPT?",
    a: "No. This hacx is a web app at hacx.tech for Hacker News stories and discussions. It is not the 1997 Doom total conversion called Hacx and it is not HacxGPT.",
  },
];

/** 301 workers.dev and www.hacx.tech → https://hacx.tech. hacx.tech itself never redirects. */
export function canonicalRedirect(request: Request, enabled: boolean): Response | null {
  if (!enabled) return null;
  const url = new URL(request.url);
  const www = url.hostname === "www.hacx.tech";
  if (!www && !url.hostname.endsWith(".workers.dev")) return null;
  return Response.redirect(`${SITE_ORIGIN}${url.pathname}${url.search}`, 301);
}
