/*
 * The poltergeist run, kept outside the panel (review fix apps 5). Leaving the
 * Poltergeist page unmounts the panel; the run keeps going here, and the panel
 * shows it again when it is opened. Only one storm runs at a time.
 */
import { runDuel, type Duel, type Phase } from './poltergeist';

export interface StormRunState {
  /** The phase of the run in flight; null when nothing is running. */
  phase: Phase | null;
  /** The last finished duel. */
  duel: Duel | null;
  error: string | null;
  /** Seed and size of the run in flight or of the last one; null before the first run. */
  seed: number | null;
  size: number | null;
  /** Counts finished runs, so a panel can tell a new result from one it has already shown. */
  finished: number;
}

export interface StormRun {
  get(): StormRunState;
  subscribe(listener: () => void): () => void;
  /** Starts a run and resolves when it ends. Returns false, without starting anything, while a run is in flight. */
  start(seed: number, size: number): Promise<boolean>;
}

export type DuelRunner = (seed: number, size: number, onPhase: (p: Phase) => void) => Promise<Duel>;

export function createStormRun(run: DuelRunner = runDuel): StormRun {
  let state: StormRunState = { phase: null, duel: null, error: null, seed: null, size: null, finished: 0 };
  const listeners = new Set<() => void>();
  const set = (next: Partial<StormRunState>) => {
    state = { ...state, ...next };
    for (const l of listeners) l();
  };
  let inFlight = false;
  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async start(seed, size) {
      if (inFlight) return false;
      inFlight = true;
      set({ phase: 'storm', duel: null, error: null, seed, size });
      try {
        const duel = await run(seed, size, (phase) => set({ phase }));
        set({ phase: null, duel, finished: state.finished + 1 });
      } catch (e) {
        set({ phase: null, error: e instanceof Error ? e.message : String(e), finished: state.finished + 1 });
      } finally {
        inFlight = false;
      }
      return true;
    },
  };
}

/** The page's one storm run. */
export const stormRun: StormRun = createStormRun();
