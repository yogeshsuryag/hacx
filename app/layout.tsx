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
import "./x-rail.css";
import "./x-desktop.css";
import "./web-sheet.css";
import { SplashHandoff } from "@/components/splash";
import "./x-hover.css";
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
        <meta name="twitter:card" content="summary" />
        <meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)" />
        <meta name="theme-color" content="#000000" media="(prefers-color-scheme: dark)" />
        <script dangerouslySetInnerHTML={{ __html: `(function(){try{var p=JSON.parse(localStorage.getItem("hacx-preferences")||"{}");var t=p.theme==="light"||p.theme==="dark"?p.theme:(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");document.documentElement.dataset.theme=t}catch(e){document.documentElement.dataset.theme=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}})();(function(){try{var mq=function(q){return matchMedia(q).matches};var standalone=mq("(display-mode: standalone)")||mq("(display-mode: fullscreen)")||mq("(display-mode: minimal-ui)")||navigator.standalone;if(!standalone)return;document.documentElement.dataset.standalone="true";if(!sessionStorage.getItem("hacx-splash-seen")){sessionStorage.setItem("hacx-splash-seen","1");document.documentElement.classList.add("hacx-first-load")}}catch(e){}})()` }} />
      </head>
      <body>
        <div id="hacx-splash" aria-hidden="true">
          <div className="hacx-splash-inner">
            <svg viewBox="0 0 128 128" xmlns="http://www.w3.org/2000/svg">
              <rect width="128" height="128" rx="28" fill="#ef622d" />
              <path
                className="hacx-mark-h-outline"
                pathLength="1"
                d="M30 30h13v28c5-7 12-10 21-10 14 0 22 9 22 24v27H73V74c0-10-4-15-12-15-10 0-18 7-18 18v22H30z"
                fill="none"
                stroke="#fff"
                strokeWidth="6"
                strokeLinejoin="round"
              />
              <path
                className="hacx-mark-arrow"
                pathLength="1"
                d="M83 29h22v22M104 30 81 53"
                fill="none"
                stroke="#fff"
                strokeWidth="7"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                className="hacx-mark-h-fill"
                d="M30 30h13v28c5-7 12-10 21-10 14 0 22 9 22 24v27H73V74c0-10-4-15-12-15-10 0-18 7-18 18v22H30z"
                fill="#fff"
              />
            </svg>
          </div>
        </div>
        <SplashHandoff />
        {children}
      </body>
    </html>
  );
}
