import { describe, expect, it } from 'vitest';
import { bootBrowser } from '../../src/boot';
import { forwardOnly, type BootStage } from '../../src/bootProgress';
import { openDatabase } from '../../src/db';
import { openJar } from '../../src/jar';
import { createOverlayBus } from '../../src/overlayBus';
import { newClock } from '../helpers';

describe('boot progress', () => {
  it('a first boot reports download, postgres, migrate and seed, in that order, once each', async () => {
    const stages: BootStage[] = [];
    const boot = await bootBrowser(createOverlayBus(), { dataDir: 'memory://', onStage: (s) => stages.push(s) });
    expect(boot.kind).toBe('ready');
    expect(stages).toEqual(['download', 'postgres', 'migrate', 'seed']);
    if (boot.kind === 'ready') await boot.app.close();
  });

  it('opening a database that already has a jar does not seed again', async () => {
    const app = await openDatabase();
    await openJar(app.db, { clock: newClock() });
    let seeded = 0;
    await openJar(app.db, { clock: newClock(), onSeed: () => seeded++ });
    expect(seeded).toBe(0);
    await app.close();
  });

  it('stages only move forward: a late or repeated stage is ignored', () => {
    const heard: BootStage[] = [];
    const stage = forwardOnly((s) => heard.push(s));
    for (const s of ['download', 'migrate', 'postgres', 'migrate', 'seed'] as const) stage(s);
    expect(heard).toEqual(['download', 'migrate', 'seed']);
  });
});
