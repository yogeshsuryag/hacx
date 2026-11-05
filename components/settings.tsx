"use client";
import {
  Bookmark,
  ArrowUpRight,
  Plus,
  Check,
  Download,
  Settings,
  Sun,
  Moon,
  Monitor,
  Sparkles,
  Hash,
} from "lucide-react";
import { topics } from "@/lib/hn";
import { Preferences } from "@/lib/client";
import { useApp } from "@/components/app-context";
import { Toggle } from "@/components/common";

export function PreferencesScreen({
  update,
  install,
}: {
  update: (p: Partial<Preferences>) => void;
  install: () => void;
}) {
  const { prefs, user, nav, saved, notice, login } = useApp();
  function exportData() {
    const data = {
      version: 1,
      exported: new Date().toISOString(),
      preferences: prefs,
      library: saved,
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "hacx-library.json";
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <>
      <header className="page-header">
        <h1>Settings</h1>
        <Settings size={19} />
      </header>
      <section className="settings-section">
        <div className="setting-title">
          <Sparkles size={20} />
          <div>
            <h2>Interests</h2>
          </div>
        </div>
        <div className="interest-grid">
          {topics.map((t) => (
            <button
              aria-pressed={prefs.interests.includes(t)}
              className={prefs.interests.includes(t) ? "selected" : ""}
              key={t}
              onClick={() =>
                update({
                  interests: prefs.interests.includes(t)
                    ? prefs.interests.filter((i) => i !== t)
                    : [...prefs.interests, t],
                })
              }
            >
              <Hash size={16} />
              {t}
              {prefs.interests.includes(t) && <Check size={15} />}
            </button>
          ))}
        </div>
      </section>
      <section className="settings-section">
        <div className="setting-title">
          <Sun size={20} />
          <div>
            <h2>Appearance</h2>
          </div>
        </div>
        <div className="theme-options">
          {[
            ["light", Sun, "Light"],
            ["dark", Moon, "Dark"],
            ["system", Monitor, "Device"],
          ].map(([id, Icon, label]) => {
            const Component = Icon as typeof Sun;
            return (
              <button
                key={id as string}
                className={prefs.theme === id ? "selected" : ""}
                onClick={() => update({ theme: id as Preferences["theme"] })}
              >
                <Component size={23} />
                <span>{label as string}</span>
                {prefs.theme === id && <Check size={15} />}
              </button>
            );
          })}
        </div>
        <Toggle
          checked={prefs.compact}
          onChange={(v) => update({ compact: v })}
          title="Compact feed"
        />
        <Toggle
          checked={prefs.hideRead}
          onChange={(v) => update({ hideRead: v })}
          title="Hide stories you’ve read"
        />
      </section>
      <section className="settings-section">
        <div className="setting-title">
          <Download size={20} />
          <div>
            <h2>App</h2>
          </div>
        </div>
        <button className="outline" onClick={install}>
          <Plus size={16} />
          Install Hacx
        </button>
        <Toggle
          checked={prefs.notifications}
          onChange={async (v) => {
            if (v) {
              if (!("Notification" in window)) {
                notice("Notifications aren’t supported in this browser");
                return;
              }
              const result = await Notification.requestPermission();
              if (result !== "granted") {
                notice(
                  "Notifications weren’t enabled. You can change this in browser settings.",
                );
                return;
              }
            }
            update({ notifications: v });
          }}
          title="Reply alerts while Hacx is open"
        />
      </section>
      <section className="settings-section">
        <div className="setting-title">
          <Bookmark size={20} />
          <div>
            <h2>Your data</h2>
          </div>
        </div>
        <button className="outline" onClick={exportData}>
          <Download size={16} />
          Export library
        </button>
        {!user && (
          <button className="outline" onClick={login}>
            Sign in
          </button>
        )}
        <button className="text-link" onClick={() => nav({ screen: "about" })}>
          About Hacx
          <ArrowUpRight size={14} />
        </button>
      </section>
    </>
  );
}

export function About() {
  return (
    <>
      <header className="page-header">
        <h1>About Hacx</h1>
      </header>
      <div className="about">
        <div className="brand">
          hacx<span>↗</span>
        </div>
        <h3>Hacker News</h3>
        <p>
          Stories, authors, comments and votes come from Hacker News. When you
          reply, vote, or submit, you participate on HN using your own account.
          HN’s community rules and account permissions still apply.
        </p>
        <h3>Recommendations</h3>
        <p>
          Discovery blends current stories with the archive. Topic labels and
          recommendations are Hacx’s own; they aren’t endorsements from Hacker
          News. Dates and authorship stay visible.
        </p>
        <h3>Privacy</h3>
        <p>
          Browsing needs no login. Bookmarks, history and preferences stay on
          this device until you sign in. Signed-in data syncs to Hacx’s
          database. HN passwords are forwarded over HTTPS and are never stored.
          HN session cookies remain on the server behind an HttpOnly Hacx
          session.
        </p>
        <p>
          There are no advertising trackers. External article sites have their
          own privacy practices.
        </p>
        <div className="about-links">
          <a
            href="https://news.ycombinator.com/newsguidelines.html"
            target="_blank"
            rel="noopener noreferrer"
          >
            HN guidelines
            <ArrowUpRight size={15} />
          </a>
          <a
            href="https://github.com/HackerNews/API"
            target="_blank"
            rel="noopener noreferrer"
          >
            HN API
            <ArrowUpRight size={15} />
          </a>
        </div>
      </div>
    </>
  );
}
