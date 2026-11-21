---
inclusion: always
---
# Tech

- TypeScript (strict), Node 22+, pnpm workspaces (`packages/*`, `apps/*`). `power/mcp` has its own pnpm workspace and lockfile.
- Postgres through Drizzle ORM; migrations are SQL files in `packages/core/src/migrations`, generated with drizzle-kit.
  Core takes any Drizzle Postgres handle by injection: PGlite (in-process Postgres) in tests and in the browser,
  or a Neon serverless Pool via `createDb`.
- Both apps are static Vite + React sites. Postgres runs in the browser (PGlite); nothing calls a server.
  Each app has a `vercel.json` for a static deploy.
- Tests: Vitest + fast-check (property-based) for core, the apps and the power; Playwright e2e for the apps.
- The poltergeist engine (`packages/core/src/poltergeist`) runs seeded fault storms against Ossuary or the Vibe Pay twin
  (`packages/twin`, generated and never hand-edited) and measures drift. CLI: `pnpm poltergeist`.
- No Stripe, no real bank APIs, no currency conversion.
