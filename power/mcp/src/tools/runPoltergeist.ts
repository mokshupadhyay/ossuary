import { spawn } from 'node:child_process';
import { statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { z } from 'zod';
import type { PoltergeistRunner, ToolContext } from '../context.js';
import { describeZodError, fail, ok, type ToolResult } from '../result.js';

export const CLI_RELATIVE = 'packages/core/src/poltergeist/cli.ts';
export const CORE_RELATIVE = 'packages/core';
export const MAX_EVENTS = 2000;
export const MAX_SEED = 0xffff_ffff;
export const TIMEOUT_MS = 120_000;
export const MAX_STDERR = 2000;
const MAX_BUFFER = 32 * 1024 * 1024;

export const runPoltergeistShape = {
  seed: z.number().int().min(0).max(MAX_SEED).default(7).describe('Storm seed, 0 to 4294967295. Same seed, same storm.'),
  events: z.number().int().min(1).max(MAX_EVENTS).default(300).describe(`Planned deliveries, 1 to ${MAX_EVENTS}.`),
  target: z.enum(['ossuary', 'twin']).default('ossuary').describe('ossuary (the skeleton) or twin (the vibe-coded Vibe Pay).'),
};

const schema = z.object(runPoltergeistShape).strict();

export type PoltergeistOptions = z.infer<typeof schema>;

export interface PoltergeistCommand {
  file: string;
  args: string[];
  cwd: string;
}

export function parsePoltergeistInput(input: unknown): ToolResult<PoltergeistOptions> {
  const parsed = schema.safeParse(input ?? {});
  return parsed.success ? ok(parsed.data) : fail('invalid_input', describeZodError(parsed.error));
}

const isFile = (p: string): boolean => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};

/**
 * Validates input and builds the one command this tool ever runs (design D7):
 * `node <tsx cli> <poltergeist cli> --seed S --events E --target T --json`.
 */
export function planPoltergeistRun(input: unknown, workspaceRoot: string): ToolResult<PoltergeistCommand> {
  const opts = parsePoltergeistInput(input);
  if (!opts.ok) return opts;
  const coreDir = path.join(workspaceRoot, CORE_RELATIVE);
  const cli = path.join(workspaceRoot, CLI_RELATIVE);
  if (!isFile(cli)) return fail('poltergeist_unavailable', `${CLI_RELATIVE} not found in the workspace`);
  let tsx: string;
  try {
    tsx = createRequire(path.join(coreDir, 'package.json')).resolve('tsx/cli');
  } catch {
    return fail('poltergeist_unavailable', `tsx is not installed for ${CORE_RELATIVE}; run pnpm install at the workspace root`);
  }
  const { seed, events, target } = opts.data;
  return ok({
    file: process.execPath,
    args: [tsx, cli, '--seed', String(seed), '--events', String(events), '--target', target, '--json'],
    cwd: coreDir,
  });
}

/** Kills a child and everything it started. POSIX: the child leads its own process group. */
function killTree(pid: number): void {
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    } else {
      process.kill(-pid, 'SIGKILL');
    }
  } catch {
    // Already gone.
  }
}

/**
 * Runs without a shell. The child is started in its own process group
 * (`detached: true`), because `node <tsx cli>` starts the real run as a
 * grandchild: killing only the direct child at the timeout left that run
 * going as an orphan (review fix power 5). At the timeout, or if the output
 * passes MAX_BUFFER, the whole group is killed.
 */
export const execFileRunner: PoltergeistRunner = ({ file, args, cwd, timeoutMs }) =>
  new Promise((resolve) => {
    const child = spawn(file, [...args], { cwd, detached: true, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let size = 0;
    let timedOut = false;
    let overflow = false;
    let settled = false;
    const stop = () => child.pid !== undefined && killTree(child.pid);
    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, timeoutMs);
    const collect = (into: Buffer[]) => (d: Buffer) => {
      size += d.length;
      if (size > MAX_BUFFER) {
        if (!overflow) stop();
        overflow = true;
        return;
      }
      into.push(d);
    };
    child.stdout!.on('data', collect(out));
    child.stderr!.on('data', collect(err));
    const finish = (exitCode: number | null, spawnError?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const stderr = spawnError ? spawnError.message : overflow ? `output exceeded ${MAX_BUFFER} bytes` : Buffer.concat(err).toString('utf8');
      resolve({ exitCode: timedOut || overflow ? null : exitCode, stdout: Buffer.concat(out).toString('utf8'), stderr, timedOut });
    };
    child.on('error', (e) => finish(null, e));
    child.on('close', (code) => finish(code));
  });

const INT = /^-?\d+$/;

interface DriftReport {
  schema: 'ossuary/poltergeist-report';
  version: 1 | 2;
  seed: number;
  size: number;
  target: string;
  asset: string;
  decimals: number;
  drift: { total: string; accounts: { account: string; drift: string }[]; gross?: string; lost: string; conjured: string };
  faults: { id: string; drifted: number }[];
  drifted?: unknown[];
}

/** Accepts report versions 1 and 2 (2 adds `drift.gross`). Every drift amount must be an integer string. */
function asDriftReport(v: unknown): DriftReport | null {
  if (typeof v !== 'object' || v === null) return null;
  const r = v as Record<string, unknown>;
  const drift = r.drift as Record<string, unknown> | undefined;
  if (r.schema !== 'ossuary/poltergeist-report' || (r.version !== 1 && r.version !== 2)) return null;
  if (typeof drift !== 'object' || drift === null) return null;
  for (const k of ['total', 'lost', 'conjured'] as const) if (typeof drift[k] !== 'string' || !INT.test(drift[k] as string)) return null;
  if (r.version === 2 && (typeof drift.gross !== 'string' || !INT.test(drift.gross))) return null;
  const accounts = drift.accounts;
  if (!Array.isArray(accounts) || !accounts.every((a) => typeof a?.account === 'string' && typeof a?.drift === 'string' && INT.test(a.drift))) return null;
  if (!Array.isArray(r.faults) || !r.faults.every((f) => typeof f?.id === 'string' && typeof f?.drifted === 'number')) return null;
  if (r.drifted !== undefined && !Array.isArray(r.drifted)) return null;
  if (typeof r.asset !== 'string' || typeof r.decimals !== 'number') return null;
  return v as DriftReport;
}

export interface RunPoltergeistResult {
  summary: {
    target: 'ossuary' | 'twin';
    seed: number;
    events: number;
    asset: string;
    decimals: number;
    /** Signed net drift in minor units: lost minus conjured. A double payout nets to "0" here; never use it alone. */
    driftTotal: string;
    /** Gross drift, lost + conjured, in minor units. "0" only when every account is exact. */
    driftGross: string;
    lost: string;
    conjured: string;
    /** Accounts whose drift is not zero. */
    driftedAccounts: string[];
    /** True when any account, the gross or net drift, or any fault drifted. */
    drifted: boolean;
    driftedFaults: string[];
  };
  report: unknown;
}

const tail = (s: string) => (s.length > MAX_STDERR ? s.slice(s.length - MAX_STDERR) : s);

export async function runPoltergeist(input: unknown, ctx: ToolContext): Promise<ToolResult<RunPoltergeistResult>> {
  const root = ctx.poltergeistRoot === undefined ? ctx.workspaceRoot : ctx.poltergeistRoot;
  if (root === null) {
    const opts = parsePoltergeistInput(input);
    if (!opts.ok) return opts;
    return fail('poltergeist_unavailable', `${CLI_RELATIVE} was not found: start the server inside the Ossuary repository or set OSSUARY_WORKSPACE to it`);
  }
  const plan = planPoltergeistRun(input, root);
  if (!plan.ok) return plan;
  const { seed, events, target } = (parsePoltergeistInput(input) as { ok: true; data: PoltergeistOptions }).data;

  const run = await (ctx.runner ?? execFileRunner)({ ...plan.data, timeoutMs: TIMEOUT_MS });
  if (run.timedOut) return fail('timeout', `the poltergeist did not finish within ${TIMEOUT_MS / 1000} s`);
  if (run.exitCode !== 0) {
    return fail('poltergeist_failed', `poltergeist exited with code ${run.exitCode ?? 'unknown'}: ${tail(run.stderr.trim())}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(run.stdout);
  } catch {
    return fail('poltergeist_failed', `poltergeist printed something that is not JSON: ${tail(run.stdout.trim()).slice(0, 200)}`);
  }
  const report = asDriftReport(parsed);
  if (!report) return fail('poltergeist_failed', 'poltergeist output is not an ossuary/poltergeist-report version 1 or 2');

  const { drift } = report;
  const driftedFaults = report.faults.filter((f) => f.drifted > 0).map((f) => f.id);
  const driftedAccounts = drift.accounts.filter((a) => BigInt(a.drift) !== 0n).map((a) => a.account);
  const driftGross = drift.gross ?? (BigInt(drift.lost) + BigInt(drift.conjured)).toString();
  // The signed total alone misses a double payout (+x on a member, -x on the pot): check every account too.
  const drifted =
    BigInt(drift.total) !== 0n ||
    BigInt(driftGross) !== 0n ||
    driftedAccounts.length > 0 ||
    driftedFaults.length > 0 ||
    (report.drifted?.length ?? 0) > 0;
  return ok({
    summary: {
      target,
      seed,
      events,
      asset: report.asset,
      decimals: report.decimals,
      driftTotal: drift.total,
      driftGross,
      lost: drift.lost,
      conjured: drift.conjured,
      driftedAccounts,
      drifted,
      driftedFaults,
    },
    report: parsed,
  });
}
