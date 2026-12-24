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
