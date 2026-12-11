/**
 * t154u: swipes are driven by Touch Events, not Pointer Events.
 *
 * On Android Chrome a touch pointer stream is cancelled (`pointercancel`) the
 * moment the browser claims the gesture for panning (any ancestor that
 * re-enables pan-x, a scroller, the overscroll/back affordance...), and a
 * cancelled stream killed the Home pager, the tab pagers and the back swipe
 * mid-drag. Touch events keep arriving for the whole gesture whatever the
 * browser does with it, so the slide tracks the finger 1:1 from anywhere.
 *
 * The handlers keep a pointer-shaped point so the gesture maths is unchanged.
 */
export type GesturePoint = {
  pointerId: number;
  pointerType: "touch";
  clientX: number;
  clientY: number;
  timeStamp: number;
  target: EventTarget | null;
  /** "pointerdown" | "pointermove" | "pointerup" | "pointercancel" */
  type: string;
};

export type TouchGestureHandlers = {
  down?: (point: GesturePoint) => void;
  move?: (point: GesturePoint) => void;
  up?: (point: GesturePoint) => void;
  cancel?: (point: GesturePoint) => void;
};

export function gesturePoint(event: TouchEvent, touch: Touch, type: string): GesturePoint {
  return {
    pointerId: touch.identifier,
    pointerType: "touch",
    clientX: touch.clientX,
    clientY: touch.clientY,
    timeStamp: event.timeStamp,
    // touchmove/end target the element the touch started on, like a captured pointer.
    target: event.target,
    type,
  };
}

/** Bind passive touch listeners; returns the cleanup. A second finger cancels. */
export function bindTouchGesture(start: EventTarget, handlers: TouchGestureHandlers, track: EventTarget = start) {
  const opts: AddEventListenerOptions = { passive: true };
  // If the touchstart target unmounts mid-gesture (e.g. a link preview re-layout),
  // subsequent touchmove/touchend events fire only on that detached target and never
  // bubble to window. Listen on active targets directly and dedupe via WeakSet.
  const seen = new WeakSet<Event>();
  const activeTouches = new Map<number, EventTarget>();
  const targetListeners = new Map<EventTarget, () => void>();

  const releaseTarget = (target: EventTarget) => {
    for (const active of activeTouches.values()) {
      if (active === target) return;
    }
    const stop = targetListeners.get(target);
    if (stop) {
      stop();
      targetListeners.delete(target);
    }
  };

  const releaseAllTargets = () => {
    activeTouches.clear();
    for (const stop of targetListeners.values()) stop();
    targetListeners.clear();
  };

  const each = (event: TouchEvent, type: string, fn?: (point: GesturePoint) => void) => {
    if (!fn) return;
    for (const touch of Array.from(event.changedTouches)) fn(gesturePoint(event, touch, type));
  };

  const onMove = (event: Event) => {
    if (seen.has(event)) return;
    seen.add(event);
    each(event as TouchEvent, "pointermove", handlers.move);
  };

  const finish = (event: Event, type: "pointerup" | "pointercancel", fn?: (point: GesturePoint) => void) => {
    if (seen.has(event)) return;
    seen.add(event);
    const e = event as TouchEvent;
    each(e, type, fn);
    const ended = Array.from(e.changedTouches).map((touch) => touch.identifier);
    const candidates = new Set<EventTarget>();
    for (const id of ended) {
      const target = activeTouches.get(id);
      if (target) {
        activeTouches.delete(id);
        candidates.add(target);
      }
    }
    if (!e.touches?.length) releaseAllTargets();
    else for (const target of candidates) releaseTarget(target);
  };

  const onEnd = (event: Event) => finish(event, "pointerup", handlers.up);
  const onCancel = (event: Event) => finish(event, "pointercancel", handlers.cancel ?? handlers.up);

  const trackTarget = (target: EventTarget | null) => {
    if (!target || target === track || targetListeners.has(target)) return;
    target.addEventListener("touchmove", onMove, opts);
    target.addEventListener("touchend", onEnd, opts);
    target.addEventListener("touchcancel", onCancel, opts);
    targetListeners.set(target, () => {
      target.removeEventListener("touchmove", onMove);
      target.removeEventListener("touchend", onEnd);
      target.removeEventListener("touchcancel", onCancel);
    });
  };

  const onStart = (event: Event) => {
    if (seen.has(event)) return;
    seen.add(event);
    const e = event as TouchEvent;
    if (e.touches.length > 1) {
      // Pinch or a second finger: end any single-finger gesture as cancelled.
      releaseAllTargets();
      for (const touch of Array.from(e.touches)) (handlers.cancel ?? handlers.up)?.(gesturePoint(e, touch, "pointercancel"));
      return;
    }
    if (e.target) {
      trackTarget(e.target);
      for (const touch of Array.from(e.changedTouches)) activeTouches.set(touch.identifier, e.target);
    }
    each(e, "pointerdown", handlers.down);
  };

  start.addEventListener("touchstart", onStart, opts);
  track.addEventListener("touchmove", onMove, opts);
  track.addEventListener("touchend", onEnd, opts);
  track.addEventListener("touchcancel", onCancel, opts);
  return () => {
    releaseAllTargets();
    start.removeEventListener("touchstart", onStart);
    track.removeEventListener("touchmove", onMove);
    track.removeEventListener("touchend", onEnd);
    track.removeEventListener("touchcancel", onCancel);
  };
}
