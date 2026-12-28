"use client";
import { createContext, useContext } from "react";
import { type Item } from "@/lib/hn";
import { Saved, Preferences, View, ItemUpdate } from "@/lib/client";

export type AppContext = {
  user: { id: string } | null;
  publication: number;
  publicationParent?: number;
  itemUpdates: Record<number, ItemUpdate>;
  updated: (item: Item, owner: string) => boolean;
  published: (location?: string, parent?: number) => void;
  saved: Saved[];
  prefs: Preferences;
  /** Persists and syncs a preference patch (same helper Settings uses). */
  update: (p: Partial<Preferences>) => void;
  nav: (v: View, options?: { focus?: boolean; replace?: boolean; motion?: "none" }) => void;
  goBack: (fallback?: View) => void;
  /** Opens a story's article in the in-app browser sheet. */
  openWeb: (item: Item, opener?: HTMLElement | null) => void;
  openFeedback: () => void;
  openNotes?: (story: number, title: string, opener: HTMLElement) => void;
  notice: (s: string, action?: { label: string; undo: () => void }) => void;
  login: () => void;
  bookmark: (item: Item) => void;
  follow: (name: string) => void;
  togglePerson: (name: string) => void;
  saveSearch: (query: string) => void;
  removeSearch: (target: string) => void;
  vote: (item: Item, undo?: boolean) => Promise<boolean>;
  compose: (item?: Item, quote?: boolean) => void;
  markRead: (item: Item, scroll?: number) => void;
  votes: Record<number, { liked: boolean; score?: number }>;
  loadVotes: (id: number) => void;
};

export const Context = createContext<AppContext>(null!);

export const useApp = () => useContext(Context);
