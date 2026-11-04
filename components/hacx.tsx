"use client";
import { normalizePreferences } from "@/lib/preferences";
import { useState, useEffect, useRef, useCallback } from "react";
import {
  Home,
  Search,
  Bell,
  Bookmark,
  UserRound,
  MoreHorizontal,
  Plus,
  X,
  Check,
  WifiOff,
  Settings,
  LogOut,
  PenLine,
} from "lucide-react";
import { type Item, plain } from "@/lib/hn";
import {
  Saved,
  Preferences,
  View,
  Composer,
  defaults,
  api,
  read,
  stored,
  saveLocal,
  viewFromURL,
  viewURL,
  queueSync,
  flushSyncQueue,
} from "@/lib/client";
import { AppContext, Context } from "@/components/app-context";
import { Avatar, Dialog } from "@/components/common";
import { Feed, RightRail } from "@/components/feed";
import {
  Explore,
  Profile,
  Library,
  Notifications,
} from "@/components/discovery";
import { Discussion } from "@/components/discussion";
import { PreferencesScreen, About } from "@/components/settings";
import { Login, Compose } from "@/components/dialogs";

export default function Hacx({
  initialView = { screen: "home" },
  initialItems = [],
  initialItem,
}: {
  initialView?: View;
  initialItems?: Item[];
  initialItem?: Item;
}) {
  const [view, setView] = useState<View>(initialView),
    [feed, setFeed] = useState("foryou"),
    [user, setUser] = useState<{ id: string } | null>(null),
    [saved, setSaved] = useState<Saved[]>([]),
    [prefs, setPrefs] = useState<Preferences>(defaults),
    [login, setLogin] = useState(false),
    [composer, setComposer] = useState<Composer | null>(null),
    [toast, setToast] = useState(""),
    [online, setOnline] = useState(true),
    [menu, setMenu] = useState(false),
    [installEvent, setInstallEvent] = useState<
      (Event & { prompt: () => Promise<void> }) | null
    >(null),
    [installHelp, setInstallHelp] = useState(false),
    [ready, setReady] = useState(false),
    [votes, setVotes] = useState<
      Record<number, { liked: boolean; score?: number }>
    >({});
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
      undefined,
    ),
    positions = useRef<Record<string, number>>({}),
    currentView = useRef(view),
    main = useRef<HTMLElement>(null),
    savedRef = useRef(saved);
  savedRef.current = saved;
  const notice = useCallback((s: string) => {
    setToast(s);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 5000);
  }, []);
  const nav = useCallback((v: View) => {
    positions.current[viewURL(currentView.current)] = window.scrollY;
    history.pushState({ hacx: true }, "", viewURL(v));
    currentView.current = v;
    setView(v);
    setMenu(false);
    requestAnimationFrame(() => {
      window.scrollTo({ top: positions.current[viewURL(v)] || 0 });
      main.current?.focus({ preventScroll: true });
    });
  }, []);
  async function sync(u: { id: string }, importGuest = false) {
    await flushSyncQueue(u.id);
    const remote = await api<{
      saved: Saved[];
      preferences: Partial<Preferences>;
    }>("/api/social");
    const local = [
      ...stored<Saved[]>(`hacx-library-${u.id}`, []),
      ...(importGuest ? stored<Saved[]>("hacx-library-guest", []) : []),
    ];
    const merged = [...remote.saved];
    for (const s of local) {
      if (!merged.some((r) => r.kind === s.kind && r.target === s.target)) {
        merged.push(s);
        queueSync(u.id, {
          kind: s.kind,
          target: s.target,
          data: s.data,
        });
      }
    }
    setSaved(merged);
    if (Object.keys(remote.preferences).length)
      setPrefs(normalizePreferences(remote.preferences));
    saveLocal(`hacx-library-${u.id}`, merged);
    await flushSyncQueue(u.id);
  }
  useEffect(() => {
    setView(viewFromURL());
    currentView.current = viewFromURL();
    setPrefs(normalizePreferences(stored("hacx-preferences", defaults)));
    const previous = stored<{ id: string } | null>("hacx-identity", null);
    if (previous) {
      setUser(previous);
      setSaved(stored(`hacx-library-${previous.id}`, []));
    } else setSaved(stored("hacx-library-guest", []));
    setOnline(navigator.onLine);
    setReady(true);
    void api<{ user: { id: string } | null }>("/api/account")
      .then(async (d) => {
        setUser(d.user);
        saveLocal("hacx-identity", d.user);
        if (d.user) {
          setSaved(stored(`hacx-library-${d.user.id}`, []));
          await sync(d.user);
        }
      })
      .catch(() => {});
    const pop = () => {
      const v = viewFromURL();
      currentView.current = v;
      setView(v);
      requestAnimationFrame(() =>
        window.scrollTo({ top: positions.current[viewURL(v)] || 0 }),
      );
    };
    const on = () => setOnline(true),
      off = () => setOnline(false),
      install = (e: Event) => {
        e.preventDefault();
        setInstallEvent(e as Event & { prompt: () => Promise<void> });
      };
    addEventListener("popstate", pop);
    addEventListener("online", on);
    addEventListener("offline", off);
    addEventListener("beforeinstallprompt", install);
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production")
      void navigator.serviceWorker.register("/sw.js").catch(() => {});
    return () => {
      removeEventListener("popstate", pop);
      removeEventListener("online", on);
      removeEventListener("offline", off);
      removeEventListener("beforeinstallprompt", install);
    };
  }, []);
  useEffect(() => {
    if (!ready) return;
    saveLocal("hacx-preferences", prefs);
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme =
        prefs.theme === "system"
          ? mq.matches
            ? "dark"
            : "light"
          : prefs.theme;
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute(
          "content",
          document.documentElement.dataset.theme === "dark"
            ? "#101112"
            : "#ffffff",
        );
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [prefs, ready]);
  useEffect(() => {
    if (ready) saveLocal(`hacx-library-${user?.id || "guest"}`, saved);
  }, [saved, user, ready]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        (e.target instanceof HTMLElement &&
          ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) ||
        document.querySelector("dialog[open]")
      )
        return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "/") {
        e.preventDefault();
        nav({ screen: "explore" });
        setTimeout(
          () =>
            document
              .querySelector<HTMLInputElement>(".explore-search input")
              ?.focus(),
          50,
        );
      }
      if (e.key === "n") {
        e.preventDefault();
        if (user) setComposer({});
        else setLogin(true);
      }
      if (e.key === "h") nav({ screen: "home" });
      if (e.key === "b") nav({ screen: "bookmarks" });
    }
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [nav, user]);
  useEffect(() => {
    if (!user || !prefs.notifications) return;
    let last = Date.now() / 1000;
    const check = async () => {
      try {
        const d = await read<{ items: Item[] }>(
          `/api/hn?action=notifications&name=${user.id}`,
          true,
        );
        for (const i of d.items.filter((i) => i.time > last)) {
          if (
            "Notification" in window &&
            Notification.permission === "granted"
          ) {
            const n = new Notification(`${i.by} replied on Hacker News`, {
              body: plain(i.text).slice(0, 180),
              icon: "/icons/icon-192.png",
              tag: String(i.id),
            });
            n.onclick = () => {
              window.focus();
              nav({ screen: "post", id: i.id });
              n.close();
            };
          }
        }
        last = Date.now() / 1000;
      } catch {}
    };
    const t = setInterval(() => void check(), 120000);
    return () => clearInterval(t);
  }, [user, prefs.notifications, nav]);
  useEffect(() => {
    if (!user) return;
    const reconnect = () => {
      void sync(user).catch(() => {});
    };
    addEventListener("online", reconnect);
    return () => removeEventListener("online", reconnect);
  }, [user]);
  const persist = useCallback(
    (entry: Saved, remove = false) => {
      setSaved((prev) => {
        const next = prev.filter(
          (s) => s.kind !== entry.kind || s.target !== entry.target,
        );
        if (!remove) next.unshift(entry);
        return next.slice(0, 2000);
      });
      if (user) {
        queueSync(user.id, {
          kind: entry.kind,
          target: entry.target,
          data: entry.data,
          remove,
        });
        void flushSyncQueue(user.id).catch(() => {
          if (entry.kind !== "read")
            notice(
              "Saved on this device. Sync will resume when you reconnect.",
            );
        });
      }
    },
    [user, notice],
  );
  const markRead = useCallback(
    (i: Item, scroll?: number) =>
      persist({
        kind: "read",
        target: String(i.id),
        data: {
          ...i,
          scroll:
            scroll ??
            (
              savedRef.current.find(
                (s) => s.kind === "read" && s.target === String(i.id),
              )?.data as { scroll?: number } | undefined
            )?.scroll ??
            0,
        },
        created: Date.now(),
      }),
    [persist],
  );
  function bookmark(i: Item) {
    const remove = savedRef.current.some(
      (s) => s.kind === "bookmark" && s.target === String(i.id),
    );
    persist(
      { kind: "bookmark", target: String(i.id), data: i, created: Date.now() },
      remove,
    );
    notice(remove ? "Bookmark removed" : "Saved to your library");
    if (!remove) void read(`/api/hn?action=item&id=${i.id}`).catch(() => {});
  }
  function follow(name: string) {
    const remove = saved.some((s) => s.kind === "follow" && s.target === name);
    persist(
      { kind: "follow", target: name, data: { name }, created: Date.now() },
      remove,
    );
    notice(remove ? `Unfollowed ${name}` : `Following ${name}`);
  }
  async function vote(i: Item, undo = false) {
    if (!user) {
      setLogin(true);
      return false;
    }
    if (!online) {
      notice("Connect to the internet to vote");
      return false;
    }
    try {
      const result = await api<{ voted: boolean; score?: number }>(
        "/api/account",
        { action: undo ? "unvote" : "vote", id: i.id },
      );
      setVotes((prev) => ({
        ...prev,
        [i.id]: { liked: result.voted, score: result.score },
      }));
      notice(undo ? "Upvote removed" : "Upvoted on Hacker News");
      return true;
    } catch (e) {
      notice((e as Error).message);
      return false;
    }
  }
  const loadVotes = useCallback(
    (id: number) => {
      if (!user || !navigator.onLine) return;
      void api<{ votes: Record<number, { liked: boolean; score?: number }> }>(
        `/api/account?item=${id}`,
      )
        .then((d) => setVotes((prev) => ({ ...prev, ...d.votes })))
        .catch(() => {});
    },
    [user],
  );
  function compose(item?: Item, quote = false) {
    if (!user) {
      setLogin(true);
      return;
    }
    setComposer({ item, quote });
  }
  function update(p: Partial<Preferences>) {
    const next = { ...prefs, ...p };
    setPrefs(next);
    if (user) {
      queueSync(user.id, {
        action: "preferences",
        preferences: next,
      });
      void flushSyncQueue(user.id).catch(() =>
        notice("Preferences saved here. Sync will resume when you reconnect."),
      );
    }
  }
  async function install() {
    if (installEvent) {
      await installEvent.prompt();
      setInstallEvent(null);
    } else setInstallHelp(true);
  }
  async function logout() {
    try {
      await api("/api/account", { action: "logout" });
      setUser(null);
      saveLocal("hacx-identity", null);
      setVotes({});
      setSaved(stored("hacx-library-guest", []));
      setMenu(false);
      nav({ screen: "home" });
      notice("Signed out");
    } catch (e) {
      notice((e as Error).message);
    }
  }
  const ctx: AppContext = {
    user,
    saved,
    prefs,
    votes,
    loadVotes,
    nav,
    notice,
    login: () => setLogin(true),
    bookmark,
    follow,
    vote,
    compose,
    markRead,
  };
  const links = [
    { id: "home", label: "Home", icon: Home },
    { id: "explore", label: "Explore", icon: Search },
    { id: "notifications", label: "Notifications", icon: Bell },
    { id: "bookmarks", label: "Bookmarks", icon: Bookmark },
    { id: "profile", label: "Profile", icon: UserRound },
  ];
  const lastExplore = useRef<string | null>(null);
  if (view.screen === "explore") lastExplore.current = view.q || "";
  return (
    <Context.Provider value={ctx}>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <div className={`app-shell ${prefs.compact ? "compact" : ""}`}>
        <aside className="sidebar">
          <button
            className="brand"
            onClick={() => nav({ screen: "home" })}
            aria-label="Hacx home"
          >
            hacx<span>↗</span>
          </button>
          <nav aria-label="Main navigation">
            {links.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                aria-label={label}
                className={`nav-item ${view.screen === id ? "active" : ""}`}
                onClick={() =>
                  id === "profile" && !user
                    ? setLogin(true)
                    : nav({
                        screen: id,
                        ...(id === "profile" ? { name: user!.id } : {}),
                      })
                }
              >
                <Icon
                  size={25}
                  fill={
                    view.screen === id && id === "home"
                      ? "currentColor"
                      : "none"
                  }
                  strokeWidth={view.screen === id ? 2.3 : 1.8}
                />
                <span>{label}</span>
              </button>
            ))}
            <button
              aria-label="More"
              className={`nav-item ${view.screen === "settings" ? "active" : ""}`}
              onClick={() => nav({ screen: "settings" })}
            >
              <MoreHorizontal size={25} />
              <span>More</span>
            </button>
          </nav>
          <button
            className="post-button"
            aria-label="Create post"
            onClick={() => compose()}
          >
            <span>Post</span>
            <PenLine size={22} />
          </button>
          <div className="sidebar-foot">
            <div className="small-note">
              <span className="hn-badge">Y</span>
              <span>
                Powered by curiosity.
                <br />
                <strong>Connected to Hacker News.</strong>
              </span>
            </div>
            <div className="account-wrap">
              <button
                className="account-button"
                aria-label={
                  user
                    ? `Account menu for ${user.id}`
                    : "Sign in with Hacker News"
                }
                onClick={() => (user ? setMenu(!menu) : setLogin(true))}
              >
                <Avatar name={user?.id || "you"} size={38} />
                <span>
                  <strong>{user?.id || "Your corner of the internet"}</strong>
                  <small>
                    {user ? `@${user.id}` : "Sign in with Hacker News"}
                  </small>
                </span>
                <MoreHorizontal size={19} />
              </button>
              {menu && (
                <div className="popover account-menu">
                  <button onClick={() => nav({ screen: "settings" })}>
                    <Settings size={16} />
                    Settings
                  </button>
                  <button onClick={() => void logout()}>
                    <LogOut size={16} />
                    Sign out @{user?.id}
                  </button>
                </div>
              )}
            </div>
          </div>
        </aside>
        <main id="main" tabIndex={-1} ref={main} className="main-column">
          {!online && (
            <div className="offline-banner">
              <WifiOff size={15} />
              You’re offline. Previously opened content is still available.
            </div>
          )}
          <div hidden={view.screen !== "home"}>
            <Feed feed={feed} setFeed={setFeed} initialItems={initialItems} />
          </div>
          {lastExplore.current !== null && (
            <div hidden={view.screen !== "explore"}>
              <Explore initialQuery={lastExplore.current} />
            </div>
          )}
          {view.screen === "home" ? null : view.screen === "post" ? (
            <Discussion
              key={view.id}
              id={view.id!}
              initialItem={
                initialItem?.id === view.id ? initialItem : undefined
              }
            />
          ) : view.screen === "explore" ? null : view.screen === "profile" ? (
            <Profile key={view.name} name={view.name || user?.id || "dang"} />
          ) : view.screen === "bookmarks" ? (
            <Library />
          ) : view.screen === "notifications" ? (
            <Notifications />
          ) : view.screen === "settings" ? (
            <PreferencesScreen update={update} install={() => void install()} />
          ) : (
            <About />
          )}
          <footer className="main-footer">
            <span className="mini-brand">hacx↗</span>
            <span>A little more curious. A little less noisy.</span>
          </footer>
        </main>
        <RightRail
          onInstall={() => void install()}
          onLogin={() => setLogin(true)}
        />
      </div>
      <nav className="mobile-nav" aria-label="Mobile navigation">
        {links
          .filter((l) => l.id !== "profile")
          .map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              aria-label={label}
              aria-current={view.screen === id ? "page" : undefined}
              className={view.screen === id ? "active" : ""}
              onClick={() => nav({ screen: id })}
            >
              <Icon
                size={24}
                fill={
                  view.screen === id && id === "home" ? "currentColor" : "none"
                }
              />
            </button>
          ))}
        <button
          aria-label="Settings"
          onClick={() => nav({ screen: "settings" })}
        >
          <UserRound size={24} />
        </button>
      </nav>
      <button
        className="mobile-compose"
        aria-label="Create post"
        onClick={() => compose()}
      >
        <Plus size={27} />
      </button>
      {toast && (
        <div className="toast" role="status">
          <Check size={17} />
          {toast}
          <button aria-label="Dismiss message" onClick={() => setToast("")}>
            <X size={15} />
          </button>
        </div>
      )}
      {login && (
        <Login
          close={() => setLogin(false)}
          onLogin={async (u) => {
            setUser(u);
            setSaved(stored(`hacx-library-${u.id}`, []));
            try {
              saveLocal("hacx-identity", u);
              await sync(u, true);
            } catch {
              notice(
                "Signed in. Library sync will retry when you reopen Hacx.",
              );
            }
            notice(`Welcome, ${u.id}`);
          }}
        />
      )}
      {composer && (
        <Compose config={composer} close={() => setComposer(null)} />
      )}{" "}
      {installHelp && (
        <Dialog close={() => setInstallHelp(false)} label="Install Hacx">
          <div className="install-help">
            <div className="brand">
              hacx<span>↗</span>
            </div>
            <h2>A home on your home screen.</h2>
            <p>
              <strong>iPhone / iPad</strong>
              <br />
              Open Hacx in Safari. Tap Share, then “Add to Home Screen” and
              “Add.”
            </p>
            <p>
              <strong>Android</strong>
              <br />
              Open the browser menu and choose “Install app” or “Add to Home
              screen.”
            </p>
            <p>
              <strong>Desktop</strong>
              <br />
              Look for the install icon in the address bar of Chrome or Edge. If
              already installed, open Hacx from your apps.
            </p>
            <button className="primary" onClick={() => setInstallHelp(false)}>
              Got it
            </button>
          </div>
        </Dialog>
      )}
    </Context.Provider>
  );
}
