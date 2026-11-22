/*
 * Boot progress: which stage of start-up the page is in, from real events
 * only. No timers, no percentages.
 *
 *   download  until the browser has finished fetching PGlite's wasm and data
 *             files (Resource Timing entries for those two URLs);
 *   postgres  until PGlite reports ready (`waitReady`);
 *   migrate   while Core's embedded migrations and the App's tables run;
 *   seed      while the demo jar's tips are sent through the rail (first visit only).
 *
 * Each stage is also recorded as `performance.mark('boot:<stage>')`, plus
 * `boot:ready` at the end, so load time can be measured by stage.
 */

export type BootStage = 'download' | 'postgres' | 'migrate' | 'seed';
export const BOOT_STAGES: readonly BootStage[] = ['download', 'postgres', 'migrate', 'seed'];
export type StageListener = (stage: BootStage) => void;

/** PGlite's two big files, hashed in a build (`pglite-<hash>.wasm`) or not in dev. */
const DATABASE_FILE = /\/pglite(?:-[\w-]+)?\.(wasm|data)(?:[?#]|$)/;

export function mark(name: string): void {
  globalThis.performance?.mark?.(`boot:${name}`);
}

/**
 * Calls `onDone` once both PGlite files have been fetched (including from a
 * `<link rel="preload">` or the HTTP cache). Returns a function that stops
 * watching. Without PerformanceObserver it never calls `onDone`; the next
 * stage still arrives from PGlite itself.
 */
export function whenDatabaseDownloaded(onDone: () => void): () => void {
  if (typeof PerformanceObserver === 'undefined') return () => undefined;
  const seen = new Set<string>();
  let done = false;
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      const m = DATABASE_FILE.exec(entry.name);
      if (m) seen.add(m[1]!);
    }
    if (!done && seen.size === 2) {
      done = true;
      observer.disconnect();
      onDone();
    }
  });
  try {
    observer.observe({ type: 'resource', buffered: true });
  } catch {
    return () => undefined;
  }
  return () => observer.disconnect();
}

/**
 * Wraps a listener so stages only move forward (a late download entry after
 * PGlite is ready changes nothing) and each one is marked once.
 */
export function forwardOnly(listener: StageListener | undefined): StageListener {
  let at = -1;
  return (stage) => {
    const i = BOOT_STAGES.indexOf(stage);
    if (i <= at) return;
    at = i;
    mark(stage);
    listener?.(stage);
  };
}
