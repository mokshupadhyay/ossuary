import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PoltergeistRunner } from '../../src/context.js';
import { TOOLS } from '../../src/server.js';
import { checkMoneyCode } from '../../src/tools/checkMoneyCode.js';
import { execFileRunner, runPoltergeist } from '../../src/tools/runPoltergeist.js';
import { findPoltergeistRoot, findWorkspaceRoot } from '../../src/workspace.js';
import { REPO_ROOT } from '../helpers/sandbox.js';

/*
 * Regression tests for the independent review of the power
 * (docs/session-review-fixes.md, power findings 5, 6, 7 and 9).
 * Each failed on the code before its fix.
 */

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe('power 5: the timeout kills the whole run, not only the direct child', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'ossuary-runner-'));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it.skipIf(process.platform === 'win32')('a grandchild started by the child is gone after the timeout', { timeout: 60_000 }, async () => {
    // Like `node <tsx cli> cli.ts`: the direct child starts the real work as a grandchild and waits.
    const pidFile = path.join(dir, 'grandchild.pid');
    const script = path.join(dir, 'parent.mjs');
    writeFileSync(
      script,
      [
        "import { spawn } from 'node:child_process';",
        "import { writeFileSync } from 'node:fs';",
        "const g = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });",
        'writeFileSync(process.argv[2], String(g.pid));',
        'setInterval(() => {}, 1000);',
      ].join('\n'),
    );
    // The timeout only has to be long enough for the grandchild to start, which is slow on a loaded machine.
    const running = execFileRunner({ file: process.execPath, args: [script, pidFile], cwd: dir, timeoutMs: 15_000 });
    let grandchild = 0;
    for (let i = 0; i < 300 && grandchild === 0; i++) {
      await new Promise((res) => setTimeout(res, 50));
      if (existsSync(pidFile)) grandchild = Number(readFileSync(pidFile, 'utf8')) || 0;
    }
    expect(grandchild, 'the grandchild started before the timeout').toBeGreaterThan(0);
    expect(alive(grandchild)).toBe(true);
    const r = await running;
    expect(r.timedOut).toBe(true);
    expect(r.exitCode).toBeNull();
    await new Promise((res) => setTimeout(res, 300));
    const survived = alive(grandchild);
    if (survived) process.kill(grandchild, 'SIGKILL'); // never leave it behind
    expect(survived, `grandchild ${grandchild} survived the timeout`).toBe(false);
  });

  it('a normal run still returns its exit code, stdout and stderr', async () => {
    const r = await execFileRunner({
      file: process.execPath,
      args: ['-e', "process.stdout.write('{\"a\":1}'); process.stderr.write('warn'); process.exit(3)"],
      cwd: dir,
      timeoutMs: 30_000,
    });
    expect(r).toEqual({ exitCode: 3, stdout: '{"a":1}', stderr: 'warn', timedOut: false });
  });
});

const accounts = (pot: string, m0: string) => [
  { account: 'pot', drift: pot },
  { account: 'member:m0', drift: m0 },
];
const report = (over: Record<string, unknown> = {}) => ({
  schema: 'ossuary/poltergeist-report',
  version: 2,
  seed: 7,
  size: 300,
  target: 'ossuary',
  asset: 'USDC',
  decimals: 6,
  drift: { total: '0', accounts: accounts('0', '0'), gross: '0', lost: '0', conjured: '0', doubleCreditedMembers: 0 },
  faults: [{ id: 'double-tap', drifted: 0 }],
  drifted: [],
  ...over,
});
const runWith = (stdout: unknown) => {
  const runner: PoltergeistRunner = async () => ({ exitCode: 0, stdout: JSON.stringify(stdout), stderr: '', timedOut: false });
  return runPoltergeist({}, { workspaceRoot: REPO_ROOT, runner });
};

describe('power 6: "drifted" looks at every account and at lost and conjured, not only the signed total', () => {
  it('a double payout (+x on a member, -x on the pot) that nets to zero is drift', async () => {
    // The reviewer's case: version 1, total 0, no fault marked drifted, but two accounts off by 5 USDC.
    const v1 = report({
      version: 1,
      drift: { total: '0', accounts: accounts('5000000', '-5000000'), lost: '5000000', conjured: '5000000', doubleCreditedMembers: 1 },
    });
    const r = await runWith(v1);
    expect(r.ok && r.data.summary).toMatchObject({
      driftTotal: '0',
      driftGross: '10000000',
      lost: '5000000',
      conjured: '5000000',
      driftedAccounts: ['pot', 'member:m0'],
      drifted: true,
      driftedFaults: [],
    });
  });

  it('a version 2 report is accepted, and a clean one is not drift', async () => {
    const r = await runWith(report());
    expect(r.ok && r.data.summary).toMatchObject({ driftTotal: '0', driftGross: '0', driftedAccounts: [], drifted: false });
  });

  it('accounts off with every total at zero (a malformed report) still count as drift', async () => {
    const r = await runWith(report({ drift: { total: '0', accounts: accounts('1', '-1'), gross: '0', lost: '0', conjured: '0' } }));
    expect(r.ok && r.data.summary.drifted).toBe(true);
  });

  it('a report without per-account drift is rejected rather than read as clean', async () => {
    const r = await runWith(report({ drift: { total: '0', gross: '0', lost: '0', conjured: '0' } }));
    expect(r).toMatchObject({ ok: false, error: { code: 'poltergeist_failed' } });
  });
});

describe('power 7: check_money_code works in a project without Ossuary markers', () => {
  let project: string;
  beforeAll(() => {
    project = realpathSync(mkdtempSync(path.join(tmpdir(), 'ossuary-other-project-')));
    writeFileSync(path.join(project, 'app.ts'), 'let amount: number = 0;\n');
  });
  afterAll(() => rmSync(project, { recursive: true, force: true }));

  it('the workspace is the working directory, not the repository the server file lives in', async () => {
    const serverDir = path.join(REPO_ROOT, 'power/mcp/dist');
    const workspaceRoot = findWorkspaceRoot({ env: {}, cwd: project, serverDir });
    expect(workspaceRoot).toBe(project);
    const r = await checkMoneyCode({ path: 'app.ts' }, { workspaceRoot });
    expect(r).toMatchObject({ ok: true, data: { source: { kind: 'path', path: 'app.ts' }, violations: [{ rule: 'float-money', line: 1 }] } });
  });

  it('the poltergeist still finds the Ossuary repository from the server file, and only there', () => {
    expect(findPoltergeistRoot({ env: {}, cwd: project, serverDir: path.join(REPO_ROOT, 'power/mcp/dist') })).toBe(REPO_ROOT);
    expect(findPoltergeistRoot({ env: {}, cwd: project })).toBeNull();
    expect(findPoltergeistRoot({ env: { OSSUARY_WORKSPACE: project }, cwd: project, serverDir: REPO_ROOT })).toBeNull();
  });

  it('without a repository the poltergeist tool says so instead of running', async () => {
    const never: PoltergeistRunner = async () => {
      throw new Error('must not run');
    };
    const r = await runPoltergeist({}, { workspaceRoot: project, poltergeistRoot: null, runner: never });
    expect(r).toMatchObject({ ok: false, error: { code: 'poltergeist_unavailable' } });
  });
});

describe('power 9: annotations say what the poltergeist tool does', () => {
  it('ossuary_run_poltergeist is not read-only and not closed-world: it executes workspace code', () => {
    const t = TOOLS.find((d) => d.tool.name === 'ossuary_run_poltergeist')!.tool;
    expect(t.annotations).toMatchObject({ readOnlyHint: false, openWorldHint: true, idempotentHint: false });
    expect(t.description).toMatch(/child process/);
  });

  it('the checker and the explainer stay read-only', () => {
    for (const name of ['ossuary_check_money_code', 'ossuary_explain_rule']) {
      expect(TOOLS.find((d) => d.tool.name === name)!.tool.annotations).toMatchObject({ readOnlyHint: true, openWorldHint: false });
    }
  });
});
