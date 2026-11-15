import { useEffect, useRef, useState } from "react";
import { Check, X } from "lucide-react";

export type ToastAction = { label: string; undo: () => void };
export function Toast({ message, action, dismiss }: { message: string; action?: ToastAction; dismiss: () => void }) {
  const [paused, setPaused] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    if (paused || !message) return;
    timer.current = setTimeout(dismiss, 5000);
    return () => clearTimeout(timer.current);
  }, [message, paused, dismiss]);
  if (!message) return null;
  return <div className="toast" role="status" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setPaused(false); }}>
    <Check size={17} aria-hidden="true" /> <span>{message}</span>
    {action && <button className="toast-action" onClick={() => { action.undo(); dismiss(); }}>{action.label}</button>}
    <button aria-label="Dismiss message" onClick={dismiss}><X size={15} /></button>
  </div>;
}
