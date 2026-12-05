import type { Viewport } from "next";
import "./globals.css";
import "./reader.css";
import "./motion.css";
import "./shortcuts.css";
import "./pwa.css";
import "./x-profile.css";
import "./gestures.css";
import "./x-composer.css";
import "./x-nav.css";
import "./x-cell.css";
import "./x-detail.css";
import "./x-home.css";
import "./x-notifications.css";
import "./x-explore.css";
import "./saved-search.css";
import "./x-viewer.css";
import "./x-skeleton.css";
import "./x-splash.css";
import "./x-card.css";
import "./x-rail.css";
import "./x-desktop.css";
import "./web-sheet.css";
import { SplashHandoff } from "@/components/splash";
import { HacxX } from "@/components/hacx-mark";
import "./x-hover.css";
import "./r21-motion.css";
import "./r22-ui.css";
import "./r23-post-open.css";
import "./r25-nav-slide.css";
import "./post-sheet.css";
import "./start-screen.css";
import "./hacx-mark.css";
import "./seo.css";
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="icon" href="/favicon.svg" />
        <link rel="icon" type="image/png" sizes="32x32" href="/icons/favicon-32.png" />
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="Hacx" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta property="og:site_name" content="Hacx" />
        <meta property="og:type" content="website" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)" />
        <meta name="theme-color" content="#000000" media="(prefers-color-scheme: dark)" />
        <script dangerouslySetInnerHTML={{ __html: `(function(){try{document.documentElement.dataset.seo="app"}catch(e){}try{var p=JSON.parse(localStorage.getItem("hacx-preferences")||"{}");var t=p.theme==="light"||p.theme==="dark"?p.theme:(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");document.documentElement.dataset.theme=t}catch(e){document.documentElement.dataset.theme=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}try{var s=localStorage.getItem("hacx-start-seen"),i=localStorage.getItem("hacx-identity");document.documentElement.dataset.start=(s==="true"||(i&&i!=="null"))?"seen":"open"}catch(e){document.documentElement.dataset.start="open"}document.addEventListener("click",function(e){var d=document.documentElement;if(d.dataset.hydrated)return;var b=e.target&&e.target.closest&&e.target.closest(".start-screen [data-start-action]");if(!b)return;var a=b.getAttribute("data-start-action");d.dataset.startPending=a;if(a!=="install"){try{localStorage.setItem("hacx-start-seen","true")}catch(x){}d.dataset.start="seen"}},true)})();(function(){try{var mq=function(q){return matchMedia(q).matches};var standalone=mq("(display-mode: standalone)")||mq("(display-mode: fullscreen)")||mq("(display-mode: minimal-ui)")||navigator.standalone;if(!standalone)return;document.documentElement.dataset.standalone="true";if(!sessionStorage.getItem("hacx-splash-seen")){sessionStorage.setItem("hacx-splash-seen","1");document.documentElement.classList.add("hacx-first-load")}}catch(e){}})()` }} />
      </head>
      <body>
        <div id="hacx-splash" aria-hidden="true">
          {/* Standalone first-load only: the PTR x loader, painted with CSS
              before hydration on the same #000 as the OS/manifest splash. */}
          <div className="hacx-splash-inner">
            <HacxX loader />
          </div>
        </div>
        <SplashHandoff />
        {children}
      </body>
    </html>
  );
}
