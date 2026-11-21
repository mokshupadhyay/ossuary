# Session instructions: submission polish (what judges see first)

Work only inside this repository. Follow `.kiro/steering`. Do not commit. Do not change behaviour of `src` code. Report every file
you changed and anything you could not do. Everything you write must be checkable against the repo or the live apps; no hype,
no claims you cannot back with a command, a file or a number.

## What the judges score (Kiroween 2026 official rules, equal weight, 10 points each)
Potential Impact, Technological Implementation (how thoroughly and skillfully Kiro is used), Design, Innovation/Idea, Presentation
(video clearly shows the project working end to end, pitch says what problem, for whom, why it matters).
Judges are NOT required to run the project or watch past 3 minutes; they may judge on text, images and video alone.
Skeleton Crew definition: "a skeleton code template lean enough to be clear but flexible enough to support various use cases;
show versatility with two distinct applications". Live apps: https://ossuary-the-tontine.vercel.app and
https://ossuary-haunted-tip-jar.vercel.app (seed 7, 200 events: Ossuary drift 0.00 USDC, Vibe Pay 5,871.28 USDC).

## 1. README visuals (the README has no images today)
Capture clean screenshots with Playwright (already installed) from the LOCAL production builds (`vite preview`), at 1440x900 and
at 390x844: Tontine circle, Tontine after the storm (both drift meters), Tip Jar jar view, Tip Jar storm result. Save as
optimised PNGs under `docs/img/` (each under 300 KB). If `ffmpeg` exists, also make one short looping GIF or MP4 of the storm
(under 3 MB); if not, say so and skip it. Add them near the top of `README.md` with alt text. Keep the existing sections.

## 2. README judges' path
Add a short "Try it in 60 seconds" section near the top: the two live links, what to click (Summon the Poltergeist, seed 7), what
they should see (the two drift numbers above), and the one command to run the CLI. Add a "How lean is the skeleton" table with
numbers MEASURED by commands in this repo (lines of non-test source in `packages/core/src` excluding `poltergeist`, the engine's
lines, lines in each app's `src`, number of tests) and the command used for each. Do not round up.

## 3. Draft submission texts in `docs/submission/`
Write these as plain, specific drafts for the author to edit; mark anything the author must supply as `TODO(author)`.
- `devpost-description.md`: Inspiration, What it does, How it was built with Kiro (short, point to docs/KIRO_USAGE.md sections),
  Challenges, What is next. Map clearly to impact, innovation, design. State honestly the free-plan limits (no CI audit key).
- `video-script.md`: a script UNDER 2 minutes 45 seconds with a timed shot list (second marks), exact on-screen actions on the
  LIVE apps with seed 7, voice-over text, and a shot of `.kiro/` (specs, hooks, steering, agent, power) and the power checking
  money code. Voice-over only: NO music, no third-party logos or trademarks. Show it running in the browser it was built for.
  End with the three claims and the repo link. Include a checklist (YouTube public, under 3:00, no copyrighted material).
- `blog-post.md`: a first-person-neutral blog draft for a third-party platform (dev.to). It must say it is written as part of the
  Kiroween 2026 hackathon. Focus on one real insight from the build (for example what property tests plus a mutation check
  caught, or what the poltergeist exposed in a vibe-coded twin) with real numbers from the repo.
- `social-post.md`: a post that STARTS with `#KiroweenHackathon26` as its first characters, one genuine thing about how Kiro
  changed the approach to development, in a plain human voice (the Kiro team scores original thoughts against AI-sounding text).
  Give two short variants; no emojis spam, no buzzwords.
Add a `docs/submission/README.md` checklist of every Devpost field and which file supplies it, and the dates (submission closes
4 Dec 2026 2:00 pm PT = 5 Dec 03:30 IST).

## Final
Run `pnpm --filter core test` and each app's tests and builds to confirm nothing broke; report counts.
