import { useCallback, useRef, useState } from 'react';
import type { TipJar } from '../jar';
import type { OverlayBus } from '../overlayBus';
import { GoalBar } from './GoalBar';
import { OverlayPreview } from './Ghosts';
import { DeliveryLog, RailConsole } from './RailConsole';
import { TipForm } from './TipForm';
import { TipRow } from './TipRow';
import { useJarData } from './useJarData';

export interface JarViewProps {
  jar: TipJar;
  bus: OverlayBus;
  onReset?: () => Promise<void>;
  intervalMs?: number;
}

/** Runs a money action and counts it as in flight while it runs (review fix apps 4). */
export type Track = <T>(action: () => Promise<T>) => Promise<T>;

export function JarView({ jar, bus, onReset, intervalMs }: JarViewProps) {
  const { data, error, refresh } = useJarData(jar, { intervalMs });
  const done = () => void refresh();
  const [resetting, setResetting] = useState(false);
  // Tips, refunds, chargebacks and replays still in flight. A reset waits until there are none, and no
  // action starts during a reset, so nothing announced on this jar can land in the archived one.
  const [inFlight, setInFlight] = useState(0);
  const inFlightNow = useRef(0);
  const resettingNow = useRef(false);

  const track: Track = useCallback(async (action) => {
    inFlightNow.current++;
    setInFlight((n) => n + 1);
    try {
      return await action();
    } finally {
      inFlightNow.current--;
      setInFlight((n) => n - 1);
    }
  }, []);

  async function reset() {
    if (!onReset || resettingNow.current || inFlightNow.current > 0) return;
    if (!window.confirm('Start a fresh jar? The current one is archived; nothing is deleted.')) return;
    if (inFlightNow.current > 0) return;
    resettingNow.current = true;
    setResetting(true);
    try {
      await onReset();
    } finally {
      resettingNow.current = false;
      setResetting(false);
    }
  }

  return (
    <div className="jar-view">
      <header className="jar-header">
        <div>
          <p className="eyebrow">Tip jar of</p>
          <h1>{jar.info.creator}</h1>
        </div>
        {onReset && (
          <button
            type="button"
            className="secondary"
            onClick={() => void reset()}
            disabled={resetting || inFlight > 0}
            title={inFlight > 0 ? 'Wait for the tip or reversal in flight to finish' : undefined}
          >
            {resetting ? 'Resetting…' : 'Reset jar'}
          </button>
        )}
      </header>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {data ? <GoalBar held={data.coffin.held} goal={jar.info.goal} /> : <p className="hint">Opening the jar…</p>}

      <div className="columns">
        <div className="col">
          <TipForm jar={jar} onDone={done} disabled={resetting} track={track} />
          <OverlayPreview bus={bus} />
          <RailConsole key={jar.jarId} jar={jar} onDone={done} disabled={resetting} track={track} />
        </div>
        <div className="col">
          <section className="card" aria-labelledby="feed-title">
            <h2 id="feed-title">Recent tips</h2>
            {data && data.tips.length === 0 && <p className="hint">No tips yet.</p>}
            <ul className="tip-list">
              {data?.tips.map((t) => (
                <TipRow key={t.paymentId} jar={jar} tip={t} onDone={done} disabled={resetting} track={track} />
              ))}
            </ul>
          </section>
          {data && <DeliveryLog rows={data.deliveries} />}
        </div>
      </div>
    </div>
  );
}
