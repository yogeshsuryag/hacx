/**
 * r21 (t151u): exit motion for UI that React unmounts outright. When a popover
 * or dialog is removed, a static, inert clone is put back where it was for one
 * short exit animation (app/r21-motion.css `.is-exiting`), then removed. The
 * live tree is untouched, so state and focus behave exactly as before.
 */
export const EXIT_SELECTOR = ".popover:not(.menu-sheet), dialog.dialog:not(.composer-dialog), .home-new-posts";
const EXIT_CAP_MS = 400;

export function exitGhost(node: Element, parent: Node, before: Node | null) {
  const ghost = node.cloneNode(true) as HTMLElement;
  ghost.classList.add("is-exiting");
  ghost.setAttribute("aria-hidden", "true");
  ghost.inert = true;
  ghost.removeAttribute("id");
  ghost.dataset.ghost = "1";
  parent.insertBefore(ghost, before && before.parentNode === parent ? before : null);
  // A ghost dialog is never a live dialog (no `open`, no top layer): CSS shows
  // it, so nothing that looks for an open dialog ever finds it.
  ghost.removeAttribute("open");
  let done = false;
  const remove = () => { if (!done) { done = true; ghost.remove(); } };
  ghost.addEventListener("animationend", remove, { once: true });
  window.setTimeout(remove, EXIT_CAP_MS);
  return ghost;
}

export function installExitGhosts(root: Node = document.body) {
  // Keyboard-driven closes (Escape, shortcuts) stay instant, as on X.
  let lastKey = -Infinity;
  const key = (event: KeyboardEvent) => { lastKey = event.timeStamp; };
  addEventListener("keydown", key, true);
  const observer = new MutationObserver(records => {
    if (performance.now() - lastKey < 250) return;
    for (const record of records) {
      if (!record.target.isConnected) continue;
      for (const node of record.removedNodes) {
        if (!(node instanceof Element) || (node as HTMLElement).dataset?.ghost || !node.matches(EXIT_SELECTOR)) continue;
        exitGhost(node, record.target, record.nextSibling);
      }
    }
  });
  observer.observe(root, { childList: true, subtree: true });
  return () => { observer.disconnect(); removeEventListener("keydown", key, true); };
}
