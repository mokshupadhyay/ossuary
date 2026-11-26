# Social posts (drafts)

Each variant must start with `#KiroweenHackathon26` as its very first characters. Rewrite in your own words before
posting; these are starting points. `TODO(author): pick one, edit it, add the Devpost or repo link, and post.`

## Variant A (the control group)

```
#KiroweenHackathon26 The most useful thing I built with Kiro this month was the bad version.

I asked Kiro CLI for a payments backend from one paragraph, in an empty folder, no rules. 185 lines, it worked. Then I built the same thing spec-first with steering, and threw one seeded fault storm at both.

Seed 7, 2,000 events: the quick one has 120,581 USDC in the wrong place. The spec'd one, 0.

Having the bad version to compare against changed how I write tests.

github.com/mokshupadhyay/ossuary
```

Facts behind it: `packages/twin/PRODUCED.md` (the run, the prompt, 185 lines); `pnpm poltergeist --seed 7 --events 2000 --target twin`
prints `Drift: 120581.698802 USDC (lost 88043.008732 + conjured 32538.690070; net 55504.318662)`, and `--target ossuary` prints
`Drift: 0.000000 USDC (lost 0.000000 + conjured 0.000000; net 0.000000)`. USDC here is testnet-only.

## Variant B (rules written once, used three ways)

```
#KiroweenHackathon26 What changed for me with Kiro: I wrote the money rules once, as steering files, and stopped repeating them.

"Amounts are integers. A balance is a sum of entries. Every payment has an idempotency key." The agent loads them every session, an MCP checker flags code that breaks them, and a review agent fails a diff that does.

Two apps later I never had to say "don't use floats for money" again.

github.com/mokshupadhyay/ossuary
```

Facts behind it: `.kiro/steering/money.md` and `idempotency.md` (`inclusion: always`); `power/mcp/src/rules.ts` quotes
each steering bullet; `.kiro/agents/money-auditor.json` loads the steering and ends with `VERDICT: PASS` or `FAIL`.
`TODO(author): only keep the last line if it matches your experience; the repo does not record every prompt you typed.`

## Length check

Variant A is 499 characters and variant B is 451, link and line breaks included (counted with `awk` over the code blocks, 2026-11-27).
`TODO(author): check the character limit of the platform you post to, and trim if needed.`
