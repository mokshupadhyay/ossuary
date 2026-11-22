import { useEffect, useState } from 'react';
import { BOOT_STAGES, type BootStage } from '../runtime/bootProgress';

/** Named in every start-up failure, so a browser that cannot run PGlite says why instead of spinning. */
export const BROWSER_REQUIREMENT =
  'The Tontine runs Postgres inside the page, so it needs a browser with WebAssembly and IndexedDB storage allowed for this site: a current Chrome, Edge, Firefox or Safari.';
/** After this long on one stage, say so (the page keeps waiting). */
export const STALL_MS = 30_000;

/** What each start-up stage is doing, in the words a visitor sees. */
export const STAGE_TEXT: Record<BootStage, string> = {
  download: 'Downloading the database (Postgres for the browser, about 5 MB compressed, cached after the first visit)',
  postgres: 'Starting Postgres in this tab',
  migrate: 'Running the ledger migrations',
  seed: 'Seeding the demo circle through the ledger',
};

/**
 * The start-up checklist. Only the stage the runtime has reported is shown as
 * current; nothing here advances on a timer. The seed step is skipped on a
 * return visit, when the circle is already in the browser's database.
 */
export function BootProgress({ stage, stallMs = STALL_MS }: { stage: BootStage | null; stallMs?: number }) {
  const at = stage === null ? -1 : BOOT_STAGES.indexOf(stage);
  const [stalledOn, setStalledOn] = useState<BootStage | null | undefined>(undefined);
  useEffect(() => {
    const t = setTimeout(() => setStalledOn(stage), stallMs);
    return () => clearTimeout(t);
  }, [stage, stallMs]);
  return (
    <section className="boot" aria-labelledby="boot-title" data-testid="boot" data-stage={stage ?? 'none'}>
      <h2 id="boot-title">Lighting the candles…</h2>
      <p className="muted">Everything runs in your browser: a real Postgres, Ossuary’s ledger and the demo circle. Nothing is sent to a server.</p>
      <ol className="boot__steps">
        {BOOT_STAGES.map((s, i) => {
          const state = i < at ? 'done' : i === at ? 'current' : 'pending';
          return (
            <li key={s} className={`boot__step boot__step--${state}`} aria-current={state === 'current' ? 'step' : undefined}>
              <span className="boot__mark" aria-hidden="true">
                {state === 'done' ? '✓' : state === 'current' ? '' : '○'}
              </span>
              <span>
                {STAGE_TEXT[s]}
                <span className="sr-only">{state === 'done' ? ' (done)' : state === 'current' ? ' (in progress)' : ''}</span>
              </span>
            </li>
          );
        })}
      </ol>
      {stalledOn === stage && (
        <p className="boot__stalled" data-testid="boot-stalled">
          This step has taken more than {Math.round(stallMs / 1000)} seconds. A slow connection can do that on the first visit; if it never finishes,
          your browser may be blocking it. {BROWSER_REQUIREMENT}
        </p>
      )}
      <p className="sr-only" role="status" aria-live="polite">
        {stage === null ? '' : `Step ${at + 1} of ${BOOT_STAGES.length}: ${STAGE_TEXT[stage]}.`}
      </p>
    </section>
  );
}
