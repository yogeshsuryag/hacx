"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bookmark, Check, Mail, PencilLine, Search, Send, Share, SlidersHorizontal, UserRoundPlus, UsersRound, X } from "lucide-react";
import { useApp } from "@/components/app-context";
import { Avatar } from "@/components/common";
import { TabPager } from "@/components/tab-pager";
import { useTabIndicator } from "@/components/tab-indicator";
import { FindEditor } from "@/components/find-editor";
import { ConnectionDialog } from "@/components/connection-dialog";
import { DailyMatches } from "@/components/daily-matches";
import { FindLinks } from "@/components/find-links";
import { FindSignals } from "@/components/find-signals";
import { InboxList } from "@/components/inbox-list";
import { InterestButton, useInterests } from "@/components/mutual-interest";
import { WarmIntroductions, useWarmIntros } from "@/components/warm-intros";
import { SIGNAL_INTENTIONS, SIGNAL_LABELS, type FindSignal } from "@/lib/find-signals";
import type { Inbox } from "@/hooks/use-connections";
import { api } from "@/lib/client";
import type { Connection } from "@/lib/connections";
import { FIND_ROLES, FIND_STAGES, FIND_TOPICS, type FindProfile } from "@/lib/find";
import { viewURL } from "@/lib/navigation";
import "./find.css";

const tabs = ["people", "saved", "inbox"] as const;
type Tab = typeof tabs[number];
const labels = { people: "People", saved: "Saved", inbox: "Inbox" };
const actions = { sent: "Requested", received: "Respond", connected: "Message" };
type Listing = FindProfile & { signal?: FindSignal };
type Result = { profiles: Listing[]; more: boolean };
type Props = { active: boolean; initialQuery: string; initialTab?: string; inbox: Inbox; tools: HTMLElement | null; accountChecked: boolean };
type Filters = { role: string; topic: string; stage: string; intent: string; match: boolean };
const all: Filters = { role: "", topic: "", stage: "", intent: "", match: false };

function useDirectory(query: string | null, active: boolean, revision: number) {
  const [result, setResult] = useState<Result & { query: string; page: number }>();
  const [pending, setPending] = useState(false);
  const [failedQuery, setFailedQuery] = useState<string>();
  const generation = useRef(0);
  const fresh = useRef<{ query: string; revision: number; at: number } | null>(null);
  const cancel = useCallback(() => { generation.current++; }, []);
  const load = useCallback(async (page = 0) => {
    if (query == null) return;
    const token = ++generation.current;
    setPending(true);
    setFailedQuery(undefined);
    try {
      const data = await api<Result>("/api/find?" + query + "&page=" + page, undefined, true);
      if (token !== generation.current) return;
      fresh.current = { query, revision, at: Date.now() };
      setResult(prev => {
        const rows = page && prev?.query === query ? prev.profiles : [];
        const unique = new Map([...rows, ...data.profiles].map(p => [p.username, p]));
        return { query, page, profiles: [...unique.values()], more: data.more };
      });
    } catch {
      if (token === generation.current) setFailedQuery(query);
    } finally {
      if (token === generation.current) setPending(false);
    }
  }, [query, revision]);
  useEffect(() => {
    if (!active || query == null) return;
    const last = fresh.current;
    const retained = last && last.query === query && last.revision === revision && Date.now() - last.at < 60000;
    const timer = window.setTimeout(() => {
      if (retained) {
        setPending(false);
        setFailedQuery(undefined);
      } else void load();
    }, 0);
    const online = () => void load();
    window.addEventListener("online", online);
    return () => {
      clearTimeout(timer);
      cancel();
      window.removeEventListener("online", online);
    };
  }, [active, load, query, revision, cancel]);
  return { result: result?.query === query ? result : undefined, error: failedQuery === query ? "Couldn’t load profiles." : "", pending, load };
}

function Person({ profile, mine, connection, saved, open, share, edit, interests }: {
  interests: ReturnType<typeof useInterests>;
  profile: Listing; mine: FindProfile | null; connection?: Connection;
  saved: boolean; open: () => void; share: () => void; edit: () => void;
}) {
  const { user, togglePerson, nav } = useApp();
  const { username, role, company, location, headline, lookingFor, topics, stages } = profile;
  const self = username === user?.id;
  const view = () => nav({ screen: "profile", name: username });
  const common = new Set([...(mine?.topics ?? []), ...(mine?.stages ?? [])]);
  const action = self ? "Edit" : connection ? actions[connection.state] : "Connect";
  return <article className="find-person" aria-label={`@${username}`}>
    <Avatar name={username} onClick={view} />
    <div className="find-person-main">
      <div className="find-identity">
        <div>
          <button type="button" onClick={view} className="find-name">@{username}</button>
          <p>{role}{company && ` at ${company}`}{location && ` · ${location}`}</p>
        </div>
        <button className={`find-action${connection || self ? " is-outline" : ""}`} onClick={self ? edit : open} aria-label={`${action} ${action === "Connect" ? "with " : ""}@${username}`}>
          {action}
        </button>
      </div>
      <p className="find-headline">{headline}</p>
      <p className="find-ask"><strong>Looking for</strong> {lookingFor}</p>
      {profile.signal && <FindSignals username={username} signal={profile.signal} />}
      <div className="find-tags">
        {[...topics, ...stages].map(tag => <span key={tag} data-shared={!self && common.has(tag) || undefined}>{tag}</span>)}
      </div>
      <footer>
        <FindLinks profile={profile} />
        <div className="find-row-tools">
          {!self && !connection && mine && <InterestButton peer={username} confirmed={interests.confirmed} busy={!!interests.busy}
            entry={interests.entries.find(e => e.peer === username)} onToggle={() => interests.toggle(username)} />}
          {!self && <button className="find-icon" aria-label={saved ? `Unsave @${username}` : `Save @${username}`} aria-pressed={saved} onClick={() => togglePerson(username)}>
            <Bookmark size={18} fill={saved ? "currentColor" : "none"} />
          </button>}
          <button className="find-icon" aria-label={`Share @${username}’s profile`} onClick={share}><Share size={18} /></button>
        </div>
      </footer>
    </div>
  </article>;
}

function Blank({ title, action, onClick, icon: Icon }: {
  title: string; action: string; onClick: () => void; icon: typeof UsersRound;
}) {
  return <div className="find-blank"><div className="empty-icon"><Icon aria-hidden="true" size={24} strokeWidth={1.75} /></div>
    <h2>{title}</h2><button className="primary" onClick={onClick}>{action}</button>
  </div>;
}

export function Find(props: Props) {
  const { user } = useApp();
  return <Directory key={user?.id || "guest"} {...props} />;
}

function Directory({ active, initialQuery, initialTab, inbox, tools, accountChecked }: Props) {
  const { user, nav, notice, login, saved, togglePerson } = useApp();
  const owner = user?.id;
  const tab: Tab = initialTab === "inbox" || initialTab === "saved" ? initialTab : "people";
  const [search, setSearch] = useState(initialQuery);
  const [filters, setFilters] = useState(all);
  const [expanded, setExpanded] = useState(false);
  const [mine, setMine] = useState<Listing | null>(null);
  const [mineError, setMineError] = useState(false);
  const [editor, setEditor] = useState(false);
  const [peer, setPeer] = useState<string>();
  const [suggested, setSuggested] = useState<FindProfile>();
  const interests = useInterests(mine ? owner : undefined, active);
  const warm = useWarmIntros(owner, active);
  const [revision, setRevision] = useState(0);
  const [synced, setSynced] = useState(initialQuery);
  const [drafts] = useState(() => new Map<string, string>());
  const [ownerLoaded, setOwnerLoaded] = useState(false);
  const strip = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useTabIndicator(strip, tab);
  const savedNames = owner ? saved.filter(s => s.kind === "person").map(s => s.target).slice(0, 100) : [];
  const show = useCallback((next: Tab, q: string) => {
    nav({ screen: "find", tab: next, q }, { replace: true, focus: false, motion: "none" });
  }, [nav]);
  const choose = (next: Tab) => { if (next !== tab) show(next, search); };

  if (synced !== initialQuery) {
    setSynced(initialQuery);
    setSearch(initialQuery);
    if (initialQuery.startsWith("@")) setFilters(all);
  }
  if (!active && (peer || editor)) {
    setPeer(undefined);
    setEditor(false);
  }
  useEffect(() => {
    if (!active || search === initialQuery || tab !== "people") return;
    const timer = window.setTimeout(() => show("people", search), 240);
    return () => window.clearTimeout(timer);
  }, [active, initialQuery, search, show, tab]);
  useEffect(() => {
    if (!owner || !active) return;
    let current = true;
    void api<{ profile: Listing | null }>("/api/find?user=" + encodeURIComponent(owner), undefined, true)
      .then(({ profile }) => { if (current) { setMine(profile); setMineError(false); setOwnerLoaded(true); } })
      .catch(() => { if (current) setMineError(true); });
    return () => { current = false; };
  }, [active, owner, revision]);

  const params = new URLSearchParams();
  if (initialQuery) params.set("q", initialQuery);
  for (const key of ["role", "topic", "stage", "intent"] as const) if (filters[key]) params.set(key, filters[key]);
  if (filters.match && mine) params.set("match", mine.username);
  const people = useDirectory(params.toString(), active && tab === "people", revision);
  const shortlist = useDirectory(savedNames.length ? "users=" + savedNames.join(",") : null, active && tab === "saved", revision);
  const byPeer = new Map(inbox.rows?.map(row => [row.peer, row]));
  const contacts = inbox.rows?.filter(row => row.state === "connected").map(row => row.peer) ?? [];
  const mutual = interests.entries.filter(e => e.mutual && !byPeer.has(e.peer));
  const checking = !accountChecked || !!(owner && !ownerLoaded && !mineError);
  const edit = () => {
    if (checking) return;
    if (!owner) return login();
    if (mineError) {
      notice("Couldn’t load your profile. Retrying…");
      setRevision(v => v + 1);
      return;
    }
    setEditor(true);
  };
  async function share(username?: string) {
    const url = new URL(viewURL({ screen: "find", q: username && "@" + username }), location.origin).href;
    try {
      if (navigator.share) await navigator.share({ title: username ? "@" + username + " on Hacx" : "Find on Hacx", url });
      else {
        await navigator.clipboard.writeText(url);
        notice("Link copied");
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError") notice("Couldn’t share the link. Try again.");
    }
  }
  const intro = (name: string, profile?: FindProfile) => {
    if (!owner) return login();
    setSuggested(profile);
    setPeer(name);
  };
  const openListing = (name: string) => {
    setSearch("@" + name);
    setFilters(all);
    setExpanded(false);
    show("people", "@" + name);
  };
  function reset() {
    setSearch("");
    setFilters(all);
    setExpanded(false);
    show("people", "");
  }
  const apply = (patch: Partial<Filters>) => setFilters(prev => ({ ...prev, ...patch }));
  const filterCount = [filters.stage, filters.topic, filters.intent, filters.match].filter(Boolean).length;
  const empty = (title: string, action: string, onClick: () => void, icon = UsersRound) =>
    <Blank title={title} action={action} onClick={onClick} icon={icon} />;
  const retry = (message: string, onClick: () => void) =>
    <div className="find-retry" role="alert">{message} <button onClick={onClick}>Retry</button></div>;
  const loading = <div role="status" aria-label="Loading" className="find-loading"><i /><i /><i /></div>;

  const renderRows = (isSaved: boolean) => {
    const { result, error, pending, load } = isSaved ? shortlist : people;
    if (isSaved && !owner) return empty("Save people to meet later", "Sign in", login, Bookmark);
    if (isSaved && !savedNames.length) return empty("No saved profiles", "Find people", () => choose("people"), Bookmark);
    if (!result && !error) return loading;
    const rows = result?.profiles ?? [];
    const missing = isSaved && result && !pending && !error && result.query === "users=" + savedNames.join(",")
      ? savedNames.filter(name => !rows.some(p => p.username === name)) : [];
    return <div aria-busy={pending} className="find-rows">
      {error && retry(error, () => void load())}
      {rows.filter(p => !isSaved || savedNames.includes(p.username)).map(profile => <Person
        key={profile.username} interests={interests} profile={profile} mine={mine} connection={byPeer.get(profile.username)}
        saved={savedNames.includes(profile.username)} open={() => intro(profile.username)} edit={edit}
        share={() => void share(profile.username)} />)}
      {missing.map(name => <div key={name} className="find-retry">@{name} is no longer listed<button onClick={() => togglePerson(name)}>Unsave</button></div>)}
      {!rows.length && !error && !missing.length && !isSaved && (
        params.size ? empty("No matching profiles", "Clear filters", reset, Search)
          : empty("Open to introductions?", owner && mine ? "Share your profile" : "Join Find", owner && mine ? () => void share(owner) : edit)
      )}
      {result?.more && <button className="find-more" disabled={pending} onClick={() => void load(result.page + 1)}>{pending ? "Loading…" : "Show more"}</button>}
    </div>;
  };
  const inboxPanel = !owner ? empty("Your introductions", "Sign in", login, Mail) : <>
    {inbox.error && retry(inbox.error, inbox.refresh)}
    {inbox.rows && <InboxList rows={inbox.rows} open={intro} />}
    {mutual.map(({ peer: name }) => <div key={name} className="find-mutual">
      <Avatar name={name} size={40} onClick={() => openListing(name)} />
      <button className="find-name" onClick={() => openListing(name)}>@{name}<span>Mutual interest</span></button>
      <button className="find-action" aria-label={`Connect with @${name}`} onClick={() => intro(name)}>Connect</button>
    </div>)}
    <WarmIntroductions owner={owner} contacts={contacts} data={warm} openProfile={openListing} />
    {!inbox.error && !warm.loading && !warm.error && !warm.introductions.length && !mutual.length && contacts.length < 2 && (inbox.rows ? !inbox.rows.length && empty("No introductions yet", "Find people", () => choose("people"), Send) : loading)}
  </>;
  const editorAction = <button className="find-icon" disabled={checking} aria-label={mine ? "Edit Find profile" : "Join Find"} onClick={edit}>
    {mine ? <PencilLine size={18} /> : <UserRoundPlus size={20} />}
  </button>;

  return <section className="find-screen" aria-label="Find">
    <header className="find-head">
      <h1>Find</h1>
      <button className="find-action is-outline" disabled={checking} onClick={edit}>{mine ? "Edit profile" : "Join Find"}</button>
    </header>
    {active && tools && createPortal(editorAction, tools)}
    <div className="feed-tabs find-tabs" role="tablist" aria-label="Find" ref={strip}
      onKeyDown={e => {
        const i = tabs.indexOf(tab);
        const index = ({ ArrowLeft: (i + 2) % 3, ArrowRight: (i + 1) % 3, Home: 0, End: 2 } as Record<string, number>)[e.key];
        if (index === undefined) return;
        e.preventDefault();
        e.currentTarget.querySelectorAll<HTMLButtonElement>("button")[index]?.focus();
        choose(tabs[index]);
      }}>
      {tabs.map(id => <button key={id} role="tab" aria-selected={tab === id} tabIndex={tab === id ? 0 : -1}
        className={tab === id ? "active" : ""} onClick={() => choose(id)}>
        <span className="tab-label">{labels[id]}{id === "inbox" && inbox.unread && <i className="find-dot" aria-label="Unread" />}</span>
      </button>)}
      <span className="tab-indicator" aria-hidden="true" />
    </div>
    <TabPager tabs={tabs} current={tab} onSelect={choose} stripRef={strip} className="find-pager"
      panelProps={key => ({ role: "tabpanel", "aria-label": labels[key] })}
      render={key => key === "inbox" ? inboxPanel : key === "saved" ? renderRows(true) : <>
        <div className="find-discover">
          <div className="find-search-row">
            <form role="search" onSubmit={e => { e.preventDefault(); show("people", search); input.current?.blur(); }}>
              <Search size={18} />
              <input ref={input} type="search" placeholder="People, companies, topics" aria-label="Search people" value={search}
                maxLength={100} onChange={e => setSearch(e.target.value)} autoComplete="off" autoCapitalize="none" />
              {search && <button type="button" aria-label="Clear search" onClick={() => { setSearch(""); input.current?.focus(); }}><X size={18} /></button>}
            </form>
            <button className="find-icon" aria-expanded={expanded} aria-label="Filter people" aria-pressed={!!filterCount}
              onClick={() => setExpanded(v => !v)}><SlidersHorizontal size={18} />{filterCount > 0 && <i className="find-dot" />}</button>
          </div>
          <div className="find-facets" role="group" aria-label="Roles">
            {["", ...FIND_ROLES].map(role => <button key={role} aria-pressed={role === filters.role} onClick={() => apply({ role })}>
              {role ? role + "s" : "All"}
            </button>)}
          </div>
          <div className="find-refine" data-open={expanded} inert={!expanded}>
            <div>
              <div className="find-selects">
                <select aria-label="Topic" value={filters.topic} onChange={e => apply({ topic: e.target.value })}>
                  <option value="">All topics</option>{FIND_TOPICS.map(t => <option key={t}>{t}</option>)}
                </select>
                <select aria-label="Stage" value={filters.stage} onChange={e => apply({ stage: e.target.value })}>
                  <option value="">All stages</option>{FIND_STAGES.map(t => <option key={t}>{t}</option>)}
                </select>
              </div>
              <div className="find-selects">
                <select aria-label="Signal" value={filters.intent} onChange={e => apply({ intent: e.target.value })}>
                  <option value="">Any signal</option>
                  {SIGNAL_INTENTIONS.map(id => <option key={id} value={id}>{SIGNAL_LABELS[id]}</option>)}
                </select>
              {mine && <button className="find-match" aria-label="Shared topics and stage" aria-pressed={filters.match} onClick={() => apply({ match: !filters.match })}>
                <span>{filters.match && <Check size={14} />}</span>Shared focus
              </button>}
              </div>
            </div>
          </div>
          {!expanded && filterCount > 0 && <button className="find-reset" onClick={() => setFilters(all)}>
            {[filters.topic, filters.stage, filters.intent && SIGNAL_LABELS[filters.intent as keyof typeof SIGNAL_LABELS], filters.match && "Shared focus"].filter(Boolean).join(" · ")} <X size={14} />
          </button>}
        </div>
        {owner && mine && !params.size && !search && <>
          <div className="find-availability">
            <FindSignals owner={owner} username={owner} signal={mine.signal} onChange={signal => {
              setMine({ ...mine, signal: signal ?? undefined });
              setRevision(n => n + 1);
            }} />
          </div>
          <DailyMatches key={revision} owner={owner} active={active && tab === "people"}
            onProfile={openListing} onConnect={p => intro(p.username, p)} excluded={[...byPeer.keys()]} />
        </>}
        {interests.error && retry(interests.error, interests.refresh)}
        {renderRows(false)}
        <button className="find-more" onClick={() => void share(mine?.username)}><Share size={18} />{mine ? "Share my profile" : "Invite someone"}</button>
      </>} />
    {active && editor && owner && <FindEditor owner={owner} initial={mine} onClose={() => setEditor(false)}
      onSaved={profile => {
        setEditor(false);
        setMine(profile);
        setRevision(n => n + 1);
        reset();
        notice(profile ? "Profile published" : "Profile removed");
      }} />}
    {active && peer && owner && <ConnectionDialog key={peer} owner={owner} peer={peer} initial={byPeer.get(peer) ?? null}
      drafts={drafts} viewProfile={() => { setPeer(undefined); nav({ screen: "profile", name: peer }); }}
      lookingFor={suggested?.lookingFor ?? (tab === "saved" ? shortlist : people).result?.profiles.find(p => p.username === peer)?.lookingFor}
      onChange={next => inbox.change(peer, next)} onClose={() => { setPeer(undefined); void inbox.refresh(); }} />}
  </section>;
}
