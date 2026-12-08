@AGENTS.md

# Geolarium

Bilingual (PT-BR first, EN) geography game: daily challenges by location and flag, plus a personal atlas that tracks what the player has mastered and brings back what they miss (Leitner spaced repetition). Standalone product with its own repo, Vercel project and domain; the portfolio (jplira.dev) only links to it.

## Conventions
- Code, comments, commits and PRs in English; UI copy in PT and EN, always updated together.
- Static site, no backend until phase 4. Progress lives in localStorage.
- `src/engine/` is pure TypeScript with no React or DOM: every rule of the game goes there, with a Vitest test next to it.
- `src/data/countries.json` and `src/data/distances.json` are generated: change `scripts/build-geo-data.mts` and run `npm run data`, never edit them by hand. CI fails if they are stale.
- Hand-written guess nicknames go in `src/data/aliases.ts`.
- Daily challenge days turn over at midnight America/Sao_Paulo (`src/engine/daily.ts`).
- Visual identity is the game's own, not the portfolio's.

## Before finishing
Run `npm run typecheck`, `npm run lint`, `npm test` and `npm run build`.
