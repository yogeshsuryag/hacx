"use client";
import { useEffect, useState } from "react";
import { LoaderCircle, Pencil } from "lucide-react";
import { Avatar, Dialog } from "@/components/common";
import { HacxWordmark } from "@/components/hacx-mark";
import { api } from "@/lib/client";
import { markHacxUser } from "@/lib/hacx-users";
import { resizeToWebp } from "@/lib/image-resize";
import { mediaUrl, type MediaKind } from "@/lib/profile-media";
import {
  PROFILE_LIMITS, normalizeProfileInput, type PublicProfile,
} from "@/lib/profile";
import { ABOUT_MAX, cleanAbout } from "@/lib/hn-profile-form";

type Pick = { blob?: Blob; preview?: string; remove?: boolean };

async function sendMedia(kind: MediaKind, blob: Blob | null): Promise<number> {
  const r = await fetch(`/api/profile/media?kind=${kind}`, blob
    ? { method: "POST", headers: { "Content-Type": "image/webp" }, body: blob }
    : { method: "DELETE" });
  const d = (await r.json()) as { v?: number; error?: string };
  if (!r.ok) throw new Error(d.error || "Could not save the image.");
  return d.v || 0;
}

/** "Edit profile" sheet. Values are validated here for fast feedback and again on the server. */
export function ProfileEditor({ username, initial, close, saved }: {
  username: string;
  initial: PublicProfile;
  close: () => void;
  saved: (profile: PublicProfile, about?: string) => void;
}) {
  const [name, setName] = useState(initial.display_name),
    [about, setAbout] = useState(""),
    [aboutOriginal, setAboutOriginal] = useState<string | null>(null),
    [aboutError, setAboutError] = useState(""),
    [x, setX] = useState(initial.x ? `@${initial.x}` : ""),
    [github, setGithub] = useState(initial.github ? `@${initial.github}` : ""),
    [linkedin, setLinkedin] = useState(initial.linkedin ? `in/${initial.linkedin}` : ""),
    [email, setEmail] = useState(initial.email),
    [phone, setPhone] = useState(initial.phone),
    [website, setWebsite] = useState(initial.website),
    [avatar, setAvatar] = useState<Pick>({}),
    [banner, setBanner] = useState<Pick>({}),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  // The bio is the Hacker News "about": load the raw text from HN so what you see is what HN has.
  useEffect(() => {
    let active = true;
    void api<{ about: string }>("/api/profile/about", undefined, true)
      .then((d) => { if (active) { setAbout(d.about); setAboutOriginal(d.about); } })
      .catch((e) => { if (active) setAboutError((e as Error).message); });
    return () => { active = false; };
  }, []);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const profile = normalizeProfileInput({ display_name: name, x, github, linkedin, email, phone, website });
      // Write the bio through to Hacker News first. If HN refuses, nothing is saved here either.
      let newAbout: string | undefined;
      if (aboutOriginal !== null && cleanAbout(about) !== cleanAbout(aboutOriginal)) {
        const next = cleanAbout(about);
        const w = await api<{ about: string }>("/api/profile/about", { about: next });
        newAbout = w.about;
        setAboutOriginal(next);
      }
      const d = await api<{ profile: PublicProfile }>("/api/profile", { profile });
      markHacxUser(username);
      // Text is already stored. Show it even if a later image write fails.
      saved({ ...d.profile }, newAbout);
      const v = { avatar_v: d.profile.avatar_v, banner_v: d.profile.banner_v };
      for (const [kind, pick] of [["avatar", avatar], ["banner", banner]] as const) {
        if (pick.blob) v[`${kind}_v`] = await sendMedia(kind, pick.blob);
        else if (pick.remove && v[`${kind}_v`]) v[`${kind}_v`] = await sendMedia(kind, null);
        else continue;
        markHacxUser(username, v.avatar_v);
        saved({ ...d.profile, ...v });
      }
      close();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  async function choose(kind: MediaKind, file: File | undefined) {
    if (!file) return;
    setError("");
    try {
      const blob = await resizeToWebp(file, kind);
      (kind === "avatar" ? setAvatar : setBanner)({ blob, preview: URL.createObjectURL(blob) });
    } catch (err) {
      setError((err as Error).message);
    }
  }
  const shown = (kind: MediaKind, pick: Pick) =>
    pick.remove ? "" : pick.preview || (initial[`${kind}_v`] ? mediaUrl(username, kind, initial[`${kind}_v`]) : "");
  return (
    <Dialog close={close} label="Edit profile">
      <div className="login-content profile-editor">
        <h2>Edit profile</h2>
        <form onSubmit={submit}>
          <div className="profile-media">
            <label className="profile-media-banner x-profile-banner">
              {shown("banner", banner) ? <img src={shown("banner", banner)} alt="Banner preview" /> : <HacxWordmark className="x-profile-mark" cap={44} title="hacx" />}
              <span className="profile-media-edit" aria-hidden="true"><Pencil size={16} aria-hidden="true" /></span>
              <input type="file" accept="image/*" aria-label="Edit banner" onChange={(e) => { void choose("banner", e.target.files?.[0]); e.target.value = ""; }} />
            </label>
            {shown("banner", banner) && <div className="profile-media-actions"><button type="button" onClick={() => setBanner({ remove: true })}>Remove banner</button></div>}
            <div className="profile-media-row">
              <label className="profile-media-avatar">
                <span className="profile-media-avatar-frame">
                  {shown("avatar", avatar) ? <img src={shown("avatar", avatar)} alt="Photo preview" /> : <Avatar name={username} size={56} user={false} />}
                </span>
                <span className="profile-media-edit" aria-hidden="true"><Pencil size={16} aria-hidden="true" /></span>
                <input type="file" accept="image/*" aria-label="Edit photo" onChange={(e) => { void choose("avatar", e.target.files?.[0]); e.target.value = ""; }} />
              </label>
              {shown("avatar", avatar) && <div className="profile-media-actions"><button type="button" onClick={() => setAvatar({ remove: true })}>Remove photo</button></div>}
            </div>
          </div>
          <label>Name
            <input value={name} maxLength={PROFILE_LIMITS.displayName} onChange={(e) => setName(e.target.value)} placeholder={username} autoComplete="off" />
          </label>
          <label>Bio (your Hacker News about)
            <textarea value={about} maxLength={ABOUT_MAX} rows={4} disabled={aboutOriginal === null} onChange={(e) => setAbout(e.target.value)} placeholder={aboutError ? "" : aboutOriginal === null ? "Loading from Hacker News…" : "Tell people about yourself"} />
            <span className={aboutError ? "inline-error" : "profile-editor-hint"}>{aboutError || "Saved to your Hacker News profile, so it shows there too."}</span>
          </label>
          <label>X
            <input value={x} onChange={(e) => setX(e.target.value)} placeholder="@handle or x.com link" autoCapitalize="none" spellCheck={false} />
          </label>
          <label>GitHub
            <input value={github} onChange={(e) => setGithub(e.target.value)} placeholder="@handle or github.com link" autoCapitalize="none" spellCheck={false} />
          </label>
          <label>LinkedIn
            <input value={linkedin} onChange={(e) => setLinkedin(e.target.value)} placeholder="linkedin.com/in/your-name" autoCapitalize="none" spellCheck={false} />
          </label>
          <label>Email
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoCapitalize="none" spellCheck={false} />
            <span className="profile-editor-hint">Visible to anyone who views your profile.</span>
          </label>
          <label>Phone
            <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98765 43210" autoComplete="off" />
            <span className="profile-editor-hint">Visible to anyone who views your profile.</span>
          </label>
          <label>Website
            <input value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://example.com" inputMode="url" autoCapitalize="none" spellCheck={false} />
          </label>
          {error && <p className="inline-error" role="alert">{error}</p>}
          <button className="primary" disabled={busy}>{busy ? <><LoaderCircle size={17} className="spin" />Saving…</> : "Save"}</button>
        </form>
        <p className="privacy-note">Everything here is public. Links are plain text you enter and are not verified.</p>
      </div>
    </Dialog>
  );
}
