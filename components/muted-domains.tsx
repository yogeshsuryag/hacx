"use client";

import { useContext, useId, useRef, useState } from "react";
import { VolumeX, X } from "lucide-react";
import { Context } from "@/components/app-context";
import { useMutedDomains } from "@/lib/muted-domains";
import "./muted-domains.css";

export type MutedDomainsProps = {
  owner?: string;
};

export function MutedDomains({ owner }: MutedDomainsProps) {
  const headingId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const undoRef = useRef<HTMLButtonElement>(null);
  const app = useContext(Context);
  const { domains, mute, unmute } = useMutedDomains(owner);
  const scope = owner?.trim().toLowerCase() ?? "";
  const [undone, setUndone] = useState<{ scope: string; domain: string } | null>(null);
  const activeUndo = undone && undone.scope === scope ? undone.domain : null;

  if (domains.length === 0 && !activeUndo) return null;

  function handleUnmute(domain: string, index: number) {
    unmute(domain);
    if (app?.notice) {
      app.notice(`Unmuted ${domain}`, {
        label: "Undo",
        undo: () => {
          mute(`https://${domain}/`);
        },
      });
    } else {
      setUndone({ scope, domain });
    }
    requestAnimationFrame(() => {
      const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>(".muted-domains-btn");
      if (buttons && buttons.length > 0) {
        buttons[Math.min(index, buttons.length - 1)].focus();
      } else {
        undoRef.current?.focus();
      }
    });
  }

  function handleUndo() {
    if (!activeUndo) return;
    const domain = activeUndo;
    mute(`https://${domain}/`);
    setUndone(null);
    requestAnimationFrame(() => {
      listRef.current?.querySelector<HTMLButtonElement>(".muted-domains-btn")?.focus();
    });
  }

  return (
    <section className="settings-section muted-domains" aria-labelledby={headingId}>
      <div className="setting-title">
        <VolumeX size={20} aria-hidden />
        <h2 id={headingId}>Muted sites</h2>
      </div>
      {domains.length > 0 && (
        <ul ref={listRef} className="muted-domains-list">
          {domains.map((domain, index) => (
            <li key={domain} className="muted-domains-row">
              <span className="muted-domains-host">{domain}</span>
              <button
                type="button"
                className="muted-domains-btn"
                aria-label={`Unmute ${domain}`}
                onClick={() => handleUnmute(domain, index)}
              >
                Unmute
              </button>
            </li>
          ))}
        </ul>
      )}
      {activeUndo && (
        <div className="muted-domains-undo" role="status" aria-live="polite">
          <span className="muted-domains-undo-text">Unmuted {activeUndo}</span>
          <button
            ref={undoRef}
            type="button"
            className="muted-domains-undo-btn"
            aria-label={`Undo unmuting ${activeUndo}`}
            onClick={handleUndo}
          >
            Undo
          </button>
          <button
            type="button"
            className="muted-domains-dismiss"
            aria-label="Dismiss"
            onClick={() => setUndone(null)}
          >
            <X size={18} aria-hidden />
          </button>
        </div>
      )}
    </section>
  );
}
