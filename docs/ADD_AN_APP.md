# Add a third app in about 10 minutes

This guide makes a new static app on the Ossuary skeleton: Postgres in the browser (PGlite), core's ledger, and the
poltergeist run against it. It was followed literally in a throwaway app on 2026-11-22; the timings are at the end.

The examples call the new app `my-app`. Every command runs from the repository root.

## 1. Copy the Tip Jar's build setup (2 minutes)

The Haunted Tip Jar is the smaller of the two apps and was built through the power, so it is the template. Copy its
config and browser shims, not its features:

```
mkdir -p apps/my-app/src apps/my-app/tests
cp apps/haunted-tip-jar/{package.json,tsconfig.json,vite.config.ts,vitest.config.ts,vercel.json,index.html,preloadScript.ts} apps/my-app/
cp -R apps/haunted-tip-jar/src/shims apps/my-app/src/
cp apps/haunted-tip-jar/src/polyfills.ts apps/my-app/src/
```

Then adapt:

| File | Change |
|---|---|
| `package.json` | `"name": "my-app"`; give `preview` a free port (the Tontine uses 4173, the Tip Jar 4174). |
| `vercel.json` | `"buildCommand": "pnpm --filter my-app build"`. Keep the install command and the `headers` cache rules. |
| `index.html` | Title and description. Keep `<script type="module" src="/src/main.tsx">`. |
| `vite.config.ts` | Rename the preload plugin's `name` (`'my-app:preload-database'`), set `DB_LOCK` to the Web Lock your app holds while its database is open (or keep the Tip Jar's if you copy its `src/boot.ts`), and change `skipHash` to the routes that open no database. The `node:crypto`/`node:fs` aliases stay: they swap core's Node built-ins for the browser shims. |
| `vitest.config.ts` | Remove `setupFiles` unless you copy `tests/setup.ts` too. |

Run `pnpm install` once so the workspace links `@ossuary/core`.

## 2. Open the database and run the migrations (2 minutes)

Core takes any Drizzle Postgres handle. In the browser that is PGlite, stored in IndexedDB; in tests it is PGlite in
memory. `applyEmbeddedMigrations` (from the browser-safe entry) runs core's SQL migrations, which are bundled as
strings, so no file system is needed.

`src/db.ts`:

```ts
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import type { Db } from '@ossuary/core';
import { applyEmbeddedMigrations } from '@ossuary/core/poltergeist';

/** `idb://my-app` in the browser; omit it for an in-memory database (tests). */
export async function openDatabase(dataDir?: string): Promise<{ db: Db; client: PGlite }> {
  const client = dataDir ? new PGlite(dataDir) : new PGlite();
  const db = drizzle(client) as unknown as Db;
  await applyEmbeddedMigrations(db);
  return { db, client };
}
```

Your own tables go after the migrations, as `CREATE TABLE IF NOT EXISTS` statements (see `apps/haunted-tip-jar/src/db.ts`).
Keep money out of them: a balance is always `balance(db, accountId)`, the sum of the ledger entries.

## 3. Move money through core (2 minutes)

Import only from `@ossuary/core` (ledger, idempotency, webhooks, outbox) and `@ossuary/core/poltergeist` (storm,
drift, embedded migrations). Never import from `packages/core/src/...`. Amounts are `bigint` minor units (USDC has
6 decimals), and every money move carries an idempotency key.

`src/ledger.ts`:

```ts
import { balance, createAccount, postTransaction, type Db } from '@ossuary/core';

/** Two accounts and one capture of 12.50 USDC. Entries sum to zero: debit is positive, credit negative. */
export async function firstPayment(db: Db, ids: { cash: string; sales: string; key: string }) {
  await createAccount(db, { accountId: ids.cash, name: 'cash', type: 'asset' });
  await createAccount(db, { accountId: ids.sales, name: 'sales', type: 'revenue' });
  await postTransaction(db, {
    idempotencyKey: ids.key,
    kind: 'capture',
    entries: [
      { accountId: ids.cash, amount: 12_500_000n },
      { accountId: ids.sales, amount: -12_500_000n },
    ],
  });
  return balance(db, ids.cash);
}
```

Calling it twice with the same `key` posts once. A different body under the same key throws.

## 4. Point the poltergeist at the app (2 minutes)

`summon` runs one seeded storm against a system under test and returns a report with the drift. `ossuaryFactory()`
gives each storm its own in-memory PGlite with core's handlers, so a storm never touches the app's own ledger.
`twinFactory()` is Vibe Pay, for the comparison.

`src/storm.ts`:

```ts
import { generateStorm, ossuaryFactory, summon, twinFactory } from '@ossuary/core/poltergeist';

export async function duel(seed = 7, size = 200) {
  const storm = generateStorm({ seed, size, ensureEveryFault: true });
  const ossuary = await summon({ storm, factory: ossuaryFactory(), target: 'ossuary' });
  const twin = await summon({ storm, factory: twinFactory(), target: 'twin' });
  // drift.gross is lost + conjured: the headline. drift.total is the signed net, which a double payout cancels out of.
  return { ossuary: BigInt(ossuary.drift.gross), twin: BigInt(twin.drift.gross), report: ossuary };
}
```

Seed 7 with 200 events gives `0n` for Ossuary and `11434217255n` (11,434.217255 USDC: 8,652.746803 lost plus 2,781.470452
conjured; the signed net is 5,871.276351) for the twin. To render the
report, copy `DriftMeter` and `FaultTable` from `apps/haunted-tip-jar/src/ui/PoltergeistPanel.tsx`.

## 5. A page and a test (1 minute)

`src/main.tsx` must import `./polyfills` first (core's webhook code uses `Buffer`), then mount React and call
`openDatabase('idb://my-app')`. The Tip Jar's `src/main.tsx` and `src/boot.ts` show the full version, with the
start-up progress and the one-tab lock.

`tests/smoke.test.ts` runs on Node with the real built-ins:

```ts
import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { openDatabase } from '../src/db';
import { firstPayment } from '../src/ledger';
import { duel } from '../src/storm';

it('posts once per key and survives the storm', async () => {
  const { db, client } = await openDatabase();
  const ids = { cash: randomUUID(), sales: randomUUID(), key: randomUUID() };
  expect(await firstPayment(db, ids)).toBe(12_500_000n);
  const result = await duel(7, 200);
  expect(result.ossuary).toBe(0n);
  expect(result.twin).toBe(5_871_276_351n);
  await client.close();
}, 60_000);
```

```
pnpm --filter my-app typecheck
pnpm --filter my-app test
pnpm --filter my-app build
```

## 6. Add a Vercel project (1 minute)

In Vercel: **Add New → Project**, import this repository, set **Root Directory** to `apps/my-app`, and deploy. The
framework, install command (`cd ../.. && pnpm install --frozen-lockfile`), build command and `dist` output come from
`vercel.json`, so nothing else needs setting. Every push to `main` redeploys it. Check the cache rules with
`node docs/perf/check-vercel-json.mjs`.

To have CI run the new app, add its `test`, `typecheck` and `build` steps to `.github/workflows/ci.yml`, next to the
other two apps.

## Removing an app

Delete its folder, then remove its entry from `pnpm-lock.yaml` (if the app was never committed,
`git checkout -- pnpm-lock.yaml` does it) and run `pnpm install --frozen-lockfile`. Do not start an app's name with `_`: pnpm
links workspace packages under `node_modules/.pnpm/node_modules`, and after such a folder is deleted the next
`pnpm install` stops with `ERR_PNPM_INVALID_DEPENDENCY_NAME ... invalid alias "_guide-check"` until the stale entry is
removed from `node_modules/.modules.yaml`. This happened to the check below.

## Checked by following it

Two later changes (2026-11-23) were not checked by following the guide again: copying `preloadScript.ts` and setting `DB_LOCK` in step 1, and `drift.gross` in step 4.

On 2026-11-22 the steps above were followed literally in `apps/_guide-check`: the shell commands from step 1, the edits
in its table, the four code blocks copied unchanged into `src/db.ts`, `src/ledger.ts`, `src/storm.ts` and
`tests/smoke.test.ts`, and an 11-line `src/main.tsx` that opens `idb://my-app` and posts the first payment.

| Command | Result |
|---|---|
| `pnpm install` | linked `@ossuary/core` and `@ossuary/twin` into the new app |
| `pnpm --filter _guide-check typecheck` | no errors |
| `pnpm --filter _guide-check test` | 1 test passed in 2.9 s: one capture posted (balance `12500000n`), Ossuary drift `0n`, Vibe Pay drift `5871276351n` (the snippet then returned `drift.total`, the net; it now returns `drift.gross`, and the guide was not re-run after that change) |
| `pnpm --filter _guide-check build` | built; `dist/index.html` has the PGlite preload script |
| `node docs/perf/check-vercel-json.mjs` (a copy that includes `_` folders) | `_guide-check/vercel.json: valid against the Vercel schema, cache rules as intended` |
| Built page in Chromium (`vite preview`) | showed `Cash: 12500000 minor units`, no page errors |

The commands, run by an agent that already knew the repository, took 27 seconds from the first `mkdir` to a passing
build (05:56:26 to 05:56:53). A person reading the guide and typing the code will need longer; 10 minutes is the
estimate for that, and it was not timed. The Vercel step was not run: the throwaway app was not deployed. The app
was then deleted and `pnpm-lock.yaml` restored, so `git status` shows neither.
