import type { Item } from "./hn.ts";
export type PublicationInput =
  | { action: "reply"; id: number; text: string }
  | { action: "submit"; title: string; url: string; text: string };
export type PublicationStatus = "preparing" | "sending" | "pending" | "not_sent" | "confirmed" | "existing";
export type PublicationReceipt = {
  key: string;
  username: string;
  fingerprint: string;
  status: PublicationStatus;
  baseline: number;
  created: number;
  sent: number | null;
  item: number | null;
  destination: string | null;
  error: string | null;
};
export type PublicationResult = {
  status: "pending" | "not_sent" | "confirmed" | "existing";
  location?: string;
  dead?: boolean;
  deleted?: boolean;
  error?: string;
};
export type PublicationAttempt = { key: string; input: PublicationInput };
export type PublicationStore = {
  claim: (receipt: PublicationReceipt) => Promise<{ created: boolean; receipt: PublicationReceipt }>;
  update: (key: string, owner: string, patch: Partial<PublicationReceipt>) => Promise<void>;
};
export type PublicationDependencies = {
  store: PublicationStore;
  fingerprint: (value: string) => Promise<string>;
  submitted: (owner: string) => Promise<number[]>;
  candidates: (owner: string, since: number, through: number, input: PublicationInput) => Promise<number[]>;
  item: (id: number) => Promise<Item | null>;
  page: (url: string, fields?: URLSearchParams) => Promise<Response>;
  confirmDelays?: number[];
  now?: () => number;
};
