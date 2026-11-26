# Demo video script (draft, target 2:40, hard limit under 2:45)

Voice-over only. No music, no third-party logos or trademarks on screen. Record in desktop Chrome at 1440x900, the
browser the apps' Playwright tests run in. Everything shown runs on the **live apps** with **seed 7, 200 events**.
The labels and numbers below are what the production build of the current `main` shows (checked on 2026-11-27 with
Playwright at 1440x900), and the live apps show the same after the push of `f9c93c7` and the Vercel redeploy (checked
on 2026-11-27: Tontine 11,434.22 USDC, Tip Jar status line `Storm finished: drift 0.00 USDC on Ossuary, 11,434.22 USDC on Vibe Pay`).

Before recording:
- Open both live apps once and click **Reset demo** (Tontine) and **Reset jar** (Tip Jar), so each starts from its seeded state.
- Hide the bookmarks bar, browser extensions and the OS dock or taskbar, so no third-party logos are on screen.
- Have the repo open in Kiro with `.kiro/` expanded, and a terminal in the repo root.
- For shot 7, register the power's MCP server once: `pnpm --dir power/mcp install --frozen-lockfile && pnpm --dir power/mcp build`,
  then `kiro-cli mcp add --name ossuary --scope workspace --command node --args power/mcp/dist/server.js`
  (`power/README.md`). `TODO(author): do a dry run of shot 7 and check the reply matches what is described.`

Times are from the start of the video. The voice-over for each shot is about 2.5 words per second.

| # | Time | Screen | On-screen action | Voice-over |
|---|---|---|---|---|
| 1 | 0:00–0:14 | The Tontine, top of page | Page loads on https://ossuary-the-tontine.vercel.app. The Midnight Circle, five candles, pot 150.00 USDC. | "Payment code breaks in ways a demo never shows. A webhook arrives twice. Someone double-taps Pay. A refund lands before the payment. The server crashes halfway." |
| 2 | 0:14–0:30 | The Tontine, circle | Hover Mateo (Late), then Nkechi (Owes). Click **Record 50.00 USDC** on Mateo. | "This is Ossuary, a Kiro skeleton for money code, for anyone building payments with an AI agent. This app is a savings circle built on it. Every payment arrives as a signed webhook and lands in a double-entry ledger. A balance is always a sum of entries." |
| 3 | 0:30–0:58 | The Tontine, Summon the Poltergeist | Scroll to **Summon the Poltergeist**. Point at Seed `7` and Events `200`. Click **Summon the Poltergeist**. Ghosts cross both lanes (about 12 to 14 s). | "Now the poltergeist. One seeded storm: duplicate webhooks, replays, out-of-order events, double-taps, crashes. The same storm hits two systems in this browser tab. Left, Ossuary. Right, Vibe Pay, which a coding agent wrote from a one-paragraph prompt." |
| 4 | 0:58–1:16 | The Tontine, results | Scroll to the two gauges. Hold on **0.00 USDC** and **11,434.22 USDC**. Point at the summary line above the gauges (lost 8,652.75 USDC + conjured 2,781.47 USDC; net 5,871.28 USDC), at "Members paid twice 4", then at the Concurrent double-tap row (lost 2,487.332129, conjured 2,487.332129). | "Seventy-three ghosts. Ossuary buried all of them: drift zero. Vibe Pay let fifty through: eleven thousand four hundred thirty-four USDC lost or conjured. Four members were paid twice. The double-tap row nets to zero, so we count lost and conjured separately." |
| 5 | 1:16–1:38 | Haunted Tip Jar | Open https://ossuary-haunted-tip-jar.vercel.app. Show the stream goal (31.25 of 100 USDC). Click **Summon the Poltergeist** in the top bar, then the **Summon the Poltergeist 👻** button. Hold on the status line: `Storm finished: drift 0.00 USDC on Ossuary, 11,434.22 USDC on Vibe Pay (seed 7, 200 events).` | "A second app on the same skeleton: a tip jar for streamers, with refunds and chargebacks. It was built through the Ossuary power. Same seed, same storm, same answer: zero on Ossuary, eleven thousand four hundred thirty-four on Vibe Pay." |
| 6 | 1:38–2:04 | Kiro, the `.kiro/` folder | Expand in turn: `specs/` (six folders, open `ledger-core/requirements.md` for 2 s), `steering/money.md`, `hooks/` (four files), `agents/money-auditor.json`. Then `power/plugin.json`. | "Here is how Kiro built it. Six specs, sixty-six requirements, every task done. Steering that always loads the money rules: integers only, no balances changed in place, an idempotency key on every payment. Four hooks, a read-only money-auditor agent, and a power that packs the rules, three skills and an MCP server." |
| 7 | 2:04–2:24 | Kiro chat | Paste into chat: `Check this with ossuary_check_money_code: const fee = amount * 0.05; await db.query('UPDATE jars SET balance = balance + $1', [amount - fee]);`. The reply lists `float-money` and `mutable-balance`, each with its line and fix. Pasted as one line, both are on line 1. | "The power checks money code while you write it. Float math on an amount, and a balance updated in place. Both flagged, each with the line and the fix." |
| 8 | 2:24–2:40 | End card: plain text on a dark background | Three lines, then the repo link: `github.com/mokshupadhyay/ossuary` | "Three claims, each with a test behind it. The ledger always sums to zero. One effect per idempotency key. And under the poltergeist, Ossuary never drifts. It's all in the repo." |

Spoken words: 303, which is about 2:01 at 2.5 words per second and leaves room for pauses and the 12-second storm. Time
the full read once before recording. `TODO(author): record, then write the real length here: __:__.`

End card text (shot 8):

```
The ledger always sums to zero.
One effect per idempotency key.
Under the poltergeist, Ossuary never drifts.

github.com/mokshupadhyay/ossuary
```

Each claim maps to a property test in the README's "Correctness properties" table: `entrySum.property.ts`,
`idempotency.property.ts` and `ossuaryZeroDrift.property.ts`.

## If something goes wrong while recording

- The storm takes longer than expected: keep talking over shot 3. The result appears once the replay ends (12.1 s and
  12.6 s in two local recordings on 2026-11-22; 13.6 s from the click in one scripted run on 2026-11-27).
- The numbers differ from 11,434.22: check that Seed is `7` and Events is `200`, and that the live app is on the
  current commit (a headline of 5,871.28 means an old deploy, `83cd4bd` or earlier). The command-line run uses a different
  generator setting and gives other numbers (README, "Try it in 60 seconds").
- Shot 7's reply differs: cut to the tool's JSON output. Called directly over MCP on 2026-11-22, this two-line snippet
  gave `float-money` on line 1 (`* 0.05`) and `mutable-balance` on line 2 (the `UPDATE`).

## Checklist before uploading

- [ ] Length under 3:00 (the target is under 2:45). Judges are not required to watch past 3 minutes.
- [ ] Uploaded to YouTube and set to **Public** (not Unlisted, not Private). Link pasted into Devpost.
- [ ] No music, and no copyrighted audio or video.
- [ ] No third-party logos or trademarks visible: browser chrome tidy, no dock or taskbar icons, no extension icons.
- [ ] The project runs end to end on screen: both live apps, seed 7, both drift numbers readable.
- [ ] The pitch says the problem, who it is for and why it matters (shots 1 and 2).
- [ ] `.kiro/` and the power's check are on screen (shots 6 and 7).
- [ ] The end card shows the three claims and the repo link.
- [ ] Captions checked (YouTube auto-captions, numbers corrected by hand). `TODO(author)`
