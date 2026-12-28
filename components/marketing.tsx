import { HacxWordmark } from "@/components/hacx-mark";
import type { ReactNode } from "react";

export function MarketingPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="marketing">
      <header className="marketing-top">
        {/* Keep marketing routes free of feed app JS via standard HTML anchors. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" className="marketing-brand" aria-label="hacx home">
          <HacxWordmark cap={22} title="hacx" />
        </a>
        <nav>
          <a href="/feed">Feed</a>
          <a href="/about">About</a>
          <a href="/faq">FAQ</a>
          <a href="/install">Install</a>
        </nav>
      </header>
      <main className="marketing-main">
        <h1>{title}</h1>
        {children}
      </main>
      <footer className="marketing-foot">
        <a href="/about">About</a>
        <a href="/tech-news">Tech news</a>
        <a href="/ai">AI news</a>
        <a href="/startups">Startups</a>
        <a href="/faq">FAQ</a>
        <a href="/blog">Blog</a>
        <a href="/install">Install</a>
        <a href="/connect">Connect</a>
        <a href="/privacy">Privacy</a>
        <a href="/guidelines">Community guidelines</a>
        <span>© {new Date().getFullYear()} hacx</span>
      </footer>
    </div>
  );
}
