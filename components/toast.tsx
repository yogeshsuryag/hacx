import { useEffect, useRef, useState } from "react";
import { Check, X } from "lucide-react";
import { createToastTimer, runToastUndo } from "@/lib/toast";

export type ToastAction = { label: string; undo: () => void };
export function Toast({ message, id, action, dismiss }: { message: string; id?: number; action?: ToastAction; dismiss: () => void }) {
  const [paused, setPaused] = useState(false);
  const dismissRef = useRef(dismiss);
  dismissRef.current = dismiss;
  useEffect(() => {
    if (paused || !message) return;
    const timer = createToastTimer(() => dismissRef.current());
    timer.start();
    return () => timer.dispose();
  }, [message, id, paused]);
  if (!message) return null;
  return <div className="toast" role="status" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setPaused(false); }}>
    <Check size={17} aria-hidden="true" /> <span>{message}</span>
    {action && <button className="toast-action" onClick={() => runToastUndo(action.undo, dismiss)}>{action.label}</button>}
    <button aria-label="Dismiss message" onClick={dismiss}><X size={15} /></button>
  </div>;
}
