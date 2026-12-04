// M20 20.2a: "Show performance numbers" (Settings → General), saved on this computer like the theme,
// and the request to run the performance check. Tiny external store, read with useSyncExternalStore.
import { useSyncExternalStore } from "react";

export const PERF_KEY = "breadpilot.perfOverlay";
const CHANGED = "breadpilot-perf";

let checkRequests = 0;

export function showPerf(): boolean {
  try {
    return localStorage.getItem(PERF_KEY) === "1";
  } catch {
    return false;
  }
}

export function setShowPerf(on: boolean): void {
  try {
    if (on) localStorage.setItem(PERF_KEY, "1");
    else localStorage.removeItem(PERF_KEY);
  } catch {
    /* storage blocked: lasts until reload */
  }
  window.dispatchEvent(new Event(CHANGED));
}

/** Asks the overlay to run the performance check (it turns the overlay on first). */
export function requestPerfCheck(): void {
  checkRequests += 1;
  setShowPerf(true);
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGED, onChange);
  return () => window.removeEventListener(CHANGED, onChange);
}

export const useShowPerf = () => useSyncExternalStore(subscribe, showPerf, () => false);
export const usePerfCheckRequests = () => useSyncExternalStore(subscribe, () => checkRequests, () => 0);
