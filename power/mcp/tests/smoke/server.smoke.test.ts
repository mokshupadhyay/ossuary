import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REPO_ROOT } from '../helpers/sandbox.js';

const PKG = fileURLToPath(new URL('../../', import.meta.url));
/*
 * Every test here runs a bundle built from the current sources into a temp
 * directory, so the suite never rewrites the committed power/mcp/dist (review
 * fix power 12). CI checks the committed bundle separately: it rebuilds it and
 * fails on `git diff --exit-code -- power/mcp/dist`.
 */
const BUILD_DIR = mkdtempSync(path.join(tmpdir(), 'ossuary-build-'));
const SERVER = path.join(BUILD_DIR, 'server.js');
const COMMITTED = path.join(PKG, 'dist/server.js');

const sha = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');
const build = (outfile = SERVER) => execFileSync(process.execPath, ['scripts/build.mjs', '--outfile', outfile], { cwd: PKG, stdio: 'pipe' });
afterAll(() => rmSync(BUILD_DIR, { recursive: true, force: true }));

const baseEnv = (): Record<string, string> => {
  const env: Record<string, string> = {};
  for (const k of ['PATH', 'HOME', 'TMPDIR', 'SystemRoot']) if (process.env[k]) env[k] = process.env[k]!;
  return env;
};

interface Connected {
  client: Client;
  stderr: () => string;
  close: () => Promise<void>;
}

/** Spawns `node <server>` over stdio, from the repository root unless told otherwise. */
async function connect(env: Record<string, string> = {}, server = SERVER, cwd = REPO_ROOT, args = [server]): Promise<Connected> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args,
    cwd,
    env: { ...baseEnv(), ...env },
    stderr: 'pipe',
  });
  let err = '';
  transport.stderr?.on('data', (d: Buffer) => {
    err += d.toString();
  });
  const client = new Client({ name: 'ossuary-smoke', version: '0.0.0' });
  await client.connect(transport);
  return { client, stderr: () => err, close: () => client.close() };
}

type Result = Awaited<ReturnType<Client['callTool']>>;
const payload = (r: Result) => {
  const text = (r.content as { type: string; text: string }[])[0]!.text;
  const parsed = JSON.parse(text) as Record<string, unknown>;
  expect(r.structuredContent).toEqual(parsed);
  return parsed;
};
const errorCode = (r: Result) => {
  expect(r.isError).toBe(true);
  return (payload(r).error as { code: string }).code;
};

describe('build', () => {
  it('produces the same bytes twice, and does not touch the committed bundle', () => {
    const committedBefore = sha(COMMITTED);
    build();
    const first = sha(SERVER);
    build();
    expect(sha(SERVER)).toBe(first);
    expect(readFileSync(SERVER, 'utf8').startsWith('#!/usr/bin/env node\n')).toBe(true);
    expect(sha(COMMITTED)).toBe(committedBefore);
  });

  it('runs without node_modules: a copy in an empty directory starts and answers', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'ossuary-bundle-'));
    try {
      const copy = path.join(dir, 'server.js');
      copyFileSync(SERVER, copy);
      const s = await connect({ OSSUARY_WORKSPACE: REPO_ROOT }, copy);
      try {
        expect((await s.client.listTools()).tools).toHaveLength(3);
        const r = payload(await s.client.callTool({ name: 'ossuary_check_money_code', arguments: { code: 'wallet.balance += 1n;' } }));
        expect(r).toMatchObject({ violations: [{ rule: 'mutable-balance' }] });
      } finally {
        await s.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('the built server over stdio', () => {
  let s: Connected;
  beforeAll(async () => {
    build();
    s = await connect();
  });
  afterAll(async () => {
    await s?.close();
  });

  it('uses the repository it was started in as its workspace and for the poltergeist', () => {
    expect(s.stderr()).toContain(`workspace ${REPO_ROOT}; poltergeist ${REPO_ROOT}`);
  });

  it('lists exactly the three tools, each with a strict JSON input schema', async () => {
    const { tools } = await s.client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(['ossuary_check_money_code', 'ossuary_explain_rule', 'ossuary_run_poltergeist']);
    for (const t of tools) {
      expect(t.description?.length).toBeGreaterThan(40);
      expect(t.inputSchema).toMatchObject({ type: 'object', additionalProperties: false });
    }
  });

  it('ossuary_check_money_code: snippet, workspace file, escape and bad input', async () => {
    const snippet = payload(await s.client.callTool({ name: 'ossuary_check_money_code', arguments: { code: 'let amount: number = 0;\n' } }));
    expect(snippet).toMatchObject({ clean: false, violations: [{ rule: 'float-money', line: 1 }] });

    const twin = payload(await s.client.callTool({ name: 'ossuary_check_money_code', arguments: { path: 'packages/twin/src/index.ts' } }));
    expect(twin).toMatchObject({ source: { kind: 'path', path: 'packages/twin/src/index.ts' }, clean: false });

    const core = payload(await s.client.callTool({ name: 'ossuary_check_money_code', arguments: { path: 'packages/core/src/ledger/refund.ts' } }));
    expect(core).toMatchObject({ clean: true });

    expect(errorCode(await s.client.callTool({ name: 'ossuary_check_money_code', arguments: { path: '../../../etc/passwd' } }))).toBe('path_outside_workspace');
    expect(errorCode(await s.client.callTool({ name: 'ossuary_check_money_code', arguments: { path: '/etc/passwd' } }))).toBe('invalid_input');
    expect(errorCode(await s.client.callTool({ name: 'ossuary_check_money_code', arguments: {} }))).toBe('invalid_input');
    expect(errorCode(await s.client.callTool({ name: 'ossuary_check_money_code', arguments: { code: 'x', cmd: 'ls' } }))).toBe('invalid_input');
  });

  it('ossuary_explain_rule: valid and invalid', async () => {
    const r = payload(await s.client.callTool({ name: 'ossuary_explain_rule', arguments: { rule: 'refund-over-capture' } }));
    expect(r).toMatchObject({ id: 'refund-over-capture', steeringFile: '.kiro/steering/ledger.md' });
    expect(errorCode(await s.client.callTool({ name: 'ossuary_explain_rule', arguments: { rule: 'nope' } }))).toBe('invalid_input');
  });

  it('ossuary_run_poltergeist: a real run and invalid input', async () => {
    const r = payload(await s.client.callTool({ name: 'ossuary_run_poltergeist', arguments: { seed: 7, events: 40, target: 'ossuary' } }, undefined, { timeout: 120_000 }));
    expect(r.summary).toMatchObject({ target: 'ossuary', seed: 7, events: 40, driftTotal: '0', driftGross: '0', driftedAccounts: [], drifted: false });
    expect(r.report).toMatchObject({ schema: 'ossuary/poltergeist-report', version: 2, size: 40 });
    expect(errorCode(await s.client.callTool({ name: 'ossuary_run_poltergeist', arguments: { target: 'stripe' } }))).toBe('invalid_input');
    expect(errorCode(await s.client.callTool({ name: 'ossuary_run_poltergeist', arguments: { events: 1e9 } }))).toBe('invalid_input');
  });

  it('answers an unknown tool with an error and keeps serving', async () => {
    expect(errorCode(await s.client.callTool({ name: 'run_shell', arguments: { cmd: 'id' } }))).toBe('invalid_input');
    const { tools } = await s.client.listTools();
    expect(tools).toHaveLength(3);
  });
});

describe('OSSUARY_WORKSPACE', () => {
  it('confines the server to the directory it names', async () => {
    const s = await connect({ OSSUARY_WORKSPACE: path.join(REPO_ROOT, 'packages/twin') });
    try {
      const inside = payload(await s.client.callTool({ name: 'ossuary_check_money_code', arguments: { path: 'src/index.ts' } }));
      expect(inside).toMatchObject({ clean: false });
      const r = await s.client.callTool({ name: 'ossuary_check_money_code', arguments: { path: '../core/src/ledger/refund.ts' } });
      expect(errorCode(r)).toBe('path_outside_workspace');
      const p = await s.client.callTool({ name: 'ossuary_run_poltergeist', arguments: {} });
      expect(errorCode(p)).toBe('poltergeist_unavailable');
    } finally {
      await s.close();
    }
  });
});

describe('started in another project (review fix power 7)', () => {
  // The bundle under test is built into a temp directory outside the repository, so here the poltergeist has
  // no repository to run from. Finding the repository from the server file is covered by tests/unit/reviewFixesTools.test.ts.
  it('checks files of that project by relative path, and the poltergeist reports that it needs the Ossuary repository', async () => {
    const project = realpathSync(mkdtempSync(path.join(tmpdir(), 'ossuary-other-project-')));
    try {
      writeFileSync(path.join(project, 'app.ts'), 'let amount: number = 0;\n');
      const s = await connect({}, SERVER, project);
      try {
        const r = payload(await s.client.callTool({ name: 'ossuary_check_money_code', arguments: { path: 'app.ts' } }));
        expect(r).toMatchObject({ source: { kind: 'path', path: 'app.ts' }, violations: [{ rule: 'float-money', line: 1 }] });
        expect(errorCode(await s.client.callTool({ name: 'ossuary_run_poltergeist', arguments: {} }))).toBe('poltergeist_unavailable');
        expect(s.stderr()).toContain(`workspace ${project}; poltergeist unavailable`);
      } finally {
        await s.close();
      }
    } finally {
      rmSync(project, { recursive: true, force: true });
    }
  });
});

describe('power/plugin.json launch command (review fix power 8)', () => {
  const plugin = JSON.parse(readFileSync(path.join(REPO_ROOT, 'power/plugin.json'), 'utf8')) as {
    mcpServers: { ossuary: { command: string; args: string[] } };
  };
  const { command, args } = plugin.mcpServers.ossuary;

  it.each([
    ['the repository root', REPO_ROOT],
    ['power/', path.join(REPO_ROOT, 'power')],
  ])('starts the committed bundle from %s and lists the three tools', async (_name, cwd) => {
    expect(command).toBe('node');
    const s = await connect({}, COMMITTED, cwd, args);
    try {
      expect((await s.client.listTools()).tools.map((t) => t.name).sort()).toEqual([
        'ossuary_check_money_code',
        'ossuary_explain_rule',
        'ossuary_run_poltergeist',
      ]);
      expect(s.stderr()).toContain('ossuary MCP server 0.1.0 ready');
    } finally {
      await s.close();
    }
  });

  it('fails with a clear message anywhere else', () => {
    let failure: { status?: number | null; stderr?: Buffer } = {};
    try {
      execFileSync(process.execPath, args, { cwd: tmpdir(), stdio: 'pipe', timeout: 20_000 });
    } catch (e) {
      failure = e as typeof failure;
    }
    expect(failure.status).toBe(1);
    expect(String(failure.stderr)).toContain('start the server from the repository root or from power/');
  });
});
