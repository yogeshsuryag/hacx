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
  const each = (event: TouchEvent, type: string, fn?: (point: GesturePoint) => void) => {
    if (!fn) return;
    for (const touch of Array.from(event.changedTouches)) fn(gesturePoint(event, touch, type));
  };
  const onStart = (event: Event) => {
    const e = event as TouchEvent;
    if (e.touches.length > 1) {
      // Pinch or a second finger: end any single-finger gesture as cancelled.
      for (const touch of Array.from(e.touches)) (handlers.cancel ?? handlers.up)?.(gesturePoint(e, touch, "pointercancel"));
      return;
    }
    each(e, "pointerdown", handlers.down);
  };
  const onMove = (event: Event) => each(event as TouchEvent, "pointermove", handlers.move);
  const onEnd = (event: Event) => each(event as TouchEvent, "pointerup", handlers.up);
  const onCancel = (event: Event) => each(event as TouchEvent, "pointercancel", handlers.cancel ?? handlers.up);
  const opts: AddEventListenerOptions = { passive: true };
  start.addEventListener("touchstart", onStart, opts);
  track.addEventListener("touchmove", onMove, opts);
  track.addEventListener("touchend", onEnd, opts);
  track.addEventListener("touchcancel", onCancel, opts);
  return () => {
    start.removeEventListener("touchstart", onStart);
    track.removeEventListener("touchmove", onMove);
    track.removeEventListener("touchend", onEnd);
    track.removeEventListener("touchcancel", onCancel);
  };
}
