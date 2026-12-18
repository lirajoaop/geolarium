# Supabase

Optional sign-in (6-digit email code) and progress sync. The game works without it: with no
`NEXT_PUBLIC_SUPABASE_*` variables there is no account and the Supabase client is never loaded.

- `migrations/`: tables `progress_events` and `daily_rounds`, row-level security, the row quota
  and `push_progress`, the function a sync pushes through.
- `tests/`: pgTAP tests of the security rules and idempotency.
- `templates/code.html`: the sign-in email, which must carry `{{ .Token }}`.

## Local stack

Needs Docker. Ports are in the 553xx range so another local Supabase project can run alongside.

```bash
npx supabase start          # applies the migrations; prints the URL and publishable key
npx supabase test db        # runs tests/
npx supabase stop
```

Put the printed API URL and publishable key in `.env.local` (see `.env.example`). Sign-in emails
land in Mailpit at http://127.0.0.1:55324.
