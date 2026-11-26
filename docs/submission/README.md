# Submission checklist

**Deadline:** submissions close **4 December 2026, 2:00 pm PT**, which is **5 December 2026, 03:30 IST**
(PST is UTC−8, so 22:00 UTC; IST is UTC+5:30). Aim to submit a day early.

Judging (Kiroween 2026 rules, equal weight, 10 points each): Potential Impact, Technological Implementation (how
thoroughly and skilfully Kiro is used), Design, Innovation/Idea, Presentation. Judges may judge on the text, images and
video alone and are not required to watch past 3 minutes.

`TODO(author): the field names below are the usual Devpost ones. Check them against the actual Kiroween 2026 form and add any extra questions it asks.`

| Devpost field | Source | Status |
|---|---|---|
| Project name | "Ossuary" (`README.md`, title) | Ready |
| Tagline / elevator pitch | `devpost-description.md`, "Tagline" | Draft |
| Category | Skeleton Crew | Ready |
| About the project: Inspiration, What it does, How we built it, Challenges, Accomplishments, What we learned, What's next | `devpost-description.md`, matching sections | Draft. "Inspiration" and "What we learned" need your own words (`TODO(author)`) |
| Built with | `devpost-description.md`, "Built with" | Draft |
| Thumbnail image | `docs/img/tontine-storm-desktop.png` or `docs/img/tontine-circle-desktop.png` | `TODO(author)`: check the form's required size and crop if needed |
| Image gallery | `docs/img/*.png` (8 screenshots taken in 1440x900 and 390x844 windows; the circle and jar shots are exactly that size, the storm shots are taller full-page or cropped captures) and `docs/img/storm-tontine.gif` | Ready |
| Video demo link (YouTube, public) | Record from `video-script.md` | `TODO(author)`: record, upload as Public, paste the link here and in `README.md` (the "Demo video: _todo_" line) |
| "Try it out" links | https://ossuary-the-tontine.vercel.app, https://ossuary-haunted-tip-jar.vercel.app | Ready, but redeploy first. On 2026-11-27 both live apps still ran commit `83cd4bd`: seed 7, 200 events gives 0.00 and a headline of 5,871.28 USDC (the signed net). The current `main` leads with the gross 11,434.22 USDC, as do `README.md` and `video-script.md` |
| Code repository URL | https://github.com/mokshupadhyay/ossuary | `TODO(author)`: make sure the repo is public. `LICENSE` (MIT) and `.kiro/` are tracked (`git ls-files .kiro \| wc -l` → 35 on 2026-11-22) |
| How Kiro was used | `docs/KIRO_USAGE.md`, summarised in `devpost-description.md`, "How we built it with Kiro" | Ready |
| Blog post (if the form asks for one) | `blog-post.md`, posted on dev.to | `TODO(author)`: post it, then paste the URL |
| Social post (if the form asks for one) | `social-post.md` | `TODO(author)`: post it, then paste the URL |
| Team members | — | `TODO(author)` |

## Before you press Submit

- [ ] Commit and push the current working tree, and let `ci.yml` run on it (`gh run list --repo mokshupadhyay/ossuary --limit 5`).
      The last green run is on `83cd4bd`; the five local commits after it have not been pushed or through CI.
- [ ] Both live apps redeployed from that commit and showing the numbers above.
- [ ] Video: Public, under 3:00, no music, no third-party logos (checklist in `video-script.md`).
- [ ] README "Demo video" line filled in.
- [ ] Every number pasted into Devpost still matches the repo (rerun the commands in the README's "How lean is the skeleton" table).
- [ ] The free-plan limit is stated (no `KIRO_API_KEY`, so `money-audit.yml` has not run on GitHub).

## Bonus prizes to tick on the form
- **Best Startup Project** ($10,000): confirm you are a founder. LinkedIn: https://www.linkedin.com/in/moksh-upadhyay-4b5a61257/ ·
  startup website: https://memind.in. Ossuary is a separate open-source project by the founder of MeMind; do not describe it as
  MeMind's product. Before submitting, list MeMind on the LinkedIn profile so the claim can be checked.
- **Bonus Blog Prize**: publish `blog-post.md` (edited in your own words) during the submission period and paste the URL.
- **Social Blitz**: post `social-post.md` (rewritten in your own words; it must start with `#KiroweenHackathon26`) and paste the URL.
- **Best Demo**: nothing to tick; every eligible submission is considered.
- Not eligible: Best Ghost of Kiroween Past (not registered for 2025), Best Student Project, Best Kiro Crew App (no Crew app).
