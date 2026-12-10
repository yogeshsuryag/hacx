"use client";
import { useState } from "react";
import { LoaderCircle } from "lucide-react";
import { Dialog } from "@/components/common";
import { api } from "@/lib/client";
import { markHacxUser } from "@/lib/hacx-users";
import { resizeToWebp } from "@/lib/image-resize";
import { mediaUrl, type MediaKind } from "@/lib/profile-media";
import {
  PROFILE_LIMITS, PROFILE_TAGS, PROFILE_TAG_LABELS, normalizeProfileInput,
  type ProfileTag, type PublicProfile,
} from "@/lib/profile";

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
  saved: (profile: PublicProfile) => void;
}) {
  const [name, setName] = useState(initial.display_name),
    [building, setBuilding] = useState(initial.building),
    [bio, setBio] = useState(initial.bio),
    [tags, setTags] = useState<ProfileTag[]>(initial.tags),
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
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const profile = normalizeProfileInput({ display_name: name, building, bio, tags, x, github, linkedin, email, phone, website });
      const d = await api<{ profile: PublicProfile }>("/api/profile", { profile });
      markHacxUser(username);
      const v = { avatar_v: d.profile.avatar_v, banner_v: d.profile.banner_v };
      for (const [kind, pick] of [["avatar", avatar], ["banner", banner]] as const) {
        if (pick.blob) v[`${kind}_v`] = await sendMedia(kind, pick.blob);
        else if (pick.remove && v[`${kind}_v`]) v[`${kind}_v`] = await sendMedia(kind, null);
      }
      saved({ ...d.profile, ...v });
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
  const toggle = (tag: ProfileTag) => setTags((current) => current.includes(tag) ? current.filter((t) => t !== tag) : [...current, tag]);
  return (
    <Dialog close={close} label="Edit profile">
      <div className="login-content profile-editor">
        <h2>Edit profile</h2>
        <form onSubmit={submit}>
          <div className="profile-media">
            <div className="profile-media-banner">{shown("banner", banner) && <img src={shown("banner", banner)} alt="Banner preview" />}</div>
            <div className="profile-media-actions">
              <label>Banner<input type="file" accept="image/*" aria-label="Banner image" onChange={(e) => { void choose("banner", e.target.files?.[0]); e.target.value = ""; }} /></label>
              {shown("banner", banner) && <button type="button" onClick={() => setBanner({ remove: true })}>Remove banner</button>}
            </div>
            <div className="profile-media-row">
              <div className="profile-media-avatar">{shown("avatar", avatar) && <img src={shown("avatar", avatar)} alt="Photo preview" />}</div>
              <div className="profile-media-actions">
                <label>Photo<input type="file" accept="image/*" aria-label="Profile photo" onChange={(e) => { void choose("avatar", e.target.files?.[0]); e.target.value = ""; }} /></label>
                {shown("avatar", avatar) && <button type="button" onClick={() => setAvatar({ remove: true })}>Remove photo</button>}
              </div>
            </div>
          </div>
          <label>Name
            <input value={name} maxLength={PROFILE_LIMITS.displayName} onChange={(e) => setName(e.target.value)} placeholder={username} autoComplete="off" />
          </label>
          <label>What I’m building
            <input value={building} maxLength={PROFILE_LIMITS.building} onChange={(e) => setBuilding(e.target.value)} placeholder="A one-line pitch" autoComplete="off" />
          </label>
          <fieldset className="profile-editor-tags">
            <legend>Tags</legend>
            {PROFILE_TAGS.map((tag) => (
              <button type="button" key={tag} className={`profile-chip${tags.includes(tag) ? " is-on" : ""}`} aria-pressed={tags.includes(tag)} onClick={() => toggle(tag)}>{PROFILE_TAG_LABELS[tag]}</button>
            ))}
          </fieldset>
          <label>Bio
            <textarea value={bio} maxLength={PROFILE_LIMITS.bio} rows={3} onChange={(e) => setBio(e.target.value)} placeholder="Shown instead of your Hacker News about" />
            <span className="profile-editor-count">{bio.length}/{PROFILE_LIMITS.bio}</span>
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
