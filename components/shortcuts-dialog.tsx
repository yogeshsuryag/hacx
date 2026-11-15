"use client";
import { Dialog } from "@/components/common";
const shortcuts = [["/","Search"],["n","Compose"],["h","Home"],["b","Bookmarks"],["j / k","Move through items"],["Enter / o","Open item"],["l","Upvote"],["r","Reply"],["m","Bookmark"],["s","Share"],["g then h","Home"],["g then e","Explore"],["g then n","Notifications"],["g then p","Profile"],["g then b","Bookmarks"],["?","Shortcuts"]];
export function ShortcutsDialog({ close }: { close: () => void }) { return <Dialog label="Keyboard shortcuts" close={close}><h2>Keyboard shortcuts</h2><div className="shortcut-list">{shortcuts.map(([key,label])=><div key={key}><kbd>{key}</kbd><span>{label}</span></div>)}</div></Dialog>; }
