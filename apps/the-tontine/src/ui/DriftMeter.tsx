import type { CSSProperties } from 'react';
import { formatUsdcExact, formatUsdcHeadline } from '../money';

export interface DriftMeterProps {
  /** Money lost (should be somewhere and is not), in base units. */
  lost: bigint;
  /** Money conjured (appeared from nowhere), in base units. */
  conjured: bigint;
  label: string;
}

/**
 * A needle gauge for drift. The value shown is the gross drift, lost +
 * conjured, so a double payout (pot short by what a member has too much) can
 * never read as zero. The needle's angle grows with the number of digits, so it
 * never turns a bigint into a float; it leans right for net lost money and
 * left for net conjured money. The value and the verdict are always in text
 * (Requirement 12.3).
 */
export function DriftMeter({ lost, conjured, label }: DriftMeterProps) {
  const gross = lost + conjured;
  const still = gross === 0n;
  const digits = still ? 0 : gross.toString().length;
  const angle = still ? 0 : Math.min(80, 18 + digits * 6) * (conjured > lost ? -1 : 1);
  const verdict = still
    ? 'No drift: every cent is where it should be'
    : lost > 0n && conjured > 0n
      ? 'Drifting: money lost and conjured'
      : lost > 0n
        ? 'Drifting: money lost'
        : 'Drifting: money conjured';
  return (
    <figure className={`meter ${still ? 'meter--still' : 'meter--drifting'}`}>
      <svg viewBox="0 0 200 110" className="meter__dial" aria-hidden="true" style={{ '--angle': `${angle}deg` } as CSSProperties}>
        <path d="M 20 100 A 80 80 0 0 1 180 100" className="meter__arc" />
        <path d="M 88 21 A 80 80 0 0 1 112 21" className="meter__zero" />
        <line x1="100" y1="100" x2="100" y2="30" className="meter__needle" />
        <circle cx="100" cy="100" r="6" className="meter__hub" />
      </svg>
      <figcaption>
        <span className="meter__label">{label} drift</span>
        <strong className="meter__value" data-testid={`drift-${label.toLowerCase().replace(/\W+/g, '-')}`} title={`Exactly ${formatUsdcExact(gross)}`}>
          {formatUsdcHeadline(gross)}
        </strong>
        <span className="meter__verdict">
          <span aria-hidden="true">{still ? '✓ ' : '✗ '}</span>
          {verdict}
        </span>
      </figcaption>
    </figure>
  );
}
