package store

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type pulled struct {
	Events []struct{ ID string }
	Total  int
	Cursor int64
}

// asPlayer begins a transaction as the Data API does for a signed-in player.
func asPlayer(t *testing.T, admin *pgxpool.Pool, user string) pgx.Tx {
	t.Helper()
	ctx := context.Background()
	tx, err := admin.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { tx.Rollback(ctx) })
	claims := fmt.Sprintf(`{"sub":%q,"role":"authenticated"}`, user)
	if _, err := tx.Exec(ctx,
		"select set_config('role', 'authenticated', true), set_config('request.jwt.claims', $1, true)", claims); err != nil {
		t.Fatal(err)
	}
	return tx
}

func push(t *testing.T, tx pgx.Tx, id string) {
	t.Helper()
	events := fmt.Sprintf(`[{"id":%q,"kind":"answer"}]`, id)
	if _, err := tx.Exec(context.Background(), "select public.push_progress($1::jsonb, '[]')", events); err != nil {
		t.Fatal(err)
	}
}

func commit(t *testing.T, tx pgx.Tx) {
	t.Helper()
	if err := tx.Commit(context.Background()); err != nil {
		t.Fatal(err)
	}
}

func pull(t *testing.T, admin *pgxpool.Pool, user string, since *int64) pulled {
	t.Helper()
	tx := asPlayer(t, admin, user)
	var raw []byte
	if err := tx.QueryRow(context.Background(), "select public.pull_progress($1)", since).Scan(&raw); err != nil {
		t.Fatal(err)
	}
	commit(t, tx)
	var page pulled
	if err := json.Unmarshal(raw, &page); err != nil {
		t.Fatal(err)
	}
	return page
}

// A push that began first and committed last carries the older stamp: a device
// that read in between must still get it on its next read.
func TestSyncReadsRowsCommittedOutOfOrder(t *testing.T) {
	_, admin, user := open(t)

	slow := asPlayer(t, admin, user)
	push(t, slow, "slow")
	quick := asPlayer(t, admin, user)
	push(t, quick, "quick")
	commit(t, quick)

	first := pull(t, admin, user, nil)
	if len(first.Events) != 1 || first.Events[0].ID != "quick" || first.Total != 1 {
		t.Fatalf("read before the slow commit: %+v", first)
	}
	commit(t, slow)

	next := pull(t, admin, user, &first.Cursor)
	if !slices.ContainsFunc(next.Events, func(e struct{ ID string }) bool { return e.ID == "slow" }) {
		t.Fatalf("the row committed late was skipped: %+v", next)
	}
	if next.Total != 2 {
		t.Fatalf("total %d, want 2", next.Total)
	}
}
