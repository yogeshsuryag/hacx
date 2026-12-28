"use client";
import { MutedDomains } from "@/components/muted-domains";
import {
  ArrowLeft,
  Bookmark,
  ArrowUpRight,
  Check,
  Download,
  Sun,
  Moon,
  Monitor,
  Sparkles,
  Hash,
  MessageSquare,
} from "lucide-react";
import { topics } from "@/lib/hn";
import { APP_VERSION_LABEL } from "@/lib/site";
import { Preferences } from "@/lib/client";
import { resetForYou } from "@/lib/foryou/client";
import { useApp } from "@/components/app-context";
import { Toggle } from "@/components/common";
import { DeviceAlerts } from "@/components/device-alerts";
import { hasInstallPrompt } from "@/components/install";
import { HacxWordmark } from "@/components/hacx-mark";

export function PreferencesScreen({
  update,
  install,
  active = true,
}: {
  update: (p: Partial<Preferences>) => void;
  install: () => void;
  active?: boolean;
}) {
  const { prefs, user, nav, goBack, saved, login, notice, openFeedback } = useApp();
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
        <button className="icon-button" type="button" data-back aria-label="Go back" onClick={() => goBack({ screen: "home" })}>
          <ArrowLeft size={20} />
        </button>
        <h1>Settings</h1>
      </header>
      <section className="settings-section">
        <div className="setting-title">
          <Sparkles size={20} />
          <h2>Your topics</h2>
          <button
            className="reset-topics"
            onClick={() => {
              if (!window.confirm("Reset For You? Hacx forgets what you’ve read and hidden. Your followed topics stay.")) return;
              resetForYou();
              notice("For you was reset");
            }}
          >
            Reset For You
          </button>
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
              {prefs.interests.includes(t) ? <Check size={16} aria-hidden /> : <Hash size={16} aria-hidden />}
              {t}
            </button>
          ))}
        </div>
        <MutedDomains owner={user?.id} />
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
                aria-pressed={prefs.theme === id}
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
        {hasInstallPrompt() && (
          <button className="outline" onClick={install}>
            <Download size={16} />
            Install app
          </button>
        )}
        <Toggle
          checked={prefs.openLinksInHacx}
          onChange={(v) => update({ openLinksInHacx: v })}
          title="Open links in Hacx"
        />
        <DeviceAlerts update={update} active={active} />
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
          About hacx
          <ArrowUpRight size={14} />
        </button>
      </section>
      <section className="settings-section">
        <div className="setting-title">
          <MessageSquare size={20} />
          <div>
            <h2>Feedback</h2>
            <p>Spot a bug or rough edge? Send a report directly from hacx.</p>
          </div>
        </div>
        <button
          className="outline"
          onPointerDown={() => { void import("@/components/feedback-dialog"); }}
          onClick={openFeedback}
        >
          <MessageSquare size={16} />
          Send feedback
        </button>
      </section>
    </>
  );
}

export function About() {
  const { goBack, openFeedback } = useApp();
  return (
    <>
      <header className="page-header">
        <button className="icon-button" type="button" data-back aria-label="Go back" onClick={() => goBack({ screen: "home" })}>
          <ArrowLeft size={20} />
        </button>
        <h1>About hacx</h1>
      </header>
      <div className="about">
        <div className="brand">
          <HacxWordmark cap={36} />
        </div>
        <p className="about-version">
          <span className="version-pill">{APP_VERSION_LABEL}</span>
        </p>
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
          <button
            type="button"
            onPointerDown={() => { void import("@/components/feedback-dialog"); }}
            onClick={openFeedback}
          >
            Send feedback
            <MessageSquare size={15} />
          </button>
          <a
            href="https://github.com/yogeshsuryag/hacx/issues"
            target="_blank"
            rel="noopener noreferrer"
          >
            GitHub Issues
            <ArrowUpRight size={15} />
          </a>
        </div>
      </div>
    </>
  );
}
