"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Preferences } from "@/lib/client";
import {
  disableDevicePush,
  enableDevicePush,
  inspectDevicePush,
  notificationPermission,
  supportsDevicePush,
  type PushSnapshot,
} from "@/lib/push-client";
import { useApp } from "@/components/app-context";
import { Toggle } from "@/components/common";

type Feedback = {
  owner: string | null;
  message: string;
  retry?: boolean;
};

function unsupportedMessage() {
  if (typeof navigator !== "undefined") {
    const ios =
      /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const standalone =
      (typeof window !== "undefined" &&
        window.matchMedia?.("(display-mode: standalone)").matches) ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (ios && !standalone)
      return "On iPhone or iPad, choose Share → Add to Home Screen, then reopen hacx.";
  }
  return "Push notifications aren’t supported in this browser. Try an up-to-date browser or install hacx.";
}

function errorText(error: unknown, fallback: string) {
  return error instanceof Error && error.message.trim()
    ? error.message.trim()
    : fallback;
}

export function DeviceAlerts({
  update,
  active = true,
}: {
  update: (p: Partial<Preferences>) => void;
  active?: boolean;
}) {
  const { user, prefs, login, notice } = useApp();
  const owner = user?.id ?? null;
  const ownerRef = useRef(owner);
  ownerRef.current = owner;
  const activeRef = useRef(active);
  activeRef.current = active;

  const [device, setDevice] = useState<{
    owner: string;
    snapshot: PushSnapshot;
  } | null>(null);
  const [readingOwner, setReadingOwner] = useState<string | null>(null);
  const [readError, setReadError] = useState<Feedback | null>(null);
  const [actionError, setActionError] = useState<Feedback | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingPush, setPendingPush] = useState<{
    owner: string;
    previous: boolean;
  } | null>(null);
  const busyRef = useRef(false);
  const pendingKind = useRef<"push" | "foreground" | null>(null);
  const readId = useRef(0);
  const actionId = useRef(0);
  const lastOwner = useRef<string | null | undefined>(undefined);
  const retryButton = useRef<HTMLButtonElement>(null);
  const retryFocus = useRef<HTMLElement | null>(null);
  const [, setPermissionRevision] = useState(0);

  const readSettings = useCallback(
    async (targetOwner: string, clearRetryable = false) => {
      if (!activeRef.current || ownerRef.current !== targetOwner) return;
      const requestId = ++readId.current;
      setReadingOwner(targetOwner);
      try {
        const snapshot = await inspectDevicePush(targetOwner);
        if (
          ownerRef.current !== targetOwner ||
          readId.current !== requestId
        )
          return;
        setDevice({ owner: targetOwner, snapshot });
        setReadError(null);
        if (clearRetryable) {
          setActionError((current) =>
            current?.owner === targetOwner && current.retry ? null : current,
          );
        }
      } catch (error) {
        if (
          ownerRef.current === targetOwner &&
          readId.current === requestId
        ) {
          setReadError({
            owner: targetOwner,
            message: errorText(error, "Couldn’t read notification settings. Reconnect and try again."),
            retry: true,
          });
        }
      } finally {
        if (
          ownerRef.current === targetOwner &&
          readId.current === requestId
        )
          setReadingOwner(null);
      }
    },
    [],
  );

  useEffect(() => {
    readId.current++;
    if (lastOwner.current !== owner) {
      lastOwner.current = owner;
      actionId.current++;
      busyRef.current = false;
      pendingKind.current = null;
      setBusy(false);
      setPendingPush(null);
      setReadingOwner(null);
      setDevice(null);
      setReadError(null);
      setActionError(null);
    }
    if (owner && active) void readSettings(owner);
    return () => {
      readId.current++;
      retryFocus.current = null;
    };
  }, [owner, active, readSettings]);

  useEffect(() => {
    const cancelForeground = (event: Event) => {
      if ((event as CustomEvent<{ foregroundOff?: boolean }>).detail?.foregroundOff && pendingKind.current === "foreground") {
        actionId.current++;
        pendingKind.current = null;
        busyRef.current = false;
        setBusy(false);
      }
    };
    window.addEventListener("hacx-push-change", cancelForeground);
    return () => {
      actionId.current++;
      window.removeEventListener("hacx-push-change", cancelForeground);
    };
  }, []);

  useLayoutEffect(() => {
    const section = retryFocus.current;
    if (!section || readingOwner === owner || readError || actionError) return;
    retryFocus.current = null;
    if (section.getClientRects().length && document.activeElement === document.body) {
      const target = section.querySelector<HTMLButtonElement>('[aria-label="Push notifications"]:not(:disabled)') ||
        section.querySelector<HTMLButtonElement>('[aria-label="Reply alerts while hacx is open"]:not(:disabled)');
      target?.focus({ preventScroll: true });
    }
  }, [device, readingOwner, owner, readError, actionError]);

  useEffect(() => {
    if (!active) return;
    const refresh = () => {
      setPermissionRevision((revision) => revision + 1);
      const currentOwner = ownerRef.current;
      if (currentOwner) void readSettings(currentOwner);
    };
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("hacx-push-change", refresh);
    navigator.serviceWorker?.addEventListener("controllerchange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("hacx-push-change", refresh);
      navigator.serviceWorker?.removeEventListener("controllerchange", refresh);
    };
  }, [active, readSettings]);

  function beginAction(kind: "push" | "foreground") {
    if (busyRef.current) return null;
    busyRef.current = true;
    pendingKind.current = kind;
    const id = ++actionId.current;
    setBusy(true);
    return id;
  }

  function isCurrentAction(targetOwner: string, id: number) {
    return ownerRef.current === targetOwner && actionId.current === id;
  }

  function finishAction(targetOwner: string, id: number) {
    if (!isCurrentAction(targetOwner, id)) return;
    busyRef.current = false;
    pendingKind.current = null;
    setBusy(false);
  }

  function setActionFeedback(
    targetOwner: string,
    message: string,
    retry = false,
  ) {
    setActionError({ owner: targetOwner, message, retry });
  }

  function retrySettings() {
    if (document.activeElement === retryButton.current)
      retryFocus.current = retryButton.current?.closest<HTMLElement>(".settings-section") || null;
    setPermissionRevision((revision) => revision + 1);
    if (owner) void readSettings(owner, true);
  }

  function changePush(enabled: boolean) {
    if (busyRef.current) return;
    if (!owner) {
      login();
      return;
    }
    setActionError(null);

    if (!enabled) {
      const id = beginAction("push");
      if (id === null) return;
      setPendingPush({ owner, previous: true });
      void (async () => {
        try {
          await disableDevicePush(owner);
          if (!isCurrentAction(owner, id)) return;
          setDevice(current => current?.owner === owner
            ? { ...current, snapshot: { ...current.snapshot, enabled: false } } : current);
          setDevice((current) =>
            current?.owner === owner
              ? {
                  ...current,
                  snapshot: { ...current.snapshot, enabled: false },
                }
              : current,
          );
          update({ notifications: false });
          setActionError(null);
          notice("Push notifications disabled");
        } catch (error) {
          if (isCurrentAction(owner, id))
            setActionFeedback(
              owner,
              errorText(error, "Couldn’t turn off push notifications."),
              true,
            );
        } finally {
          if (isCurrentAction(owner, id)) setPendingPush(null);
          finishAction(owner, id);
          void readSettings(owner);
        }
      })();
      return;
    }

    const snapshot = device?.owner === owner ? device.snapshot : null;
    if (readError?.owner === owner || readingOwner === owner) {
      setActionFeedback(owner, "Verify reply alert settings before enabling push notifications.", true);
      void readSettings(owner);
      return;
    }
    if (!snapshot?.configured) {
      setActionFeedback(
        owner,
        "Push notifications aren’t available right now.",
        true,
      );
      void readSettings(owner);
      return;
    }
    const permission = notificationPermission();
    if (permission === "unsupported") {
      setActionFeedback(owner, unsupportedMessage());
      void readSettings(owner);
      return;
    }
    if (permission === "denied") {
      setActionFeedback(
        owner,
        "Notifications are blocked. Allow them in your browser’s site settings, then try again.",
      );
      void readSettings(owner);
      return;
    }
    if (!snapshot.supported || !supportsDevicePush()) {
      setActionFeedback(owner, unsupportedMessage());
      void readSettings(owner);
      return;
    }

    const id = beginAction("push");
    if (id === null) return;
    setPendingPush({ owner, previous: false });
    let permissionPromise: Promise<NotificationPermission>;
    try {
      permissionPromise =
        permission === "default"
          ? Notification.requestPermission()
          : Promise.resolve(permission);
    } catch (error) {
      setActionFeedback(
        owner,
        errorText(
          error,
          "Couldn’t request notification permission. Check your browser settings.",
        ),
        true,
      );
      if (isCurrentAction(owner, id)) setPendingPush(null);
      finishAction(owner, id);
      void readSettings(owner);
      return;
    }

    void (async () => {
      try {
        await enableDevicePush(owner, permissionPromise, snapshot.localRevision);
        if (!isCurrentAction(owner, id)) return;
        setDevice(current => current?.owner === owner
          ? { ...current, snapshot: { ...current.snapshot, enabled: true, permission: notificationPermission() } } : current);
        setDevice((current) =>
          current?.owner === owner
            ? {
                ...current,
                snapshot: { ...current.snapshot, enabled: true },
              }
            : current,
        );
        update({ notifications: false });
        setActionError(null);
        notice("Push notifications enabled");
      } catch (error) {
        if (isCurrentAction(owner, id)) {
          const message =
            notificationPermission() === "denied"
              ? "Notifications are blocked. Allow them in your browser’s site settings, then try again."
              : errorText(error, "Couldn’t enable push notifications.");
          setActionFeedback(owner, message, true);
        }
      } finally {
        if (isCurrentAction(owner, id)) setPendingPush(null);
        finishAction(owner, id);
        void readSettings(owner);
      }
    })();
  }

  function changeForeground(enabled: boolean) {
    if (busyRef.current) return;
    setActionError(null);
    if (!enabled) {
      update({ notifications: false });
      return;
    }
    if (!owner) {
      login();
      return;
    }

    const permission = notificationPermission();
    if (permission === "unsupported") {
      setActionFeedback(
        owner,
        "Notifications aren’t supported in this browser. Try an up-to-date browser.",
      );
      return;
    }
    if (permission === "denied") {
      setActionFeedback(
        owner,
        "Notifications are blocked. Allow them in your browser’s site settings, then try again.",
      );
      return;
    }

    const id = beginAction("foreground");
    if (id === null) return;
    let permissionPromise: Promise<NotificationPermission>;
    try {
      permissionPromise =
        permission === "default"
          ? Notification.requestPermission()
          : Promise.resolve(permission);
    } catch (error) {
      setActionFeedback(
        owner,
        errorText(
          error,
          "Couldn’t request notification permission. Check your browser settings.",
        ),
      );
      finishAction(owner, id);
      return;
    }

    void permissionPromise
      .then((result) => {
        if (!isCurrentAction(owner, id)) return;
        setPermissionRevision((revision) => revision + 1);
        if (result !== "granted") {
          setActionFeedback(
            owner,
            result === "denied"
              ? "Notifications are blocked. Allow them in your browser’s site settings, then try again."
              : "Notifications weren’t allowed. Allow them in browser settings or try again.",
          );
          return;
        }
        update({ notifications: true });
      })
      .catch((error: unknown) => {
        if (isCurrentAction(owner, id))
          setActionFeedback(
            owner,
            errorText(
              error,
              "Couldn’t request notification permission. Check your browser settings.",
            ),
          );
      })
      .finally(() => finishAction(owner, id));
  }

  const snapshot = device?.owner === owner ? device.snapshot : null;
  const currentPendingPush = pendingPush?.owner === owner ? pendingPush : null;
  const pushOn = currentPendingPush
    ? currentPendingPush.previous
    : snapshot?.enabled === true;
  const foregroundPermission = notificationPermission();
  const foregroundOn =
    prefs.notifications && foregroundPermission === "granted";
  const feedback: Feedback | null =
    (actionError?.owner === owner ? actionError : null) ??
    (readError?.owner === owner ? readError : null) ??
    (pushOn && foregroundPermission !== "granted"
      ? { owner, message: "Notifications are blocked. Allow hacx notifications in your browser’s site settings." }
      : null) ??
    (snapshot?.issue === "delivery_rejected"
      ? {
          owner,
          message:
            "Push delivery failed. Turn off, then re-enable Push notifications.",
        }
      : null);
  const reading = readingOwner === owner;
  const showForeground = !pushOn;
  const inspecting = Boolean(owner && !snapshot && readError?.owner !== owner);

  return (
    <>
      {inspecting && <Toggle checked={false} onChange={() => {}} title="Reply alerts" busy />}
      {!inspecting && snapshot && (snapshot.configured || snapshot.enabled) && (
        <Toggle
          checked={currentPendingPush ? currentPendingPush.previous : snapshot.enabled}
          onChange={changePush}
          title="Push notifications"
          busy={busy}
          disabled={!pushOn && (reading || readError?.owner === owner)}
        />
      )}
      {!inspecting && showForeground && (
        <Toggle
          checked={foregroundOn}
          onChange={changeForeground}
          title="Reply alerts while hacx is open"
          busy={busy}
        />
      )}
      {feedback && (
        <div className="settings-inline-error" role="alert">
          <p className="inline-error">{feedback.message}</p>
          {feedback.retry && (
            <button
              ref={retryButton}
              type="button"
              className="text-link"
              aria-label="Retry notification settings"
              disabled={reading}
              onClick={retrySettings}
            >
              Retry settings
            </button>
          )}
        </div>
      )}
    </>
  );
}
