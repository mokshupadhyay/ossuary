import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { getConfig } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import config from '../../vitest.config';

/*
 * Review finding apps 7 (same as core 1): a slow, loaded machine must not turn
 * the suite red. Test, hook and Testing Library wait timeouts are generous and
 * set in one place; no test file sets a shorter one of its own.
 */
const TESTS = join(import.meta.dirname, '..');
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));

describe('timeouts for a loaded machine', () => {
  it('Vitest test and hook timeouts are generous', () => {
    expect(config.test?.testTimeout).toBeGreaterThanOrEqual(600_000);
    expect(config.test?.hookTimeout).toBeGreaterThanOrEqual(300_000);
  });

  it('Testing Library waits up to 60 s by default', () => {
    expect(getConfig().asyncUtilTimeout).toBeGreaterThanOrEqual(60_000);
  });

  it('no test file sets a timeout under 60 s', () => {
    for (const f of files(TESTS).filter((p) => /\.(test|property)\.tsx?$|harness\.tsx$/.test(p))) {
      const src = readFileSync(f, 'utf8');
      for (const m of src.matchAll(/timeout:\s*([\d_]+)|\},\s*([\d_]+)\);/g)) {
        const ms = Number((m[1] ?? m[2])!.replaceAll('_', ''));
        expect(ms, `${f}: ${m[0]}`).toBeGreaterThanOrEqual(60_000);
      }
    }
  });
});
