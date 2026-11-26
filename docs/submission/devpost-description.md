# Ossuary: poltergeist-proof money (Devpost description, draft)

Draft for the author to edit. Every number below can be reproduced with the command or file next to it, or in
[`docs/KIRO_USAGE.md`](../KIRO_USAGE.md). Items the author must supply are marked `TODO(author)`.

**Tagline (one line):** A Kiro skeleton for payment code that keeps every cent in place when webhooks arrive twice,
users double-tap, requests retry and processes crash.

**Category:** Skeleton Crew.

**Links:** repo https://github.com/mokshupadhyay/ossuary · The Tontine https://ossuary-the-tontine.vercel.app ·
Haunted Tip Jar https://ossuary-haunted-tip-jar.vercel.app · video `TODO(author): YouTube link`

---

## Inspiration

Payment bugs rarely show up in a demo. They show up when a provider delivers the same webhook twice, a user taps "Pay"
twice, a refund arrives before the capture it refunds, or the process dies between two writes. Each of those is normal
behaviour for a real payment rail, and code written quickly, by a person or by an AI agent, tends to handle the happy path only.

We wanted to see the gap with numbers. So we asked a coding agent for a small payments backend from a one-paragraph
prompt (that became the **Vibe Pay** twin, 185 lines, never edited: `packages/twin/PRODUCED.md`), built a skeleton that
does the same job with a ledger, idempotency keys, signed webhooks and an outbox, and threw the same seeded fault storm at both.

`TODO(author): one or two sentences of your own on why you picked this problem (for example a payment bug you have seen).`

## What it does

Ossuary is a skeleton template for money code. It has three parts:

- **`packages/core`, the skeleton**: a double-entry ledger where a balance is always a sum of entries, idempotency keys
  claimed in the same transaction as the ledger write, signed webhooks with a replay window and inbox dedupe, and a
  transactional outbox. 1,940 lines of TypeScript plus 100 lines of SQL migrations (commands in the README's
  "How lean is the skeleton" table).
- **The poltergeist**, a seeded fault storm and drift meter in the same package. It generates duplicate deliveries,
  replayed timestamps, out-of-order events, refunds before captures, concurrent double-taps, crashes between steps,
  refunds racing payouts and late deliveries after refunds. It then compares each system's balances with what they
  should be. The same seed always gives the same storm and the same report (a property test checks this).
- **A Kiro power** (`power/`) that carries the money rules into other projects: the steering files, 3 skills and an MCP
  server with `ossuary_check_money_code`, `ossuary_run_poltergeist` and `ossuary_explain_rule`.

Two different apps are built on the same skeleton, to show it is reusable:

- **The Tontine**: a savings circle. Members pay in each round and one member takes the pot. Contributions arrive as
  signed webhooks; payouts carry the round's idempotency key.
- **Haunted Tip Jar**: tips for streamers, with refunds, chargebacks, a refund cap and an overlay page fed from the
  outbox. It was built *through* the power, as a second project would be.

Both are static sites. Postgres runs in the browser tab (PGlite), so a judge can open the link and run the storm with
nothing to install. With seed 7 and 200 events, both apps show **Ossuary drift 0.00 USDC** and **Vibe Pay drift
11,434.22 USDC**: the gross figure, money lost (8,652.746803) plus money conjured (2,781.470452), with the signed net
(5,871.276351) beside it; 4 members were paid twice. Checked on the local production builds on 2026-11-27. The live apps
still run commit `83cd4bd`, which leads with the net 5,871.28 USDC, until `main` is pushed and Vercel redeploys.

### Potential impact

Any team that takes payments has to solve the same handful of failure modes, and AI agents now write a lot of that code.
Ossuary gives them the patterns, tests that prove them, and a tool (the power's MCP checker) that flags the common
mistakes as code is written. The poltergeist turns "is our payment code safe?" into one number a reviewer can check.
`TODO(author): name who you would hand this to first, for example a small fintech team or a hackathon team adding payments.`

### Innovation

- **The drift meter shows the damage, as a number.** At seed 7 and 2,000 events the twin lets 526 of 728 ghosts through and drifts
  120,581.698802 USDC gross (88,043.008732 lost plus 32,538.690070 conjured; net 55,504.318662), while Ossuary blocks all 728 (`pnpm poltergeist --seed 7 --events 2000 --target twin`, then `--target ossuary`).
- **Every report names the fault that caused the drift.** Each ghost is mapped to a fault in a catalog, and the
  report replays one drifted ghost on its own as a counterexample (`Counterexample: isolated u0001 …` in the CLI output). A property test checks that every blocked ghost maps to a catalog fault.
- **The rules go into the editor with the code.** The same rules live in steering, in the power's checker and in the
  `money-auditor` agent, so they apply while code is written, not only in review.

### Design

- The Tontine uses candles around a coffin that holds the pot. A late member's candle burns low. The storm sends ghosts
  across two lanes: Ossuary's ghosts are buried, Vibe Pay's get through and its gauge climbs.
- The fault table lists money lost and money conjured separately. A double-tap that takes money from the pot and pays it
  to a member nets to zero, and a single net figure would read "0.00" for a row that drifted 8 out of 8 times.
- Both apps work at 390 px wide, keep visible focus rings, and show a still picture of the storm under
  `prefers-reduced-motion`, with the result announced in a polite live region. Playwright tests check the 390 px layout
  and the reduced-motion storm in both apps, and the focus rings in the tip jar (`apps/*/e2e/`).

## How we built it with Kiro

Details and the command behind each number: [`docs/KIRO_USAGE.md`](../KIRO_USAGE.md).

- **Specs** ([Spec-driven development vs vibe coding](../KIRO_USAGE.md#spec-driven-development-vs-vibe-coding)): six specs
  in `.kiro/specs`, 66 requirements and 181 tasks, all ticked. The first, `ledger-core`, was generated, revised and run in
  the Kiro IDE (44 task executions in its `tasks.meta.json`). The later ones ran in Kiro CLI headless sessions.
- **Steering** ([Steering](../KIRO_USAGE.md#steering)): six files. Four are always included (money, idempotency, product,
  tech), and two apply by file match (ledger, webhooks).
- **Hooks** ([Agent hooks](../KIRO_USAGE.md#agent-hooks)): four IDE hooks. A money check on save, tests after each task,
  a webhook-handler check, and a "Summon the poltergeist" button.
- **Custom agent** ([Custom agent](../KIRO_USAGE.md#custom-agent)): `money-auditor`, a read-only reviewer that ends with
  `VERDICT: PASS` or `VERDICT: FAIL`.
- **MCP and the power** ([MCP](../KIRO_USAGE.md#mcp), [The Kiro power](../KIRO_USAGE.md#the-kiro-power)): 3 tools and 285 tests.
  Both app sessions called the server while building.
- **Property-based testing** ([Property-based testing](../KIRO_USAGE.md#property-based-testing)): 13 fast-check properties
  in core. Each one was run against a deliberate break and failed ([`docs/MUTATION_EVIDENCE.md`](../MUTATION_EVIDENCE.md)).
- **Vibe coding, on purpose:** the Vibe Pay twin came from one headless `kiro-cli chat` run in an empty directory, with
  no steering and no power. It is the control group.

**Free-plan limits, stated plainly.** The project was built on Kiro's free plan. Kiro API keys need a paid plan, so the
`money-audit.yml` workflow, which would run `money-auditor` on every pull request, skips itself when there is no
`KIRO_API_KEY` secret and has never run on GitHub. The agent was run locally instead. The main CI workflow (`ci.yml`) has
passed on GitHub five times, most recently on commit `83cd4bd`.

## Challenges we ran into

- **The vibe-coded twin was safer than we expected.** We expected float maths and torn transactions. The agent used
  Postgres `numeric` and made every write one atomic SQL statement. Its drift comes from other gaps: no signature check,
  no idempotency key on payouts, refunds that remove the whole capture, and early refunds answered `409` and never
  retried. We recorded that in `packages/twin/PRODUCED.md` and left the code as generated.
- **A net figure hid real drift.** See Design: the double-tap row nets to zero. The fix shows lost and conjured
  separately. A component test (`apps/the-tontine/tests/component/faultTable.test.tsx`) failed 3 of 3 before the fix.
- **Proving the tests can fail.** A property that never fails proves little. We broke the code on purpose for each core
  property and recorded each failure. Some breaks did not fail, by design. For example, dropping only the inbox dedupe is
  still caught by three other defences, and the zero-drift property's header explains that.
- **Postgres in a browser tab.** Running PGlite in the browser keeps the demo free of servers. PGlite logs one harmless
  `ErrnoError` when it opens its IndexedDB store, and the e2e tests ignore exactly that error.

## Accomplishments we're proud of

- 0 drift for Ossuary under every storm the property test tries (any seed, up to 2,000 events).
- Two different apps on one skeleton, and neither imports anything but `@ossuary/core` and `@ossuary/core/poltergeist`.
- Tests: 367 in core (plus 6 that need a real Postgres), 125 in The Tontine, 111 in Haunted Tip Jar, 285 in the power, plus Playwright end-to-end runs for both apps (10 for The Tontine, 4 for the Tip Jar, in Chromium).

## What we learned

`TODO(author): in your own words. Suggestions to pick from: writing the requirements first made the fault catalog
possible; steering that always loads stopped float money from appearing at all; a mutation check found tests that passed for the wrong reason.`

## What's next

- Run the storm on the app's own accounts instead of storm-scoped ones (designed but deferred: `docs/polish-followups.md`).
- Confirm the "install power from a folder" route once Kiro CLI can validate a power (`power/README.md`).
- Turn on the `money-audit.yml` pull-request audit when a Kiro API key is available.
- A real testnet rail: USDC on Base Sepolia. The project is testnet-only by rule (`.kiro/steering/money.md`).

## Built with

TypeScript, Node 22, pnpm workspaces, Postgres (PGlite in the browser and in tests; Neon through `createDb`), Drizzle ORM,
Vite, React, Vitest, fast-check, Playwright, Model Context Protocol (TypeScript SDK), Kiro IDE, Kiro CLI, Vercel.
