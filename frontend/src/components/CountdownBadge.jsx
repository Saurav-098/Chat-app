import React, { useEffect, useRef, useState } from "react";

function CountdownBadge({ expiresAt, remainingMs, onExpired, light = false }) {
  const deadlineRef = useRef(null);
  const expiredCalledRef = useRef(false);

  const computeInitialSeconds = () => {
    if (typeof remainingMs === "number") {
      return Math.max(0, Math.ceil(remainingMs / 1000));
    }
    if (expiresAt) {
      return Math.max(
        0,
        Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 1000)
      );
    }
    return null;
  };

  const [secondsLeft, setSecondsLeft] = useState(computeInitialSeconds);

  useEffect(() => {
    expiredCalledRef.current = false;

    if (typeof remainingMs === "number") {
      deadlineRef.current = Date.now() + Math.max(0, remainingMs);
    } else if (expiresAt) {
      deadlineRef.current = new Date(expiresAt).getTime();
    } else {
      deadlineRef.current = null;
      setSecondsLeft(null);
      return;
    }

    const tick = () => {
      if (!deadlineRef.current) return;
      const ms = deadlineRef.current - Date.now();
      const secs = Math.max(0, Math.ceil(ms / 1000));
      setSecondsLeft(secs);
      if (ms <= 0 && !expiredCalledRef.current) {
        expiredCalledRef.current = true;
        onExpired?.();
      }
    };

    tick();
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [expiresAt, remainingMs, onExpired]);

  if (secondsLeft === null) return null;

  const urgent = secondsLeft <= 10;

  return (
    <span
      title="Message will auto-delete when timer hits 0"
      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold font-mono ${
        light
          ? urgent
            ? "bg-white text-rose-600 animate-pulse"
            : "bg-white/20 text-white"
          : urgent
          ? "bg-rose-100 text-rose-600 animate-pulse"
          : "bg-rose-50 text-rose-500 border border-rose-200"
      }`}
    >
      ⏱ {secondsLeft}s
    </span>
  );
}

export default CountdownBadge;
