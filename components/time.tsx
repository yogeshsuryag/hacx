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
      {detail ? label : age(time, now)}
    </time>
  );
}
