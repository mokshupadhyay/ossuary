# The Ossuary power

A Kiro power that makes AI-written payment code survive duplicate webhooks, double-taps, retries and crashes. It bundles:

| Part | Where | What it does |
|---|---|---|
| Steering | `steering/` | The money, ledger, idempotency and webhook rules: copies of the four files in `.kiro/steering/`, kept byte-identical by a test. |
| Skills | `skills/` | `money-code-review`, `poltergeist-test`, `add-a-money-flow`. |
| MCP server | `mcp/` → `mcp/dist/server.js` | Three tools: check money code, run the poltergeist, explain a rule. |
| Manifest | `plugin.json` | Points Kiro at the steering, the skills and the server. |

## Build

The server is one bundled ES module with no run-time dependencies. It needs Node 22 or later.

```bash
pnpm --dir power/mcp install --frozen-lockfile
pnpm --dir power/mcp build        # writes power/mcp/dist/server.js
pnpm --dir power/mcp test         # unit, property and smoke tests
```

`power/mcp` is its own pnpm workspace, so building it does not touch the root lockfile. The build is reproducible: building twice gives identical bytes, and the smoke test checks this on a bundle it builds into a temp directory (`node scripts/build.mjs --outfile <path>`), so running the tests never rewrites the committed bundle. CI rebuilds `power/mcp/dist` and fails on `git diff --exit-code -- power/mcp/dist`, which catches a committed bundle that does not match its sources. The root `.gitignore` ignores `dist/`; `power/mcp/.gitignore` re-includes it so the bundle can be committed and the power works straight from a clone.

`ossuary_run_poltergeist` also needs the repository's own dependencies (`pnpm install` at the root), because it runs `packages/core` through `tsx`.

## Install

### Kiro CLI

Add the server to the workspace MCP config (`.kiro/settings/mcp.json`) from the repository root:

```bash
kiro-cli mcp add --name ossuary --scope workspace --command node --args power/mcp/dist/server.js
kiro-cli mcp status --name ossuary
```

To give an agent the skills as well, add them to its resources, as `.kiro/agents/money-auditor.json` does:

```json
"resources": ["skill://power/skills/**/SKILL.md", "file://.kiro/steering/**/*.md"]
```

### Kiro IDE

The IDE reads the same workspace file. Create `.kiro/settings/mcp.json` with:

```json
{
  "mcpServers": {
    "ossuary": {
      "command": "node",
      "args": ["power/mcp/dist/server.js"],
      "env": { "OSSUARY_WORKSPACE": "." },
      "disabled": false,
      "autoApprove": ["ossuary_check_money_code", "ossuary_explain_rule"]
    }
  }
}
```

The server then shows up in the MCP panel with its three tools. If your Kiro version installs powers from a local folder, point it at `power/`; `plugin.json` declares the same server, the skills and the steering. This route depends on your Kiro version and has not been tried. The MCP config above is covered by the tests.

### Installing from the folder (unconfirmed, try by hand)

Nobody has confirmed this route. Kiro CLI 3.3.0 has no command that validates a power without installing it. `kiro-cli powers --help` lists only `install` and `uninstall`, and `kiro-cli powers validate` answers `unrecognized subcommand`. `kiro-cli powers install <NAME_OR_PATH>` accepts a local path, but it changes your Kiro setup, so it has not been run for this repository.

`plugin.json` lists only paths inside `power/`: `./steering`, `./skills`, and a server command that does not depend on a path relative to the working directory. The Kiro documentation available here does not say which working directory a power's MCP server is started in, or whether relative arguments are resolved against the manifest. So the command is `node --input-type=module -e <launcher>`, where the launcher looks for `mcp/dist/server.js` and then `power/mcp/dist/server.js` in the working directory, and exits with `ossuary: start the server from the repository root or from power/` if neither exists.

These checks ran without installing anything (2026-11-23, `tests/smoke/server.smoke.test.ts` and `tests/unit/config.test.ts`):
- Every path in `plugin.json` is inside `power/` and exists, and `power/steering/` matches `.kiro/steering/` byte for byte.
- The manifest's command, started from the repository root and from `power/`, answers an MCP `initialize` as `ossuary` 0.1.0, and `tools/list` returns `ossuary_check_money_code`, `ossuary_run_poltergeist` and `ossuary_explain_rule`. Started anywhere else it exits with code 1 and the message above.

To try the install yourself, from the repository root:

1. `pnpm install` at the root, then `pnpm --dir power/mcp install --frozen-lockfile && pnpm --dir power/mcp build`.
2. CLI: `kiro-cli powers install ./power`. If it works, the command exits without an error, and the power should be named `ossuary`, the `name` in `plugin.json`. (Nobody has seen this command's output for this folder.) Then run `kiro-cli chat` in this repository and check `/mcp`: the `ossuary` server should be initialized with 3 tools.
3. IDE: if your version can install a power from a local folder, choose the `power/` folder. You should see a power named `ossuary` with the MCP server (3 tools), the 3 skills (`add-a-money-flow`, `money-code-review`, `poltergeist-test`) and the 4 steering files from `power/steering`. If the server fails to start with the launcher message above, Kiro starts it from a directory other than the repository root or `power/`; use the MCP config route instead.
4. Ask the agent to run `ossuary_explain_rule` with `{ "rule": "float-money" }`. It should quote the float rule from `.kiro/steering/money.md`.
5. To undo the CLI install: `kiro-cli powers uninstall ossuary`.

If the install rejects the folder, record the exact message. One possible cause is that your Kiro version expects a different manifest than `plugin.json`.

### In another project

Start the server with the project as its working directory (the MCP config route does this when the config lives in the project), or set `OSSUARY_WORKSPACE` to the project root. `ossuary_check_money_code` then checks that project's files by relative path, and `ossuary_explain_rule` works anywhere. `ossuary_run_poltergeist` runs this repository's `packages/core`: it finds the repository from the server file when the server is run from its own checkout, and otherwise answers `poltergeist_unavailable`. The steering rules are in `power/steering/`; copy them into the project's `.kiro/steering/` if you want Kiro to load them there.

## Tools

Every tool validates its input against a strict schema (unknown properties are rejected), returns JSON as text and as `structuredContent`, and reports failures as `{ "error": { "code", "message" } }` with `isError: true`. `ossuary_check_money_code` and `ossuary_explain_rule` only read: they never start a process, use the network or read outside the workspace root, and they are annotated read-only. `ossuary_run_poltergeist` starts one child process, `node <tsx cli> packages/core/src/poltergeist/cli.ts --seed S --events E --target T --json`, with a fixed argument list and no shell, in the Ossuary repository. The Ossuary CLI uses in-memory Postgres and no network, but the server executes whatever that file contains, so the tool is annotated `readOnlyHint: false`, `destructiveHint: true`, `idempotentHint: false`, `openWorldHint: true`, and should not be auto-approved.

### `ossuary_check_money_code`

Checks a file or a snippet against the six rules that can be spotted in text.

```json
{ "path": "packages/twin/src/index.ts" }
```

```json
{ "code": "let amount: number = 0;", "filename": "tip.ts" }
```

```json
{
  "source": { "kind": "snippet", "filename": "tip.ts" },
  "clean": false,
  "violations": [
    { "rule": "float-money", "line": 1, "excerpt": "let amount: number = 0;", "message": "…", "fix": "…" }
  ],
  "summary": { "total": 1, "byRule": { "float-money": 1 } },
  "note": "Heuristic, line-based check …"
}
```

| Rule id | Flags |
|---|---|
| `float-money` | money typed `number`, `parseFloat`, `toFixed`, `Math.round`, `Number(...)`, decimal literals next to money, money multiplied or divided by a plain number (`t.amount / 100`, `dollars * 100`; `100n` is fine); `real`, `float`, `double precision`, `numeric(p,s)` money columns |
| `mutable-balance` | any money column in a SQL `SET` list (`SET updated_at = now(), balance = balance - 5`), `obj.balance +=`, `obj.balance = obj.balance - x`, Drizzle `.set({ balance })`, Prisma `{ balance: { increment } }`, knex `.increment('balance', …)`, a stored balance column, `UPDATE`/`DELETE` on `entries` |
| `missing-idempotency-key` | money moved (`postTransaction`, inserts into entries, or `refund`/`payout`/`transfer`/`charge` with money named on the line) in a top-level function that never names an idempotency key in code |
| `unverified-webhook` | a webhook handler that reads the body and calls no verifier; a signature compared with `==`/`===`/`!=`/`!==`, including `headers['x-signature'] == expected`, `computeHmac(body) === header` and `mac.toString('hex') === provided` |
| `write-outside-transaction` | a second database write that is neither on a transaction handle (`tx.`) nor in a top-level function that opens a transaction |
| `refund-over-capture` | a refund written in a top-level function with no comparison against captured, remaining or refundable |

A webhook handler is code that reads a request body (`req.body`, `await req.json()`, …) in a file or path that says "webhook", or a POST/PUT/PATCH route (`app.post(…)`, `router.post(…)`, a Next.js `export async function POST`) that reads the body and either has a rail-like path (`hook`, `callback`, `notif`, `ipn`, `event`) or changes payment state (`markPaid(…)`, `status: 'captured'`, `postTransaction(…)`).

Evidence that clears a rule (an idempotency key, a refund cap, a verifier call, a transaction) counts only in code, not in strings or comments, and only in the same top-level statement as the finding, which for most files is the enclosing top-level function. A verifier called in setup code outside every handler, such as `const handle = await createWebhookHandler(db, cfg)`, covers the handlers in that file. Identifiers longer than 128 characters are never treated as money, and every check is linear in the input: the test suite checks 262,144-character inputs, including one of only capitals, in under 1 s.

Errors: `invalid_input` (bad or extra fields, both or neither of `path` and `code`, absolute paths, NUL bytes), `path_outside_workspace` (`..`, or a symlink that leads out), `not_found`, `not_a_file`, `unsupported_file_type` (only `.ts .tsx .mts .cts .js .jsx .mjs .cjs .sql`, for a path and for a snippet's `filename` alike, so `pay.py` is refused rather than read as TypeScript), `too_large` (files over 256 KiB, snippets over 262,144 characters).

**Limits.** The checker reads text, not types or data flow. It skips comments and keeps line numbers, but it does not follow imports, so a key passed in from another file looks missing, and a balance mutated through a helper looks clean. Its top-level statements come from brace depth, so unbalanced braces (a `{` in a regex, say) make the rest of the file one statement, which only makes it more lenient. Over this repository it flags 3 lines that are not bugs: two storm-planning calls in `packages/core/src/poltergeist/storm.ts` (`b.payout(request)`, whose key is inside `request`) and a ghost count named `total` in `apps/the-tontine/src/ui/StormStage.tsx`. A clean result is not proof of safety: write the property test and run the poltergeist too.

### `ossuary_run_poltergeist`

Runs `packages/core/src/poltergeist/cli.ts` with `node` and `tsx`, with a fixed argument list and a 120-second limit. The child is started in its own process group, and at the limit the whole group is killed, so the run that `tsx` starts as a grandchild does not keep going (on Windows, `taskkill /T /F`; this path has not been tested).

```json
{ "seed": 7, "events": 300, "target": "twin" }
```

`seed` is 0 to 4,294,967,295 (default 7), `events` 1 to 2,000 (default 300), `target` `ossuary` (default) or `twin`. The result holds the drift report unchanged, plus a summary:

```json
{
  "summary": { "target": "twin", "seed": 7, "events": 300, "asset": "USDC", "decimals": 6,
               "driftTotal": "9670059954", "driftGross": "20243542904",
               "lost": "14956801429", "conjured": "5286741475",
               "driftedAccounts": ["pot", "member:m0", "member:m1", "member:m2", "member:m3", "member:m4"],
               "drifted": true,
               "driftedFaults": ["duplicate-delivery", "out-of-order", "refund-before-capture", "double-tap",
                                 "crash-mid-step", "refund-races-payout", "late-after-refund"] },
  "report": { "schema": "ossuary/poltergeist-report", "version": 2, "…": "…" }
}
```

Amounts are integer minor units as strings. `driftGross` is money lost plus money conjured and is the number to check; `driftTotal` is the signed net, which cancels a payout sent twice (the pot short by what a member has too much) and can read `"0"` while money is wrong. `drifted` is true when any account is off, when either total is not zero, or when any fault drifted. Errors: `invalid_input`, `poltergeist_unavailable` (no Ossuary repository, no CLI or no `tsx`), `poltergeist_failed` (non-zero exit, or output that is not a version 1 or 2 report with per-account drift), `timeout`.

### `ossuary_explain_rule`

```json
{ "rule": "refund-over-capture" }
```

Returns `{ id, title, steeringFile, rule, bug, fix }`. `rule` is the steering bullet word for word (a test fails if the steering changes), `bug` is flagged by the checker and `fix` is clean.

## Workspace root

The server picks two directories once, at start-up, and prints both to stderr (`ossuary MCP server 0.1.0 ready; workspace …; poltergeist …`).

The workspace, the one directory `ossuary_check_money_code` may read:
1. `OSSUARY_WORKSPACE`, if it names a directory (relative values are resolved against the working directory);
2. else the nearest ancestor of the working directory that contains `.kiro/steering/money.md` or `packages/core/src/poltergeist/cli.ts`;
3. else the working directory itself.

The server file's own location is never used for the workspace, so a server started in another project checks that project. The server does not read MCP roots; the working directory the client starts it in is what counts.

The Ossuary repository, which `ossuary_run_poltergeist` runs from: `OSSUARY_WORKSPACE` if it is set (and it must contain `packages/core/src/poltergeist/cli.ts`), else the nearest ancestor of the working directory that contains that file, else the nearest ancestor of the server file. With none of these the tool answers `poltergeist_unavailable`.

Paths given to `ossuary_check_money_code` must be relative to the workspace. Each path is resolved, symlinks are followed, and the real path must be the root or under `root/`. A sibling such as `ossuary-evil/` does not count as inside `ossuary/`.

## Hook, headless agent and CI

- **`.kiro/hooks/summon-poltergeist.kiro.hook`**: a manual button. It asks the agent to call `ossuary_run_poltergeist` for `ossuary` and `twin` (seed 7, 300 events) and report the drift of each. If the tool is not available it falls back to `pnpm --filter core poltergeist … --json`.
- **`.kiro/agents/money-auditor.json`**: a read-only custom agent. It loads this MCP server, may use only `read`, `grep`, `glob`, `ossuary_check_money_code` and `ossuary_explain_rule`, all pre-approved so it runs with `--no-interactive`, and ends its report with `VERDICT: PASS` or `VERDICT: FAIL`. Run it locally with:

  ```bash
  git diff origin/main...HEAD > diff.patch
  kiro-cli chat --no-interactive --agent money-auditor "Audit diff.patch against the steering rules."
  ```

- **`.github/workflows/money-audit.yml`**: runs the money-auditor on pull requests that touch `packages/`, `apps/`, `power/` or `.kiro/`. Add a repository secret `KIRO_API_KEY` to enable it. Without the secret (forks, or before you add it) the job prints a notice that the audit was skipped and why, and passes. With it, the job builds the server, installs the Kiro CLI (pinned: the installer script must match a recorded SHA-256, it installs exactly 3.3.0, and the job fails if another version answers), audits the diff, writes the report to the job summary and fails unless the report's last non-empty line is exactly `VERDICT: PASS` and no other line mentions a verdict. A quoted `VERDICT: PASS` anywhere else in the report fails the job. The agent reads the pull request's diff, which is untrusted: a crafted diff can still steer the agent into a clean-looking report, so the audit is a review aid, not a security gate. It has not run on GitHub (no `KIRO_API_KEY` secret).
