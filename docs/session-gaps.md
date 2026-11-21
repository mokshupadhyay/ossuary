# Session instructions: close the review gaps

Work only inside this repository. Follow `.kiro/steering`. Do not commit. Verify each item and report evidence. Do not weaken
any money rule; items 1 and 2 correct descriptions and add evidence, they do not change behaviour.

## 1. Bring the steering files in line with the code
`.kiro/steering/tech.md` still describes Next.js, Neon and Vercel, and `product.md` names tools that do not exist. Judges read
`.kiro/steering`, so wrong steering reads as sloppy. Read the code and rewrite only what is stale so it describes what is
really there: pnpm workspace, TypeScript, Drizzle on Postgres, PGlite in the browser for both apps, Vite + React apps, the
poltergeist engine and the Vibe Pay twin, the Ossuary power with its MCP server (name the three real tools), Vitest,
fast-check, Playwright. Keep every money, ledger, idempotency and webhook rule exactly as it is. Check every statement you
write against a file (cite the path in your report). Remove any claim you cannot verify.

## 2. Mutation evidence for every property
The write-up says the mutation checks for the six `ledger-core` properties are "not recorded". Re-run them and record them.
For each property test under `packages/core/tests/property/` (ledger-core: entry sum, idempotency, refund cap, atomicity,
and the other two you find; also the property tests of webhooks-outbox and poltergeist-engine that lack a recorded break):
back up the file under test, apply one small deliberate break, run only that property, capture the failing test name and its
shortest failure message, restore the file with the backup, and confirm with `git diff --quiet -- packages/core/src` and
`cmp` that the source is byte-identical again. Never leave a break in place, even for a moment longer than the run.
Write `docs/MUTATION_EVIDENCE.md`: one row per property with the file, the break (one sentence plus the changed line), the
command, the failing assertion text, and the date. Use one table for all properties so a reviewer can scan it.

## 3. The "install power from folder" route
Try to verify, without changing anything in `~/.kiro` or the user's Kiro settings, whether the power can be installed in the
Kiro IDE from a folder. Look at what `kiro-cli` offers (help output, a validate or lint command for plugins). If a
non-destructive validation exists, run it against `power/` and record the result. If none exists, say so, keep the existing
limitation in the docs, and add the exact manual steps for a person to try (and what they should see).

## 4. Keep the write-up honest and current
Re-measure the test counts with commands (core, power, both apps) and update `docs/KIRO_USAGE.md` and the README so the numbers
match what the commands print today. Link `docs/MUTATION_EVIDENCE.md` from both. Check GitHub with
`gh run list --repo mokshupadhyay/ossuary --limit 5` and state exactly what the CI runs show (do not claim a pass that is not
there; if the Playwright job is still running, say so and its commit). Remove the "CI has never run on GitHub" limit only if the
list proves it ran.

## Final
Run `pnpm --filter core test`, each app's tests, type checks and builds, and the power's tests. Report counts, every file
you changed, and anything you could not do.
