import { SiteHead } from "@/components/site-head";
import { MarketingPage } from "@/components/marketing";
import { pageMeta } from "@/lib/site";

const meta = pageMeta(
  "/privacy",
  "Privacy — hacx",
  "How hacx works with your data and Hacker News sign-in.",
);

export default function PrivacyPage() {
  return (
    <>
      <SiteHead {...meta} />
      <MarketingPage title="Privacy">
        <p>You can read the hacx feed without an account. Preferences and bookmarks you save in the browser stay on your device, and bookmarks sync when you sign in.</p>
        <p>If you sign in, you use your existing Hacker News account to vote and reply. hacx sends your login to Hacker News and keeps a session so you can vote and reply.</p>
        <p>Compare notes is optional. Hacx stores your note and HN username and reveals them to one other reader of the same story after you both contribute. Only the two people in an exchange can read it in the app. Exchanges are not end-to-end encrypted. Nothing is posted to Hacker News.</p>
        <p>Withdraw an unmatched note or leave an exchange to delete it for both readers. Blocking deletes all your exchanges with that person. Hacx keeps the two usernames to prevent future matches.</p>
        <p>If you submit a bug report or feedback inside the app, hacx saves your message, optional reply contact, signed-in Hacker News username (when signed in), and any page details you choose to attach, and may file an issue on the project&apos;s public GitHub issue tracker.</p>
        <p>See also the official Hacker News site at <a href="https://news.ycombinator.com/">news.ycombinator.com</a>.</p>
      </MarketingPage>
    </>
  );
}
