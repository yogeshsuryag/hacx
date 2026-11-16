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
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <title>Hacx</title>
        <meta name="description" content="Hacker News" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="icon" href="/favicon.svg" />
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="Hacx" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta property="og:title" content="Hacx" />
        <meta property="og:description" content="Hacker News" />
        <meta property="og:site_name" content="Hacx" />
        <meta property="og:type" content="website" />
        <meta property="og:image" content="/icons/icon-512.png" />
        <meta name="twitter:card" content="summary" />
        <meta name="twitter:title" content="Hacx" />
        <meta name="twitter:description" content="Hacker News" />
        <meta name="twitter:image" content="/icons/icon-512.png" />
        <meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)" />
        <meta name="theme-color" content="#000000" media="(prefers-color-scheme: dark)" />
        <script dangerouslySetInnerHTML={{ __html: `(function(){try{var p=JSON.parse(localStorage.getItem("hacx-preferences")||"{}");var t=p.theme==="light"||p.theme==="dark"?p.theme:(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");document.documentElement.dataset.theme=t}catch(e){document.documentElement.dataset.theme=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}})()` }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
