<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

# Geolarium

Bilingual (PT-BR first, EN) geography game: The Climb (Escalada), the main mode, with five questions a day where rare answers fly higher; two more daily challenges, by location and flag; and a personal atlas that tracks what the player has mastered and brings back what they miss (Leitner spaced repetition). Standalone product with its own repo, Vercel project and domain; the portfolio (jplira.dev) only links to it.

## Conventions
- Code, comments, commits and PRs in English; UI copy in PT and EN, always updated together.
- Static site. Progress lives in localStorage; optional sign-in and sync use Supabase (`supabase/`). The daily challenge's answer lives in the Go service in `server/` (see its README); without `NEXT_PUBLIC_DAILY_API_URL` the browser derives the daily itself. The daily climb has no secret: the browser draws its questions (`src/engine/path-daily.ts`), and `server/internal/daily/testdata/climb-days.json` holds the days any other implementation must match, the service's (`server/internal/daily/draw.go`) included. A signed-in player's climb is also kept by the service, which confirms each answer behind the game (`src/lib/climb-server.ts`, one sender for all pages, with none of the questions; rules in `src/engine/path-sync.ts`). The game never waits for it, but for today and yesterday the service's climb wins over the browser's, and only the service writes it in the account's history.
- XP, discovered countries and titles are derived from two saves read together (`src/lib/standing.ts`): the event log and the days of the climb. A right answer in the climb of the day discovers its country as soon as it is given and pays XP by its band, and finishing pays a little more; it leaves no event and moves no card. The free climb gives neither.
- `src/engine/` is pure TypeScript with no React or DOM: every rule of the game goes there, with a Vitest test next to it.
- `src/data/countries.json`, `src/data/distances.json`, `src/data/rarity.json` and the data of the service (`server/internal/geo/*.json`) are generated: change `scripts/build-geo-data.mts` and run `npm run data`, never edit them by hand. CI fails if they are stale.
- `rarity.json` and the populations in `countries.json` come from `scripts/rarity-sources.json` (collected by `node scripts/fetch-rarity.mts`, which uses the network) and the rarity also from the hand corrections in `scripts/rarity-corrections.mts`.
- The highest and lowest points and the countries with three or more official languages come from `scripts/relief-sources.json`, collected by `node scripts/fetch-relief.mts <folder>` from a clone of the CIA World Factbook. Its corrections by hand are in that script: a mountain on the scale of The Climb (`src/engine/peaks.ts`) has the same height in the questions.
- Changing the questions of The Climb (`src/engine/prompts.ts`, the data behind it) moves the draw of most days. Each day takes five lists of at least `RETURN_DAYS` questions, one question of each: a kind that large has its own list, and the smaller ones share one. Relief (`higher`) is drawn from the list of area (`larger`), so a round never has both, and the questions on one fact each are all of the kind `trait`. Today there are exactly five, so every list comes every day; a shared list left too short would be out of the draw. On a day whose five questions have no perfect climb, one of them gives its place to another of its list. A comparison of area or population whose next country up or down is less than `MIN_GAP` away, or one of relief whose next country up is at most `MIN_RISE_M` higher, is built but marked `undrawn`: no draw takes it, and a round that already has it can still be played. The service freezes the questions of a day on its first use, so a day already begun by a signed-in player stays as it was.
- Hand-written guess nicknames go in `src/data/aliases.ts`, and the articles of country names ("o Brasil", "the Netherlands") in `src/data/articles.ts`.
- `src/climb/` is the 3D scene of The Climb (Escalada), in WebGL2 with no library. It knows no rule: `PathMode.tsx` tells it what to show (`SceneState`) and hears when a flight ends. `FlatClimb.tsx` takes its place where the browser can't draw it or draws it on the processor. Both fly to the rhythm of `flight.ts`, which has no DOM nor WebGL: how long a climb takes, when each peak is reached and its flag goes up, the landing on Everest. The camera of each arrival, and of the end, is in `shots.ts`. The rest of the mode goes by `path`, in the code and in the save of its free round (`geolarium:path`); the daily ones are in `geolarium:climb-daily`.
- UI copy lives in `src/content.ts` (PT and EN side by side). Routes: `/`, `/quente-frio`, `/bandeira`, `/escalada`, `/escalada/livre` and `/en`, `/en/hot-cold`, `/en/flag`, `/en/climb`, `/en/climb/free`, each locale with its own root layout.
- `public/flags/` is copied from flag-icons by `npm run flags` (runs before dev and build) and is not committed.
- Game screens read the date and localStorage, so they render only in the browser (`use(browser())` inside `<Suspense>`).
- A climb this version can't read, of the day or free, saved here or held by the service, is taken for one that a newer version went on with: the game asks for a reload instead of writing over it. So a question once asked must stay known to `buildPrompts`, drawn or not.
- Daily challenge days turn over at midnight America/Sao_Paulo (`src/engine/daily.ts`).
- Visual identity is the game's own, not the portfolio's.
- Styling is Tailwind only. `src/app/globals.css` holds the colour tokens, the `@theme`, the `dark` variant and the base layer; class lists shared by several components live in `src/ui/styles.ts` and `src/globe/styles.ts`. No new plain CSS classes.

## Before finishing
Run `npm run typecheck`, `npm run lint`, `npm test` and `npm run build`. If you touched `server/`, also `go vet ./... && go test ./...` there, and `npx supabase test db` for migrations. If you touched the daily challenge on either side, also `npm run test:e2e` (see `e2e/README.md`).
