import { JsonLd, SiteHead } from "@/components/site-head";
import { MarketingPage } from "@/components/marketing";
import { breadcrumbJsonLd } from "@/lib/json-ld";
import { pageMeta } from "@/lib/site";

const meta = pageMeta(
  "/install",
  "Install hacx on iPhone and Android",
  "Add hacx to your home screen from the browser — no app store. Hacker News stories and discussions in a fast X-style feed.",
);
const breadcrumbs = breadcrumbJsonLd([
  { name: "hacx", path: "/" },
  { name: "Install", path: "/install" },
]);

export default function InstallPage() {
  return (
    <>
      <SiteHead {...meta} />
      <JsonLd data={breadcrumbs} />
      <MarketingPage title="Install hacx">
        <p>Add hacx to your home screen from the browser. There is no app-store listing.</p>
        <h2>iPhone / iPad</h2>
        <p>Open <a href="https://hacx.tech/">hacx.tech</a> in Safari. Tap Share, then “Add to Home Screen” and “Add.”</p>
        <h2>Android</h2>
        <p>Open <a href="https://hacx.tech/">hacx.tech</a> in Chrome. Open the browser menu and choose “Install app” or “Add to Home screen.”</p>
        <h2>Desktop</h2>
        <p>Look for the install icon in the address bar of Chrome or Edge. If it is already installed, open hacx from your apps.</p>
        <p>Still deciding between a web app and a native app? Read <a href="/blog/hacker-news-clients">Hacker News clients compared</a>.</p>
        <p><a className="marketing-cta" href="/feed">Open the feed</a></p>
      </MarketingPage>
    </>
  );
}
