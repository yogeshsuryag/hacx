import type { Metadata } from "next";
import Hacx from "@/components/hacx";
import { ClockProvider } from "@/components/time";
import { getItem, plain, frontPage } from "@/lib/hn";
const origin = "https://hacx.fastgnome256.chatgpt.site";
export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const p = await searchParams,
    id = Number(p.post);
  let title = "Hacx",
    description = "Hacker News";
  if (Number.isSafeInteger(id) && id > 0) {
    try {
      const item = await getItem(id);
      if (item) {
        title = `${plain(item.title || "A Hacker News conversation")} — Hacx`;
        description =
          plain(item.text || "").slice(0, 180) ||
          `${item.descendants || 0} replies · ${item.score || 0} points. Join the conversation on Hacx.`;
      }
    } catch {}
  }
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      siteName: "Hacx",
      url:
        Number.isSafeInteger(id) && id > 0 ? `${origin}/?post=${id}` : origin,
      images: [`${origin}/icons/icon-512.png`],
    },
    twitter: {
      card: "summary",
      title,
      description,
      images: [`${origin}/icons/icon-512.png`],
    },
  };
}
export default async function Home({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const p = await searchParams,
    id = Number(p.post);
  const initialView =
    Number.isSafeInteger(id) && id > 0
      ? { screen: "post", id }
      : typeof p.user === "string"
        ? { screen: "profile", name: p.user }
        : {
            screen: typeof p.view === "string" ? p.view : "home",
            q: typeof p.q === "string" ? p.q : undefined,
          };
  const initialItems =
    initialView.screen === "home" ? await frontPage().catch(() => []) : [];
  const initialItem =
    initialView.screen === "post" ? await getItem(id).catch(() => null) : null;
  return (
    <ClockProvider initialNow={Date.now()}>
      <Hacx
        initialView={initialView}
        initialItems={initialItems}
        initialItem={initialItem || undefined}
      />
    </ClockProvider>
  );
}
