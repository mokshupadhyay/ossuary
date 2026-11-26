import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import config from '../../vitest.config.js';
import { PROPERTY_TEST_TIMEOUT_MS, RUNS, runConfig } from '../helpers/arbitraries.js';
import { POLTERGEIST_RUNS } from '../helpers/poltergeist.js';
import { WEBHOOK_RUNS } from '../helpers/webhooks.js';

/*
 * Review finding core 1: a slow machine must never turn the suite red. A
 * wall-clock interrupt that counts as failure did exactly that, so no property
 * may set one, and the run counts must stay at their documented minimums.
 */
const PROPERTY_DIR = join(import.meta.dirname, '..', 'property');

describe('property run configuration', () => {
  it('runConfig runs exactly numRuns with no wall-clock interrupt', () => {
    const c = runConfig(25) as Record<string, unknown>;
    expect(c).toEqual({ numRuns: 25 });
    expect(c.interruptAfterTimeLimit).toBeUndefined();
    expect(c.skipAllAfterTimeLimit).toBeUndefined();
    expect(c.markInterruptAsFailure).toBeUndefined();
  });

  it('no property file sets a time limit of its own', () => {
    for (const f of readdirSync(PROPERTY_DIR)) {
      const src = readFileSync(join(PROPERTY_DIR, f), 'utf8');
      expect(src, f).not.toMatch(/interruptAfterTimeLimit|skipAllAfterTimeLimit|markInterruptAsFailure|timeout:/);
    }
  });

  it('keeps the documented minimum run counts', () => {
    for (const n of Object.values(POLTERGEIST_RUNS)) expect(n).toBeGreaterThanOrEqual(25);
    for (const n of Object.values(WEBHOOK_RUNS)) expect(n).toBeGreaterThanOrEqual(25);
    expect(RUNS).toEqual({ entrySum: 8, replay: 25, anyOrder: 25, refundCap: 30, refundBoundary: 30, atomicity: 15 });
  });

  it('Vitest timeouts are generous enough for a loaded machine', () => {
    expect(config.test?.testTimeout).toBe(PROPERTY_TEST_TIMEOUT_MS);
    expect(config.test?.testTimeout).toBeGreaterThanOrEqual(600_000);
    expect(config.test?.hookTimeout).toBeGreaterThanOrEqual(300_000);
  });
});
