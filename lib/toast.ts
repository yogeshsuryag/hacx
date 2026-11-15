export const TOAST_DURATION = 5000;

export function createToastTimer(onDismiss: () => void, duration = TOAST_DURATION) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let remaining = duration;
  let started = 0;
  let dismissed = false;
  return {
    start() {
      if (dismissed) return;
      started = Date.now();
      timer = setTimeout(() => { dismissed = true; onDismiss(); }, remaining);
    },
    pause() {
      if (!timer || dismissed) return;
      clearTimeout(timer);
      remaining = Math.max(0, remaining - (Date.now() - started));
      timer = undefined;
    },
    resume() { if (!timer && !dismissed) this.start(); },
    dispose() { clearTimeout(timer); timer = undefined; },
  };
}

export function runToastUndo(undo: () => void, dismiss: () => void) {
  undo();
  dismiss();
}
