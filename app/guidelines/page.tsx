import { SiteHead } from "@/components/site-head";
import { MarketingPage } from "@/components/marketing";
import { pageMeta } from "@/lib/site";

const meta = pageMeta(
  "/guidelines",
  "Community guidelines — hacx",
  "On-site conduct on hacx follows the Hacker News guidelines.",
);

export default function GuidelinesPage() {
  return (
    <>
      <SiteHead {...meta} />
      <MarketingPage title="Community guidelines">
        <p>Stories and comments on hacx come from Hacker News. On-site conduct follows the Hacker News guidelines. hacx does not replace those rules.</p>
        <p>
          Read the official guidelines at{" "}
          <a href="https://news.ycombinator.com/newsguidelines.html">news.ycombinator.com/newsguidelines.html</a>.
        </p>
      </MarketingPage>
    </>
  );
}
