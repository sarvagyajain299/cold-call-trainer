# Cold Call Trainer

Read `../PROJECT_CONTEXT.md` (in the folder above this app) first: full plan, what is built, what is left, gotchas, costs.

- App: Next.js 16. Run: `npm run dev` (port 3000). Tests: `npm test`.
- `main` is the bare-bones version (fresh start, 2026-12-21). Later features (cheat sheet, lessons, charts and more) are on the `live-cheat-sheet` branch, not on `main`.
- Plans: `../PROJECT_SCOPE_AND_FUTURE_PLANS.md` (feature phases) and `../WHITE_LABEL_BUSINESS_PLAN.md` (business model). Plans only: do not start building until the user says "start phase N".
- Install with `npm ci --ignore-scripts` (a plain install fails on better-sqlite3).

Rules:
1. Never print, log or commit API keys. They live in `.env.local`; env var names are fine to mention.
2. This Next.js version has breaking changes and Cache Components on. Read `node_modules/next/dist/docs/` before writing Next code.
3. Ask the user before installing any skill (global vs project-local). Copy files; never symlink.

The user wants short, step-by-step answers and to be told costs before spending credits. Use they/them.
