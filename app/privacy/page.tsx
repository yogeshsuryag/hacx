import { SiteHead } from "@/components/site-head";
import { MarketingPage } from "@/components/marketing";
import { pageMeta } from "@/lib/site";

const meta = pageMeta(
  "/privacy",
  "Privacy — HacX",
  "How HacX works with your data and Hacker News sign-in.",
);

export default function PrivacyPage() {
  return (
    <>
      <SiteHead {...meta} />
      <MarketingPage title="Privacy">
        <p>You can read the HacX feed without an account. Preferences and bookmarks you save in the browser stay on your device, and bookmarks sync when you sign in.</p>
        <p>If you sign in, you use your existing Hacker News account to vote and reply. HacX sends your login to Hacker News and keeps a session so you can vote and reply.</p>
        <p>See also the official Hacker News site at <a href="https://news.ycombinator.com/">news.ycombinator.com</a>.</p>
      </MarketingPage>
    </>
  );
}
