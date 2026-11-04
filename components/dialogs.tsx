"use client";
import React, { useState, useEffect } from "react";
import { ArrowUpRight, LoaderCircle } from "lucide-react";
import { plain } from "@/lib/hn";
import { Composer, memory, api, stored, saveLocal } from "@/lib/client";
import { useApp } from "@/components/app-context";
import { Avatar, Dialog } from "@/components/common";

export function Login({
  close,
  onLogin,
}: {
  close: () => void;
  onLogin: (u: { id: string }) => Promise<void>;
}) {
  const [name, setName] = useState(""),
    [password, setPassword] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const d = await api<{ user: { id: string } }>("/api/account", {
        action: "login",
        username: name.trim(),
        password,
      });
      setPassword("");
      await onLogin(d.user);
      close();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog close={close} label="Sign in to Hacx">
      <div className="login-content">
        <div className="brand">
          hacx<span>↗</span>
        </div>
        <h2>Good to have you here.</h2>
        <p>
          Sign in with your Hacker News account.
          <br />
          One identity. Every conversation.
        </p>
        <form onSubmit={submit}>
          <label>
            Username
            <input
              required
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your HN username"
              autoFocus
            />
          </label>
          <label>
            Password
            <input
              required
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Your HN password"
            />
          </label>
          {error && (
            <p className="inline-error" role="alert">
              {error}
            </p>
          )}
          <button className="primary" disabled={busy}>
            {busy ? (
              <>
                <LoaderCircle size={17} className="spin" />
                Signing in…
              </>
            ) : (
              "Sign in"
            )}
          </button>
        </form>
        <p className="privacy-note">
          Your password is sent securely to Hacker News and never stored by
          Hacx. Your HN session lets you vote and reply here.
        </p>
        <div className="login-links">
          <a
            href="https://news.ycombinator.com/forgot"
            target="_blank"
            rel="noopener noreferrer"
          >
            Forgot password?
          </a>
          <a
            href="https://news.ycombinator.com/login"
            target="_blank"
            rel="noopener noreferrer"
          >
            Create an HN account
            <ArrowUpRight size={13} />
          </a>
        </div>
      </div>
    </Dialog>
  );
}

export function Compose({
  config,
  close,
}: {
  config: Composer;
  close: () => void;
}) {
  const { user, notice } = useApp();
  const { item, quote } = config,
    key = `hacx-draft-${quote ? "quote" : item?.id || "post"}`;
  const [text, setText] = useState(() => stored<string>(key, "")),
    [title, setTitle] = useState(""),
    [url, setUrl] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => saveLocal(key, text), [key, text]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (quote)
        await api("/api/social", {
          action: text.trim() ? "quote" : "repost",
          id: item!.id,
          text,
        });
      else
        await api(
          "/api/account",
          item
            ? { action: "reply", id: item.id, text }
            : { action: "submit", title, url, text },
        );
      saveLocal(key, "");
      notice(
        quote
          ? text.trim()
            ? "Quote posted to Hacx"
            : "Reposted on Hacx"
          : item
            ? "Reply published on Hacker News"
            : "Post submitted to Hacker News",
      );
      if (item) memory.delete(`/api/hn?action=item&id=${item.id}`);
      close();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      close={close}
      label={quote ? "Quote post" : item ? "Write a reply" : "Create a post"}
    >
      <form className="composer" onSubmit={submit}>
        <div className="composer-heading">
          <span>
            {quote
              ? "Add your perspective"
              : item
                ? "Join the conversation"
                : "Something worth sharing?"}
          </span>
          <span className="composer-destination">
            {quote ? "Hacx" : "Hacker News"}
            <ArrowUpRight size={13} />
          </span>
        </div>
        <div className="compose-body">
          <Avatar name={user?.id} />
          <div className="compose-inputs">
            {!item && (
              <>
                <input
                  aria-label="Post title"
                  placeholder="A clear, descriptive title"
                  value={title}
                  maxLength={80}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
                <input
                  aria-label="Article URL"
                  type="url"
                  placeholder="Article URL (optional for a text post)"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                />
              </>
            )}
            <textarea
              aria-label={item ? "Your reply" : "Post text"}
              placeholder={
                quote
                  ? "What’s your take?"
                  : item
                    ? "A thoughtful reply goes a long way…"
                    : "Tell the community more…"
              }
              value={text}
              maxLength={quote ? 5000 : 10000}
              onChange={(e) => setText(e.target.value)}
              required={Boolean(item && !quote)}
              autoFocus
            />
            {item && (
              <div className="quoted-post">
                <strong>{item.by}</strong>
                <p>{plain(item.title || item.text).slice(0, 260)}</p>
                <small>
                  {quote ? "Shared from" : "Replying on"} Hacker News
                </small>
              </div>
            )}
          </div>
        </div>
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
        <div className="composer-bottom">
          <small>
            {text.length.toLocaleString()} / {quote ? "5,000" : "10,000"} ·
            Draft saved on this device
          </small>
          <button
            className="primary"
            disabled={
              busy ||
              (!item && !title.trim()) ||
              (Boolean(item && !quote) && !text.trim())
            }
          >
            {busy ? (
              <LoaderCircle size={17} className="spin" />
            ) : quote ? (
              text.trim() ? (
                "Post quote"
              ) : (
                "Repost"
              )
            ) : item ? (
              "Reply"
            ) : (
              "Post"
            )}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
