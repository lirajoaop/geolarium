# Supabase

Optional sign-in (6-digit email code) and sync of the progress and the profile. The game works without it: with no
`NEXT_PUBLIC_SUPABASE_*` variables there is no account and the Supabase client is never loaded.

- `migrations/`: tables `progress_events` and `daily_rounds`, row-level security, the row quota
  and `push_progress`, the function a sync pushes through; `delete_account`, which erases the
  caller's own account (LGPD) and, by `on delete cascade`, their rows.
  `account_exists` tells a device whether the account it last synced with was erased, so it keeps
  the progress that account's server copy no longer holds.
- `pull_progress` reads what the server stored since a cursor, ten minutes of overlap included, so a
  row committed out of order is never skipped; its `total` lets a device notice it missed something
  and read everything again (`../src/engine/sync.ts`).
- `player_profiles` holds one profile per account (nickname, gender of the titles, title in use),
  replaced whole through `push_profile`: the last write to arrive wins. It is read by `pull_progress`,
  along with the progress, so it adds no request to a sync; on a database without this migration that
  read has no `profile`, and the game keeps the profile on the device (`../src/engine/profile.ts`).
- `migrations/` also hold the daily challenge tables (`daily_answers`, `daily_plays`) and the
  `daily_server` role, used only by the Go service in `../server`; players cannot read them.
- `daily_climb_days` and `daily_climbs` do the same for the daily climb: the five questions of each day, frozen,
  and the climb of each signed-in player. A finished one also goes to `daily_rounds`, with `path` as its mode: the
  service puts it there, and the game only once the service takes no more answers of that day.
- `pull_progress` gives the climbs under a key of their own, `climbs`, with a count of their own, so a version of
  the game that does not know them reads what it always did. A device that finds no such key keeps its climbs until
  the migration is there (`../src/engine/path-sync.ts`).
- `groups` and `group_members` hold the groups of friends of the ranking. Only the Go service reaches
  them, under the same role. A trigger drops a group with its last member, however that member left.
- `tests/`: pgTAP tests of the security rules and idempotency.
- `templates/code.html`: the sign-in email, which must carry `{{ .Token }}`.

## Local stack

Needs Docker. Ports are in the 553xx range so another local Supabase project can run alongside.

```bash
npx supabase start          # applies the migrations; prints the URL and publishable key
npx supabase migration up   # applies new migrations to a running stack
npx supabase test db        # runs tests/ (CI runs it after `supabase db start`)
npx supabase stop
```

Put the printed API URL and publishable key in `.env.local` (see `.env.example`). Sign-in emails
land in Mailpit at http://127.0.0.1:55324.

## Challenge before the sign-in code

Asking for a code needs a Cloudflare Turnstile token, which the auth server checks, so a script cannot
spend the email quota. `config.jsonc` turns it on locally with Cloudflare's public test secret; set
`NEXT_PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA` in `.env.local` to match, and restart a
stack that was already running. Never `supabase config push` this file: the hosted project would take
the test secret, which accepts any token.

In production, publish the site with its site key first and turn the captcha on in the Supabase
dashboard right after: the auth server ignores the token until then, and refuses requests without one
from then on.
