// Package store keeps the daily answers and each player's plays in Postgres,
// the same database Supabase uses, under a role of its own (daily_server).
package store

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"sync"
	"time"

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
type Postgres struct {
	pool *pgxpool.Pool
	// answers holds the stored answers already read, by round. They never change.
	answers sync.Map
}

func NewPostgres(pool *pgxpool.Pool) *Postgres { return &Postgres{pool: pool} }

// pingKey carries in a context whether the connection it takes is pinged first.
// Without it, only one idle for over a second is.
type pingKey struct{}

// Configure sets a pool up for a database far from the service, where each
// round trip is felt: one connection stays open, and callers that can start
// over on a new connection skip the ping of an idle one.
func Configure(cfg *pgxpool.Config) {
	cfg.MinConns = max(cfg.MinConns, 1)
	cfg.ShouldPing = func(ctx context.Context, p pgxpool.ShouldPingParams) bool {
		if ping, ok := ctx.Value(pingKey{}).(bool); ok {
			return ping
		}
		return p.IdleDuration > time.Second
	}
}

type round struct {
	mode daily.Mode
	day  int
}

func (s *Postgres) Answer(ctx context.Context, mode daily.Mode, day int, derive func() string) (string, error) {
	if known, ok := s.answers.Load(round{mode, day}); ok {
		return known.(string), nil
	}
	answer, err := s.storedAnswer(ctx, mode, day, derive)
	if err != nil {
		return "", err
	}
	s.answers.Store(round{mode, day}, answer)
	return answer, nil
}

func (s *Postgres) storedAnswer(ctx context.Context, mode daily.Mode, day int, derive func() string) (string, error) {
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
	conn, current, err := s.lock(ctx, user, mode, day)
	if err != nil {
		return daily.Play{}, err
	}
	defer release(ctx, conn)

	next, err := rule(current)
	if err != nil {
		return current, err
	}
	if err := save(ctx, conn, user, mode, day, answer, current, next); err != nil {
		return current, err
	}
	return next, nil
}

// lock begins a transaction that holds the player's round, creating it if
// needed. If the connection turns out dead, it starts over on one that answers
// a ping: nothing was saved on the first.
func (s *Postgres) lock(ctx context.Context, user string, mode daily.Mode, day int) (*pgxpool.Conn, daily.Play, error) {
	conn, play, err := s.tryLock(context.WithValue(ctx, pingKey{}, false), user, mode, day)
	if errors.Is(err, errConnLost) && ctx.Err() == nil {
		conn, play, err = s.tryLock(context.WithValue(ctx, pingKey{}, true), user, mode, day)
	}
	return conn, play, err
}

var errConnLost = errors.New("connection lost")

func (s *Postgres) tryLock(ctx context.Context, user string, mode daily.Mode, day int) (*pgxpool.Conn, daily.Play, error) {
	conn, err := s.pool.Acquire(ctx)
	if err != nil {
		return nil, daily.Play{}, err
	}
	var p daily.Play
	var status string
	// One batch is one round trip.
	batch := &pgx.Batch{}
	batch.Queue(`begin`)
	batch.Queue(`insert into public.daily_plays (user_id, mode, day) values ($1, $2, $3) on conflict do nothing`,
		user, string(mode), day)
	batch.Queue(`select guesses, hints, status, unranked from public.daily_plays
		 where user_id = $1 and mode = $2 and day = $3 for update`,
		user, string(mode), day).QueryRow(func(row pgx.Row) error {
		return row.Scan(&p.Guesses, &p.Hints, &status, &p.Unranked)
	})
	if err := conn.SendBatch(ctx, batch).Close(); err != nil {
		if conn.Conn().IsClosed() {
			err = fmt.Errorf("%w: %w", errConnLost, err)
		}
		release(ctx, conn)
		return nil, daily.Play{}, err
	}
	p.Status = daily.Status(status)
	return conn, p, nil
}

// release gives a connection back to the pool, undoing a transaction left open.
func release(ctx context.Context, conn *pgxpool.Conn) {
	if pg := conn.Conn().PgConn(); !pg.IsClosed() && pg.TxStatus() != 'I' {
		conn.Exec(ctx, `rollback`)
	}
	conn.Release()
}

// quotaExceeded is the error the row quota raises (private.enforce_progress_quota).
const quotaExceeded = "54000"

// save writes the round after a move and commits. A ranked round that ends is
// also copied to the player's synced rounds. A player over their row quota
// keeps the play, which still ends: only the copy for their other devices is
// skipped, back to the savepoint.
func save(ctx context.Context, conn *pgxpool.Conn, user string, mode daily.Mode, day int, answer string,
	current, next daily.Play) error {
	justEnded := next.Finished() && !current.Finished()
	ranked := justEnded && !next.Unranked
	// Frozen as the round ends, so a later change to the curve leaves past days alone.
	// An unranked round is worth nothing: the server saw only part of it.
	var points *int
	if ranked {
		n := daily.Points(mode, next)
		points = &n
	}
	batch := &pgx.Batch{}
	batch.Queue(
		`update public.daily_plays
		 set guesses = $4, hints = $5, status = $6, unranked = $8,
		     finished_at = case when $7 then now() else finished_at end,
		     points = case when $7 then $9 else points end
		 where user_id = $1 and mode = $2 and day = $3`,
		user, string(mode), day, next.Guesses, next.Hints, string(next.Status), justEnded, next.Unranked, points)
	if ranked {
		batch.Queue(`savepoint played`)
		batch.Queue(
			`insert into public.daily_rounds (user_id, mode, day, round) values ($1, $2, $3, $4::jsonb)
			 on conflict do nothing`,
			user, string(mode), day, string(next.RoundJSON(answer)))
	}
	batch.Queue(`commit`)
	err := conn.SendBatch(ctx, batch).Close()

	var pgErr *pgconn.PgError
	if ranked && errors.As(err, &pgErr) && pgErr.Code == quotaExceeded {
		slog.Warn("round not synced: player over the row quota", "user", user, "mode", mode, "day", day)
		if _, err := conn.Exec(ctx, `rollback to savepoint played`); err != nil {
			return err
		}
		_, err = conn.Exec(ctx, `commit`)
	}
	return err
}
