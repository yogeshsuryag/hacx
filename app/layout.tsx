import type { Metadata, Viewport } from "next";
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
export const metadata: Metadata = {
  title: "Hacx",
  description: "Hacker News",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "Hacx" },
  icons: { icon: "/favicon.svg", apple: "/icons/apple-touch-icon.png" },
};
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
        <meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)" />
        <meta name="theme-color" content="#000000" media="(prefers-color-scheme: dark)" />
        <script dangerouslySetInnerHTML={{ __html: `(function(){try{var p=JSON.parse(localStorage.getItem("hacx-preferences")||"{}");var t=p.theme==="light"||p.theme==="dark"?p.theme:(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");document.documentElement.dataset.theme=t}catch(e){document.documentElement.dataset.theme=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}})()` }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
