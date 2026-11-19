import { useEffect, useRef, useState } from "react";
import { Check, X } from "lucide-react";
import { createToastTimer, runToastUndo } from "@/lib/toast";

const EXIT_MS = 160;

export type ToastAction = { label: string; undo: () => void };
export function Toast({ message, id, action, dismiss }: { message: string; id?: number; action?: ToastAction; dismiss: () => void }) {
  const [paused, setPaused] = useState(false);
  const [display, setDisplay] = useState(message);
  const [leaving, setLeaving] = useState(false);
  const dismissRef = useRef(dismiss);
  dismissRef.current = dismiss;
  const timer = useRef<number | null>(null);
  const leavingRef = useRef(false);

  const clearTimer = () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  };
  // Hold this instance — and its key — for the exit window, then let the owner
  // unmount it. A replacement has a new key, so its old instance leaves at once.
  const leave = (finish: () => void) => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    setLeaving(true);
    clearTimer();
    timer.current = window.setTimeout(finish, EXIT_MS);
  };
  const requestDismiss = () => leave(() => dismissRef.current());
  const dismissRefFn = useRef(requestDismiss);
  dismissRefFn.current = requestDismiss;

  useEffect(() => {
    if (paused || !message) return;
    const auto = createToastTimer(() => dismissRefFn.current());
    auto.start();
    return () => auto.dispose();
  }, [message, id, paused]);

  // A cleared message keeps its last text on screen for the exit window.
  useEffect(() => {
    if (message) {
      clearTimer();
      leavingRef.current = false;
      setLeaving(false);
      setDisplay(message);
      return;
    }
    if (!display) return;
    leave(() => setDisplay(""));
    return clearTimer;
  }, [message]);

  useEffect(() => () => clearTimer(), []);

  if (!display) return null;
  return <div className={`toast${leaving ? " is-leaving" : ""}`} role="status" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setPaused(false); }}>
    <Check size={17} aria-hidden="true" /> <span>{display}</span>
    {action && <button className="toast-action" onClick={() => runToastUndo(action.undo, requestDismiss)}>{action.label}</button>}
    <button aria-label="Dismiss message" onClick={requestDismiss}><X size={15} /></button>
  </div>;
}
