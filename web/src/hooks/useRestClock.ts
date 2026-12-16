import { useEffect, useState } from "react";

export function useRestClock(key: string) {
  const [now, setNow] = useState(Date.now);
  const [deadline, setDeadline] = useState(() => Number(sessionStorage.getItem(key)) || 0);
  const [paused, setPaused] = useState(0);
  const remaining = paused || Math.max(0, Math.ceil((deadline - now) / 1000));
  const expired = deadline <= now;
  useEffect(() => {
    if (!deadline) return;
    if (expired) {
      sessionStorage.removeItem(key);
      return;
    }
    sessionStorage.setItem(key, String(deadline));
    const tick = () => setNow(Date.now());
    const id = window.setInterval(tick, 500);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [deadline, key, expired]);
  function start(seconds: number | null) {
    const current = Date.now();
    setNow(current);
    setPaused(0);
    setDeadline(seconds && seconds > 0 ? current + seconds * 1000 : 0);
    if (!seconds || seconds <= 0) sessionStorage.removeItem(key);
  }
  function toggle() {
    if (paused) start(paused);
    else {
      setPaused(remaining);
      setDeadline(0);
      sessionStorage.removeItem(key);
    }
  }
  function adjust(seconds: number) {
    if (paused) setPaused(Math.max(0, paused + seconds));
    else start(remaining + seconds);
  }
  return { remaining, start, paused: Boolean(paused), toggle, adjust };
}
