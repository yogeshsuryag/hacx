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
        <p>Find profiles are public, including your HN username, role, topics, work links and any location, signal or open hours you publish. Signals disappear from Find when they expire. Daily suggestions use the topics and stages you chose. Joining is optional. Removing your profile takes it out of Find and stops new introductions. It leaves your existing requests and conversations in place.</p>
        <p>Saved people are private to your account. An interest is visible to the other person only when you both express interest. You can remove it at any time.</p>
        <p>When a mutual contact proposes an introduction, all three people can see the proposed names and note. Individual responses stay private until both recipients accept. Pending introductions expire after 14 days. A match or an introduction through a contact does not start a chat.</p>
        <p>Direct requests and messages are stored by Hacx and visible in the app only to the two participants. They are not end-to-end encrypted or posted to Hacker News. Open conversations keep unsent drafts in memory on this device.</p>
        <p>Withdraw or decline a request to remove it for both people. Disconnecting or blocking deletes the conversation for both people. Hacx retains request identifiers, usernames, times and a fingerprint of each introduction to prevent duplicate requests and abuse. A decline prevents another request from that sender for 30 days. Blocking prevents future introductions in either direction.</p>
        <p>If you report a conversation, Hacx retains the usernames, reason, report details and any incoming excerpt you choose to include for review, even if you later disconnect. Hacx keeps request identifiers and timestamps to limit repeated interest and introductions.</p>
        <p>Compare notes is optional. Hacx stores your note and HN username and reveals them to one other reader of the same story after you both contribute. Only the two people in an exchange can read it in the app. Exchanges are not end-to-end encrypted. Nothing is posted to Hacker News.</p>
        <p>Withdraw an unmatched note or leave an exchange to delete it for both readers. Blocking deletes all your exchanges with that person. Hacx keeps the two usernames to prevent future matches.</p>
        <p>If you submit a bug report or feedback inside the app, hacx saves your message, optional reply contact, signed-in Hacker News username (when signed in), and any page details you choose to attach, and may file an issue on the project&apos;s public GitHub issue tracker.</p>
        <p>See also the official Hacker News site at <a href="https://news.ycombinator.com/">news.ycombinator.com</a>.</p>
      </MarketingPage>
    </>
  );
}
