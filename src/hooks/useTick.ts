import { useCallback, useSyncExternalStore } from "react";

// Forces a re-render on a fixed interval so relative time labels ("2m ago") stay fresh. Backed by one
// shared interval per interval-length (module-level), so the many <Timestamp> instances across the app
// subscribe to a single timer instead of each spinning up its own setInterval.

interface Ticker {
  time: number;
  listeners: Set<() => void>;
  onVisibilityChange: () => void;
}

const tickers = new Map<number, Ticker>();

function getTicker(intervalMs: number): Ticker {
  const existing = tickers.get(intervalMs);
  if (existing) return existing;

  let id: ReturnType<typeof setInterval> | undefined;
  const tick = () => {
    ticker.time = Date.now();
    ticker.listeners.forEach((listener) => listener());
  };
  const ticker: Ticker = {
    time: Date.now(),
    listeners: new Set(),
    onVisibilityChange() {
      if (document.visibilityState === "hidden" || ticker.listeners.size === 0) {
        clearInterval(id);
        id = undefined;
      } else if (id === undefined) {
        id = setInterval(tick, intervalMs);
        tick();
      }
    },
  };
  tickers.set(intervalMs, ticker);
  return ticker;
}

function subscribe(intervalMs: number, listener: () => void): () => void {
  const t = getTicker(intervalMs);
  t.listeners.add(listener);
  if (t.listeners.size === 1) {
    document.addEventListener("visibilitychange", t.onVisibilityChange);
    t.onVisibilityChange();
  }
  return () => {
    t.listeners.delete(listener);
    if (t.listeners.size === 0) {
      document.removeEventListener("visibilitychange", t.onVisibilityChange);
      t.onVisibilityChange();
    }
  };
}

export function useTick(intervalMs = 10_000): number {
  const listen = useCallback((listener: () => void) => subscribe(intervalMs, listener), [intervalMs]);
  return useSyncExternalStore(
    listen,
    () => getTicker(intervalMs).time,
    () => 0,
  );
}
