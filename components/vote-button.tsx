"use client";

import { useRef, useState, type ReactNode } from "react";
import { Heart } from "lucide-react";
import "./vote-heart.css";

/** A heart represents an HN upvote. Only a confirmed write triggers the pop. */
export function VoteButton({ liked, onVote, children, className = "", keyboard = false, size = 18, disabled = false }: {
  liked: boolean;
  onVote: () => Promise<boolean>;
  children?: ReactNode;
  className?: string;
  keyboard?: boolean;
  size?: number;
  disabled?: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [confirmation, setConfirmation] = useState(0);
  const writing = useRef(false);

  async function activate() {
    if (writing.current || disabled) return;
    writing.current = true;
    setPending(true);
    try {
      const succeeded = await onVote();
      if (succeeded && !liked) setConfirmation(value => value + 1);
    } finally {
      writing.current = false;
      setPending(false);
    }
  }

  return <button
    type="button"
    className={`vote-button${liked ? " liked" : ""}${className ? ` ${className}` : ""}`}
    aria-label={liked ? "Upvoted" : "Upvote"}
    aria-pressed={liked}
    aria-busy={pending || undefined}
    title={liked ? "Remove upvote on Hacker News" : "Upvote on Hacker News"}
    data-kbd={keyboard ? "vote" : undefined}
    disabled={disabled || pending}
    onClick={() => void activate()}
  >
    <span key={confirmation} className="pop-icon vote-heart" data-confirmed={confirmation > 0 || undefined} aria-hidden="true">
      <Heart size={size} fill={liked ? "currentColor" : "none"} />
    </span>
    {children}
  </button>;
}
