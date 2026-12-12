@AGENTS.md

# Geolarium

Bilingual (PT-BR first, EN) geography game: daily challenges by location and flag, plus a personal atlas that tracks what the player has mastered and brings back what they miss (Leitner spaced repetition). Standalone product with its own repo, Vercel project and domain; the portfolio (jplira.dev) only links to it.

## Conventions
- Code, comments, commits and PRs in English; UI copy in PT and EN, always updated together.
- Static site, no backend until phase 4. Progress lives in localStorage.
- `src/engine/` is pure TypeScript with no React or DOM: every rule of the game goes there, with a Vitest test next to it.
- `src/data/countries.json` and `src/data/distances.json` are generated: change `scripts/build-geo-data.mts` and run `npm run data`, never edit them by hand. CI fails if they are stale.
- Hand-written guess nicknames go in `src/data/aliases.ts`.
- UI copy lives in `src/content.ts` (PT and EN side by side). Routes: `/`, `/quente-frio`, `/bandeira` and `/en`, `/en/hot-cold`, `/en/flag`, each locale with its own root layout.
- `public/flags/` is copied from flag-icons by `npm run flags` (runs before dev and build) and is not committed.
- Game screens read the date and localStorage, so they render only in the browser (`use(browser())` inside `<Suspense>`).
- Daily challenge days turn over at midnight America/Sao_Paulo (`src/engine/daily.ts`).
- Visual identity is the game's own, not the portfolio's.
- Styling is Tailwind only. `src/app/globals.css` holds the colour tokens, the `@theme`, the `dark` variant and the base layer; class lists shared by several components live in `src/ui/styles.ts` and `src/globe/styles.ts`. No new plain CSS classes.

## Before finishing
Run `npm run typecheck`, `npm run lint`, `npm test` and `npm run build`.
