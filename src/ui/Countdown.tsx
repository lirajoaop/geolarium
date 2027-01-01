"use client";

import { useEffect, useState } from "react";
import { msUntilNextDay } from "@/engine/daily";

function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

/** The time left until the next daily challenges. */
export function Countdown({ label }: { label: string }) {
  const [left, setLeft] = useState(() => msUntilNextDay(new Date()));
  useEffect(() => {
    const timer = setInterval(() => setLeft(msUntilNextDay(new Date())), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <p className="mt-3 text-[0.9375rem] text-muted">
      {label}{" "}
      <time suppressHydrationWarning className="font-bold text-ink tabular-nums">
        {formatCountdown(left)}
      </time>
    </p>
  );
}
