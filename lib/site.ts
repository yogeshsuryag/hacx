/** Canonical public origin. Share tags always use this host, never workers.dev. */
export const SITE_ORIGIN = "https://hacx.tech";

export const SITE_TITLE = "HacX: A Better Tech Twitter (Hacker News in an X-style feed)";
export const SITE_DESCRIPTION =
  "HacX is a better tech Twitter: Hacker News stories and discussions in a fast X-style feed. Free, no ads, installs as an app.";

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
  "Sign in with your Hacker News account to vote and reply",
  "Install from the browser as a progressive web app (PWA); no app store",
  "Dark theme, no ads",
] as const;

/** Shared entity sentence for the homepage, About, FAQ, llms.txt and JSON-LD. */
export const ENTITY =
  "HacX is a better tech Twitter: Hacker News stories and discussions in a fast X-style feed.";

export const SUPPORTING =
  "Follow For You, Latest and Top, read the article in the app, and keep the discussion a swipe away. Sign in with your existing Hacker News account to vote and reply.";

export const FAQ: { q: string; a: string }[] = [
  {
    q: "What is HacX?",
    a: ENTITY,
  },
  {
    q: "Is HacX a Twitter or X alternative?",
    a: "For reading tech news, yes. As a social network, no. HacX is built for reading, not for building an audience: you read Hacker News stories and discussion in an X-style feed, and you do not post your own updates or follow accounts the way you do on X. If you are on tech Twitter and tired of the noise, HacX is a quieter feed of tech stories to read alongside it or instead of scrolling it.",
  },
  {
    q: "Is it safe to sign in to HacX with my Hacker News account?",
    a: "You sign in with your existing Hacker News account so you can vote and reply. Use a password you do not reuse anywhere else, and read the HacX privacy page for how sign-in is handled.",
  },
  {
    q: "Is there an official Hacker News app?",
    a: "Hacker News does not have a dedicated official app. Y Combinator's own YC app includes a minimal Hacker News reader, and most people read Hacker News in a browser, from a home-screen shortcut, or in a third-party client such as HacX.",
  },
  {
    q: "How do I install HacX on my iPhone?",
    a: "Open hacx.tech in Safari, tap the Share button, then tap Add to Home Screen. HacX then opens from your home screen like an app, with no app store.",
  },
  {
    q: "How do I install HacX on Android?",
    a: "Open hacx.tech in Chrome, tap the three-dot menu, then tap Install app or Add to Home screen. HacX then opens from your home screen like an app, with no app store.",
  },
  {
    q: "Is HacX free? Does it have ads?",
    a: "HacX is free and has no ads.",
  },
  {
    q: "How is HacX different from X?",
    a: "X is a social network where you post and follow people. HacX is a reading app: the stories and discussion come from Hacker News, where the community votes on what rises, and HacX shows them in a feed that feels like X. There is no ad feed and no need to build an audience.",
  },
  {
    q: "How is HacX different from Bluesky, Mastodon and Threads?",
    a: "Bluesky, Mastodon and Threads are social networks for posting and following people. HacX is not a network: it puts Hacker News stories and discussion in an X-style feed. If you want to talk with developers in public, use one of those. If you want a quieter stream of tech stories and discussion to read, use HacX. Many people use both.",
  },
  {
    q: "How is HacX different from the Hacker News website and other Hacker News apps?",
    a: "HacX shows the same stories and comments as news.ycombinator.com in an X-style feed, with threaded replies, bookmarks and notifications. Native apps such as HACK, Octal, Harmonic and Hacki are installed from an app store, while HacX is a web app you add to your home screen from the browser. If you want a native app, pick one of those. If you like the X-style layout, try HacX.",
  },
  {
    q: "Can I vote and reply on Hacker News from HacX?",
    a: "Yes. Sign in with your existing Hacker News account, then you can vote and reply to stories and comments from HacX.",
  },
  {
    q: "Is HacX the Doom game Hacx or HacxGPT?",
    a: "No. This HacX is a web app at hacx.tech for Hacker News stories and discussions. It is not the 1997 Doom total conversion called Hacx and it is not HacxGPT.",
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
