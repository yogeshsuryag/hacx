"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { topics } from "@/lib/hn";
import { useApp } from "@/components/app-context";

const DISMISSED_KEY = "hacx-topic-picker-dismissed";

/** Topic onboarding. `card` is the For you prompt; `inline` is chips only. */
export function TopicPicker({ variant, onPick }: { variant: "card" | "inline"; onPick?: () => void }) {
  const { prefs, update } = useApp();
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;
  const toggle = (topic: string) => {
    onPick?.();
    update({
      interests: prefs.interests.includes(topic)
        ? prefs.interests.filter((i) => i !== topic)
        : [...prefs.interests, topic],
    });
  };
  const chips = (
    <div className="topic-pills">
      {topics.map((topic) => {
        const selected = prefs.interests.includes(topic);
        return (
          <button
            key={topic}
            aria-pressed={selected}
            className={selected ? "selected" : ""}
            onClick={() => toggle(topic)}
          >
            {topic}
            {selected && <Check size={14} aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
  if (variant === "inline") return <div className="topic-picker-inline">{chips}</div>;
  const done = () => {
    try { localStorage.setItem(DISMISSED_KEY, "1"); } catch { /* private mode */ }
    setDismissed(true);
  };
  return (
    <section className="topic-picker-card" aria-labelledby="topic-picker-heading">
      <h2 id="topic-picker-heading">Choose what you want to see</h2>
      <p>Follow topics to tune For you. You can change this anytime in Settings.</p>
      {chips}
      <button className="topic-picker-done" onClick={done}>Done</button>
    </section>
  );
}
