// Package store keeps the daily answers and each player's plays in Postgres,
// the same database Supabase uses, under a role of its own (daily_server).
package store

import (
	"context"
	"errors"
	"fmt"
	"log/slog"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/lirajoaop/geolarium/server/internal/daily"
)

// Store is what the API needs from the database.
type Store interface {
	// Answer returns the stored answer of a day, storing derive() on first use.
	Answer(ctx context.Context, mode daily.Mode, day int, derive func() string) (string, error)
	// Play reads a player's round; found is false when they have not started it.
	Play(ctx context.Context, user string, mode daily.Mode, day int) (p daily.Play, found bool, err error)
	// Update runs a rule over a player's round, creating it if needed, in one
	// transaction that locks the round: concurrent guesses queue up. If the
	// rule returns an error nothing is saved. A round that ends gets its points
	// and is also handed to the player's synced rounds, unless it is unranked.
	Update(ctx context.Context, user string, mode daily.Mode, day int, answer string,
		rule func(daily.Play) (daily.Play, error)) (daily.Play, error)
}

// Postgres is the Store over a connection pool.
type Postgres struct{ pool *pgxpool.Pool }

func NewPostgres(pool *pgxpool.Pool) *Postgres { return &Postgres{pool: pool} }

func (s *Postgres) Answer(ctx context.Context, mode daily.Mode, day int, derive func() string) (string, error) {
	var answer string
	err := s.pool.QueryRow(ctx,
		`select country_id from public.daily_answers where mode = $1 and day = $2`, string(mode), day).Scan(&answer)
	if err == nil {
		return answer, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return "", err
	}
	// Whoever inserts first fixes the answer; everyone then reads the stored one.
	if _, err := s.pool.Exec(ctx,
		`insert into public.daily_answers (mode, day, country_id) values ($1, $2, $3) on conflict do nothing`,
		string(mode), day, derive()); err != nil {
		return "", err
	}
	err = s.pool.QueryRow(ctx,
		`select country_id from public.daily_answers where mode = $1 and day = $2`, string(mode), day).Scan(&answer)
	return answer, err
}

func (s *Postgres) Play(ctx context.Context, user string, mode daily.Mode, day int) (daily.Play, bool, error) {
	var p daily.Play
	var status string
	err := s.pool.QueryRow(ctx,
		`select guesses, hints, status, unranked from public.daily_plays where user_id = $1 and mode = $2 and day = $3`,
		user, string(mode), day).Scan(&p.Guesses, &p.Hints, &status, &p.Unranked)
	if errors.Is(err, pgx.ErrNoRows) {
		return daily.Play{}, false, nil
	}
	p.Status = daily.Status(status)
	return p, err == nil, err
}

func (s *Postgres) Update(ctx context.Context, user string, mode daily.Mode, day int, answer string,
	rule func(daily.Play) (daily.Play, error)) (daily.Play, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return daily.Play{}, err
	}
	defer tx.Rollback(ctx)

	if _, err := tx.Exec(ctx,
		`insert into public.daily_plays (user_id, mode, day) values ($1, $2, $3) on conflict do nothing`,
		user, string(mode), day); err != nil {
		return daily.Play{}, err
	}
	var current daily.Play
	var status string
	if err := tx.QueryRow(ctx,
		`select guesses, hints, status, unranked from public.daily_plays
		 where user_id = $1 and mode = $2 and day = $3 for update`,
		user, string(mode), day).Scan(&current.Guesses, &current.Hints, &status, &current.Unranked); err != nil {
		return daily.Play{}, err
	}
	current.Status = daily.Status(status)

	next, err := rule(current)
	if err != nil {
		return current, err
	}
	justEnded := next.Finished() && !current.Finished()
	// Frozen as the round ends, so a later change to the curve leaves past days alone.
	// An unranked round is worth nothing: the server saw only part of it.
	var points *int
	if justEnded && !next.Unranked {
		n := daily.Points(mode, next)
		points = &n
	}
	if _, err := tx.Exec(ctx,
		`update public.daily_plays
		 set guesses = $4, hints = $5, status = $6, unranked = $8,
		     finished_at = case when $7 then now() else finished_at end,
		     points = case when $7 then $9 else points end
		 where user_id = $1 and mode = $2 and day = $3`,
		user, string(mode), day, next.Guesses, next.Hints, string(next.Status), justEnded, next.Unranked, points); err != nil {
		return current, err
	}
	if justEnded && !next.Unranked {
		if err := handToSync(ctx, tx, user, mode, day, next.RoundJSON(answer)); err != nil {
			return current, fmt.Errorf("handing the round to the sync: %w", err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return current, err
	}
	return next, nil
}

// quotaExceeded is the error the row quota raises (private.enforce_progress_quota).
const quotaExceeded = "54000"

// handToSync copies a finished round to the player's synced rounds. A player
// over their row quota keeps the play, which still ends: only the copy for
// their other devices is skipped. The savepoint keeps that failure from
// aborting the transaction.
func handToSync(ctx context.Context, tx pgx.Tx, user string, mode daily.Mode, day int, round []byte) error {
	sp, err := tx.Begin(ctx)
	if err != nil {
		return err
	}
	_, err = sp.Exec(ctx,
		`insert into public.daily_rounds (user_id, mode, day, round) values ($1, $2, $3, $4::jsonb)
		 on conflict do nothing`,
		user, string(mode), day, string(round))
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == quotaExceeded {
		slog.Warn("round not synced: player over the row quota", "user", user, "mode", mode, "day", day)
		return sp.Rollback(ctx)
	}
	if err != nil {
		return err
	}
	return sp.Commit(ctx)
}
