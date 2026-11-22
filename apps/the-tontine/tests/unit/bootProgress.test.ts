import { describe, expect, it } from 'vitest';
import { forwardOnly, type BootStage } from '../../src/runtime/bootProgress';
import { memoryRuntime } from '../../src/runtime/runtime';

describe('boot progress', () => {
  it('a first open reports download, postgres, migrate and seed, in that order, once each', async () => {
    const stages: BootStage[] = [];
    const s = await memoryRuntime().open((stage) => stages.push(stage));
    expect(stages).toEqual(['download', 'postgres', 'migrate', 'seed']);
    await s.close();
  });

  it('a database that already has a circle skips the seed stage', async () => {
    const stages: BootStage[] = [];
    const s = await memoryRuntime({ seed: false }).open((stage) => stages.push(stage));
    expect(stages).toEqual(['download', 'postgres', 'migrate']);
    await s.close();
  });

  it('stages only move forward: a late or repeated stage is ignored', () => {
    const heard: BootStage[] = [];
    const stage = forwardOnly((s) => heard.push(s));
    stage('download');
    stage('migrate');
    stage('postgres');
    stage('migrate');
    stage('seed');
    expect(heard).toEqual(['download', 'migrate', 'seed']);
  });
});
