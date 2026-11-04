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
  const { prefs, user, nav, saved, notice } = useApp();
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
        <h1>Make it yours</h1>
        <Settings size={19} />
      </header>
      <section className="settings-section">
        <div className="setting-title">
          <Sparkles size={20} />
          <div>
            <h2>Your interests</h2>
            <p>More of what makes you curious. Always room for discovery.</p>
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
            <p>Find your comfort zone.</p>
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
          description="Smaller previews. More stories in view."
        />
        <Toggle
          checked={prefs.hideRead}
          onChange={(v) => update({ hideRead: v })}
          title="Hide stories you’ve read"
          description="Keep your home feed fresh."
        />
      </section>
      <section className="settings-section">
        <div className="setting-title">
          <Download size={20} />
          <div>
            <h2>At home on your device</h2>
            <p>Install Hacx for a focused, app-like experience.</p>
          </div>
        </div>
        <button className="outline" onClick={install}>
          <Plus size={16} />
          Install Hacx
        </button>
        <p className="setting-note">
          Saved posts and recently opened discussions stay available offline on
          this device. Account actions require a connection.
        </p>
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
          description="A desktop alert when a new reply arrives. Background push is not enabled."
        />
      </section>
      <section className="settings-section">
        <div className="setting-title">
          <Bookmark size={20} />
          <div>
            <h2>Your data, your choice</h2>
            <p>
              {user
                ? "Your library and preferences sync with your Hacx account."
                : "Saved on this device. Sign in to sync across devices."}
            </p>
          </div>
        </div>
        <button className="outline" onClick={exportData}>
          <Download size={16} />
          Export library
        </button>
        <p className="setting-note">
          HN content belongs to its authors. Hacx is an independent client,
          unaffiliated with Hacker News, Y Combinator, or X.
        </p>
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
        <h1>A better signal.</h1>
      </header>
      <div className="about">
        <div className="brand">
          hacx<span>↗</span>
        </div>
        <h2>
          The internet is still
          <br />
          an interesting place.
        </h2>
        <p>
          Hacx brings the depth and curiosity of Hacker News into a familiar
          social feed. Find something worth reading. Follow a rabbit hole. Have
          a thoughtful conversation.
        </p>
        <h3>Connected to the source</h3>
        <p>
          Stories, authors, comments and votes come from Hacker News. When you
          reply, vote, or submit, you participate on HN using your own account.
          HN’s community rules and account permissions still apply.
        </p>
        <h3>Made for your curiosity</h3>
        <p>
          Discovery blends current stories with the archive. Topic labels and
          recommendations are Hacx’s own; they aren’t endorsements from Hacker
          News. Dates and authorship stay visible.
        </p>
        <h3>Privacy, plainly</h3>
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
