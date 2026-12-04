import { SiteHead } from "@/components/site-head";
import { MarketingPage } from "@/components/marketing";
import { pageMeta } from "@/lib/site";

const meta = pageMeta(
  "/guidelines",
  "Community guidelines — HacX",
  "On-site conduct on HacX follows the Hacker News guidelines.",
);

export default function GuidelinesPage() {
  return (
    <>
      <SiteHead {...meta} />
      <MarketingPage title="Community guidelines">
        <p>Stories and comments on HacX come from Hacker News. On-site conduct follows the Hacker News guidelines. HacX does not replace those rules.</p>
        <p>
          Read the official guidelines at{" "}
          <a href="https://news.ycombinator.com/newsguidelines.html">news.ycombinator.com/newsguidelines.html</a>.
        </p>
      </MarketingPage>
    </>
  );
}
