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
type Flip = { clip: string; image: string };

// The final frame uses the image's NATURAL aspect, not the cover-cropped
// thumbnail box, so the full image is never letterboxed into a short frame.
function frameFor(naturalWidth: number, naturalHeight: number): Frame {
  const vw = window.innerWidth,
    vh = window.innerHeight,
    aspect =
      naturalWidth && naturalHeight ? naturalWidth / naturalHeight : 1.91;
  let width = vw > 600 ? Math.min(vw - 32, 1280) : vw;
  let height = width / aspect;
  if (height > vh - 120) {
    height = vh - 120;
    width = height * aspect;
  }
  return {
    left: (vw - width) / 2,
    top: (vh - height) / 2,
    width,
    height,
  };
}

// Maps the final frame onto a cover-cropped source rect using transform only.
// The clip is scaled non-uniformly (sx, sy); the inner img counter-scales by
// (s/sx, s/sy) with s = max(sx, sy) so the composite is a uniform scale and the
// thumbnail's cover crop is preserved instead of being stretched.
function flip(from: DOMRect, to: Frame): Flip {
  const sx = to.width ? from.width / to.width : 1,
    sy = to.height ? from.height / to.height : 1,
    dx = from.left + from.width / 2 - (to.left + to.width / 2),
    dy = from.top + from.height / 2 - (to.top + to.height / 2),
    s = Math.max(sx, sy) || 1;
  return {
    clip: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`,
    image: `scale(${s / sx}, ${s / sy})`,
  };
}

function reducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const FLIP = "transform 350ms cubic-bezier(.34, 1.3, .64, 1)";

export function ImageViewer({
  src,
  rect,
  getRect,
  href,
  naturalWidth,
  naturalHeight,
  onClose,
}: {
  src: string;
  rect: DOMRect;
  getRect: () => DOMRect | null;
  href: string;
  naturalWidth: number;
  naturalHeight: number;
  onClose: () => void;
}) {
  const clipRef = useRef<HTMLDivElement>(null),
    imageRef = useRef<HTMLImageElement>(null),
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
      image = imageRef.current,
      backdrop = backdropRef.current;
    if (!clip || !image || !backdrop) {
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
    const to = flip(source, frame);
    clip.classList.remove("is-open");
    clip.classList.add("is-animating");
    image.classList.add("is-animating");
    clip.style.transition = FLIP;
    clip.style.transform = to.clip;
    image.style.transition = FLIP;
    image.style.transform = to.image;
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
      image = imageRef.current,
      backdrop = backdropRef.current;
    if (!clip || !image || !backdrop) return;
    const frame = frameFor(naturalWidth, naturalHeight);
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
    const from = flip(rect, frame);
    clip.style.transition = "none";
    clip.style.transform = from.clip;
    image.style.transition = "none";
    image.style.transform = from.image;
    clip.classList.add("is-animating");
    image.classList.add("is-animating");
    backdrop.style.transition = "none";
    backdrop.style.opacity = "0";
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        clip.style.transition = FLIP;
        clip.style.transform = "translate3d(0, 0, 0) scale(1)";
        image.style.transition = FLIP;
        image.style.transform = "scale(1, 1)";
        backdrop.style.transition = "opacity 250ms linear";
        backdrop.style.opacity = "1";
      });
    });
    const end = (event: TransitionEvent) => {
      if (event.propertyName !== "transform") return;
      clip.removeEventListener("transitionend", end);
      clip.classList.remove("is-animating");
      image.classList.remove("is-animating");
      clip.classList.add("is-open");
      clip.style.transition = "";
      clip.style.transform = "";
      image.style.transition = "";
      image.style.transform = "";
    };
    clip.addEventListener("transitionend", end);
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      clip.removeEventListener("transitionend", end);
    };
  }, [rect, naturalWidth, naturalHeight]);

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
          <img ref={imageRef} src={src} alt="" draggable={false} />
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
