"use client";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { age } from "@/lib/hn";

const Clock = createContext({ now: 0, local: false });

export function ClockProvider({
  initialNow,
  children,
}: {
  initialNow: number;
  children: ReactNode;
}) {
  // The serialized clock keeps the first browser render identical to SSR,
  // including when hydration crosses a minute or a timezone boundary.
  const [clock, setClock] = useState({ now: initialNow, local: false });
  useEffect(() => {
    const tick = () => setClock({ now: Date.now(), local: true });
    tick();
    const timer = setInterval(tick, 60_000);
    return () => clearInterval(timer);
  }, []);
  return <Clock.Provider value={clock}>{children}</Clock.Provider>;
}

// Pure formatters so SSR and the first client render can agree on a stable
// string. Both keep the existing visible format; only the zone differs until
// the Clock reports that the browser has mounted in its local timezone.
export function formatDetailTime(time: number, local: boolean): string {
  const date = new Date(time * 1000);
  const zone = local ? {} : { timeZone: "UTC" as const };
  const clock = date.toLocaleTimeString("en", {
    hour: "numeric",
    minute: "2-digit",
    ...zone,
  });
  const day = date.toLocaleDateString("en", {
    month: "short",
    day: "numeric",
    year: "numeric",
    ...zone,
  });
  return `${clock} · ${day}`;
}

export function formatJoined(time: number, local: boolean): string {
  return new Date(time * 1000).toLocaleDateString("en", {
    month: "long",
    year: "numeric",
    ...(local ? {} : { timeZone: "UTC" as const }),
  });
}

export function DetailTime({ time }: { time: number }) {
  const { local } = useContext(Clock);
  const date = new Date(time * 1000);
  return <time dateTime={date.toISOString()}>{formatDetailTime(time, local)}</time>;
}

export function JoinedDate({ time }: { time: number }) {
  const { local } = useContext(Clock);
  return <>{formatJoined(time, local)}</>;
}

export function Timestamp({
  time,
  detail = false,
}: {
  time: number;
  detail?: boolean;
}) {
  const { now, local } = useContext(Clock);
  const date = new Date(time * 1000);
  const label = date.toLocaleString("en", {
    hour: "numeric",
    minute: "2-digit",
    month: "short",
    day: "numeric",
    year: "numeric",
    ...(local ? {} : { timeZone: "UTC", timeZoneName: "short" as const }),
  });
  return (
    <time dateTime={date.toISOString()} title={label}>
      {detail ? label : age(time, now, local)}
    </time>
  );
}
