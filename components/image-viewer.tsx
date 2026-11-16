"use client";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

type Frame = { left: number; top: number; width: number; height: number };

function frameFor(rect: DOMRect): Frame {
  const vw = window.innerWidth,
    vh = window.innerHeight,
    gutter = Math.min(16, vw * 0.04),
    width = Math.min(vw - gutter * 2, 1280),
    aspect = rect.height ? rect.width / rect.height : 1.91,
    height = Math.max(120, Math.min(width / aspect, vh - gutter * 2 - 96));
  return {
    left: (vw - width) / 2,
    top: (vh - height) / 2,
    width,
    height,
  };
}

// Maps the final, full-width frame onto a source rectangle using transform
// only (the frame uses the default center transform origin).
function onto(from: DOMRect, to: Frame) {
  const sx = from.width / to.width,
    sy = from.height / to.height,
    dx = from.left + from.width / 2 - (to.left + to.width / 2),
    dy = from.top + from.height / 2 - (to.top + to.height / 2);
  return `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`;
}

function reducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function ImageViewer({
  src,
  rect,
  getRect,
  href,
  onClose,
}: {
  src: string;
  rect: DOMRect;
  getRect: () => DOMRect | null;
  href: string;
  onClose: () => void;
}) {
  const clipRef = useRef<HTMLDivElement>(null),
    backdropRef = useRef<HTMLDivElement>(null),
    closeRef = useRef<HTMLButtonElement>(null),
    frameRef = useRef<Frame>({ left: 0, top: 0, width: 0, height: 0 }),
    closingRef = useRef(false),
    dragRef = useRef<{ id: number; y0: number; dy: number } | null>(null),
    onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const close = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    const clip = clipRef.current,
      backdrop = backdropRef.current;
    if (!clip || !backdrop) {
      onCloseRef.current();
      return;
    }
    const finish = () => onCloseRef.current();
    if (reducedMotion()) {
      finish();
      return;
    }
    const source = getRect(),
      frame = frameRef.current,
      offscreen =
        !source ||
        source.bottom < 0 ||
        source.top > window.innerHeight ||
        source.right < 0 ||
        source.left > window.innerWidth;
    if (offscreen) {
      clip.style.transition = "opacity 180ms linear";
      backdrop.style.transition = "opacity 180ms linear";
      clip.style.opacity = "0";
      backdrop.style.opacity = "0";
      window.setTimeout(finish, 190);
      return;
    }
    clip.classList.remove("is-open");
    clip.classList.add("is-animating");
    clip.style.transition = "transform 350ms cubic-bezier(.34, 0, .2, 1)";
    clip.style.transform = onto(source, frame);
    backdrop.style.transition = "opacity 300ms linear";
    backdrop.style.opacity = "0";
    let done = false;
    const end = (event: TransitionEvent) => {
      if (done || event.propertyName !== "transform") return;
      done = true;
      clip.removeEventListener("transitionend", end);
      finish();
    };
    clip.addEventListener("transitionend", end);
    // A missed transitionend must never leave the dialog stuck open.
    window.setTimeout(() => {
      if (!done) {
        done = true;
        clip.removeEventListener("transitionend", end);
        finish();
      }
    }, 500);
  }, [getRect]);

  useLayoutEffect(() => {
    const clip = clipRef.current,
      backdrop = backdropRef.current;
    if (!clip || !backdrop) return;
    const frame = frameFor(rect);
    frameRef.current = frame;
    Object.assign(clip.style, {
      left: `${frame.left}px`,
      top: `${frame.top}px`,
      width: `${frame.width}px`,
      height: `${frame.height}px`,
    });
    if (reducedMotion()) {
      backdrop.style.opacity = "1";
      clip.classList.add("is-open");
      closeRef.current?.focus({ preventScroll: true });
      return;
    }
    clip.style.transition = "none";
    clip.style.transform = onto(rect, frame);
    clip.classList.add("is-animating");
    backdrop.style.transition = "none";
    backdrop.style.opacity = "0";
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        clip.style.transition = "transform 350ms cubic-bezier(.34, 1.3, .64, 1)";
        clip.style.transform = "translate3d(0, 0, 0) scale(1)";
        backdrop.style.transition = "opacity 250ms linear";
        backdrop.style.opacity = "1";
      });
    });
    const end = (event: TransitionEvent) => {
      if (event.propertyName !== "transform") return;
      clip.removeEventListener("transitionend", end);
      clip.classList.remove("is-animating");
      clip.classList.add("is-open");
      clip.style.transition = "";
      clip.style.transform = "";
    };
    clip.addEventListener("transitionend", end);
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      clip.removeEventListener("transitionend", end);
    };
  }, [rect]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow,
      previousPadding = document.body.style.paddingRight,
      gutter = Math.max(
        0,
        window.innerWidth - document.documentElement.clientWidth,
      );
    document.body.style.overflow = "hidden";
    if (gutter > 0) document.body.style.paddingRight = `${gutter}px`;
    return () => {
      document.body.style.overflow = previousOverflow;
      document.body.style.paddingRight = previousPadding;
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [close]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (closingRef.current || reducedMotion()) return;
    if ((event.target as HTMLElement).closest("button, a")) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    dragRef.current = { id: event.pointerId, y0: event.clientY, dy: 0 };
    // Touch needs capture to keep tracking outside the stage; for a mouse
    // click, capture would retarget the subsequent click to the stage and
    // make an ordinary press on the image look like a backdrop tap.
    if (event.pointerType !== "mouse")
      event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    const dy = Math.max(0, event.clientY - drag.y0);
    drag.dy = dy;
    const clip = clipRef.current;
    if (!clip) return;
    const scale = Math.max(0.75, 1 - dy / 1600);
    clip.style.transition = "none";
    clip.style.transform = `translate3d(0, ${dy}px, 0) scale(${scale})`;
    if (backdropRef.current)
      backdropRef.current.style.opacity = String(Math.max(0, 1 - dy / 400));
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    dragRef.current = null;
    if (drag.dy > 80) {
      close();
      return;
    }
    const clip = clipRef.current;
    if (clip) {
      clip.style.transition =
        "transform 250ms cubic-bezier(.34, 1.56, .64, 1)";
      clip.style.transform = "translate3d(0, 0, 0) scale(1)";
    }
    if (backdropRef.current) {
      backdropRef.current.style.transition = "opacity 200ms linear";
      backdropRef.current.style.opacity = "1";
    }
  };

  return createPortal(
    <div className="x-viewer" role="dialog" aria-modal="true" aria-label="Image">
      <div
        className="x-viewer-backdrop"
        ref={backdropRef}
        onClick={close}
        aria-hidden="true"
      />
      <div
        className="x-viewer-stage"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClick={(event) => {
          if (event.target === event.currentTarget) close();
        }}
      >
        <div className="x-viewer-clip" ref={clipRef}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt="" draggable={false} />
        </div>
      </div>
      <button
        type="button"
        className="x-viewer-close"
        aria-label="Close"
        ref={closeRef}
        onClick={close}
      >
        <X size={22} />
      </button>
      <button
        type="button"
        className="x-viewer-open-link"
        onClick={() => {
          window.open(href, "_blank", "noopener,noreferrer");
        }}
      >
        Open link
      </button>
    </div>,
    document.body,
  );
}
