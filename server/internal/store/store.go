// Package store keeps the daily answers and each player's plays in Postgres,
// the same database Supabase uses, under a role of its own (daily_server).
package store

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"slices"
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
	// Update runs a rule over a player's round, creating it if needed, and saves
	// the outcome only over the round the rule saw: concurrent guesses are all
	// kept. The rule may run twice, so it must have no effects of its own. If it
	// returns an error nothing is saved. A round that ends gets its points and
	// is also handed to the player's synced rounds, unless it is unranked.
	Update(ctx context.Context, user string, mode daily.Mode, day int, answer string,
		rule func(daily.Play) (daily.Play, error)) (daily.Play, error)
}

// Postgres is the Store over a connection pool.
type Postgres struct {
	pool *pgxpool.Pool
	// answers holds the stored answers already read, by round. They never change.
	answers sync.Map
	// questions holds the stored questions of the climbs already read, by day. They never change either.
	questions sync.Map
	// plays holds the rounds last seen, so a move can be judged without reading its round first.
	plays memory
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
	key := playKey{user, mode, day}
	if errors.Is(err, pgx.ErrNoRows) {
		s.plays.put(key, remembered{play: daily.Play{Guesses: []string{}, Status: daily.Playing}})
		return daily.Play{}, false, nil
	}
	if err != nil {
		return daily.Play{}, false, err
	}
	p.Status = daily.Status(status)
	s.plays.put(key, remembered{play: p, started: true})
	return p, true, nil
}

func (s *Postgres) Update(ctx context.Context, user string, mode daily.Mode, day int, answer string,
	rule func(daily.Play) (daily.Play, error)) (daily.Play, error) {
	key := playKey{user, mode, day}
	next, saved, unsure := s.updateRemembered(ctx, key, answer, rule)
	if !saved {
		// Forgotten first, so an error below leaves nothing stale behind.
		s.plays.forget(key)
		var err error
		if next, err = s.updateLocked(ctx, key, answer, unsure, rule); err != nil {
			return next, err
		}
	}
	s.plays.put(key, remembered{play: next, started: true})
	return next, nil
}

// updateRemembered plays a move over the round this process remembers, in one
// round trip. It saves nothing when there is none, when the rule refuses the
// move or when the stored round is another by now. If the reply was lost, the
// move may be saved or not: it is returned as unsure.
func (s *Postgres) updateRemembered(ctx context.Context, key playKey, answer string,
	rule func(daily.Play) (daily.Play, error)) (play daily.Play, saved bool, unsure *daily.Play) {
	seen, ok := s.plays.get(key)
	if !ok {
		return daily.Play{}, false, nil
	}
	next, err := rule(seen.play)
	if err != nil {
		return daily.Play{}, false, nil
	}
	saved, err = s.swap(ctx, key, answer, seen, next)
	if err == nil {
		return next, saved, nil
	}
	slog.Warn("move not saved in one trip", "error", err)
	// An ERROR undid the statement. Anything else, a FATAL included, may have come after the commit.
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.SeverityUnlocalized == "ERROR" {
		return daily.Play{}, false, nil
	}
	return daily.Play{}, false, &next
}

// The statements of swap. Their parameters are the same, so each names all of them.
const (
	swapParams = `with move as (
		select $1::uuid as user_id, $2::text as mode, $3::integer as day,
		       $4::text[] as guesses, $5::integer as hints, $6::text as status, $7::boolean as unranked,
		       $8::boolean as ended, $9::integer as points, $10::jsonb as round,
		       $11::text[] as seen_guesses, $12::integer as seen_hints, $13::text as seen_status, $14::boolean as seen_unranked
	), played as (`
	swapStarted = swapParams + `
		update public.daily_plays p
		set guesses = m.guesses, hints = m.hints, status = m.status, unranked = m.unranked,
		    finished_at = case when m.ended then now() else p.finished_at end,
		    points = case when m.ended then m.points else p.points end
		from move m
		where p.user_id = $1::uuid and p.mode = $2::text and p.day = $3::integer
		  and p.guesses = m.seen_guesses and p.hints = m.seen_hints
		  and p.status = m.seen_status and p.unranked = m.seen_unranked
		returning 1` + swapRound
	swapNew = swapParams + `
		insert into public.daily_plays (user_id, mode, day, guesses, hints, status, unranked, finished_at, points)
		select user_id, mode, day, guesses, hints, status, unranked, case when ended then now() end, points from move
		on conflict do nothing
		returning 1` + swapRound
	swapRound = `
	), synced as (
		insert into public.daily_rounds (user_id, mode, day, round)
		select m.user_id, m.mode, m.day, m.round from move m, played where m.round is not null
		on conflict do nothing
	)
	select count(*) from played`
)

// swap saves a move in one statement, only if the stored round is still the
// one seen. A ranked round that ends goes to the player's synced rounds in the
// same statement, so a player over their row quota gets an error and no change.
func (s *Postgres) swap(ctx context.Context, key playKey, answer string, seen remembered, next daily.Play) (bool, error) {
	end := ending(key.mode, seen.play, next)
	var round *string
	if end.ranked {
		body := string(next.RoundJSON(answer))
		round = &body
	}
	sql := swapNew
	if seen.started {
		sql = swapStarted
	}
	var played int
	// Sent whole, with no statement to prepare: one trip on a new connection too.
	err := s.pool.QueryRow(context.WithValue(ctx, pingKey{}, false), sql, pgx.QueryExecModeExec,
		key.user, string(key.mode), key.day,
		next.Guesses, next.Hints, string(next.Status), next.Unranked, end.now, end.points, round,
		seen.play.Guesses, seen.play.Hints, string(seen.play.Status), seen.play.Unranked).Scan(&played)
	return err == nil && played == 1, err
}

// updateLocked plays a move over the stored round, locked from the read to the
// commit. unsure is the outcome of an earlier try that may have been saved: if
// the round is already so, the move is done and is not played again.
func (s *Postgres) updateLocked(ctx context.Context, key playKey, answer string, unsure *daily.Play,
	rule func(daily.Play) (daily.Play, error)) (daily.Play, error) {
	conn, current, err := s.lock(ctx, key.user, key.mode, key.day)
	if err != nil {
		return daily.Play{}, err
	}
	defer release(ctx, conn)

	if unsure != nil && samePlay(current, *unsure) {
		return current, nil
	}
	next, err := rule(current)
	if err != nil {
		return current, err
	}
	if err := save(ctx, conn, key.user, key.mode, key.day, answer, current, next); err != nil {
		return current, err
	}
	return next, nil
}

func samePlay(a, b daily.Play) bool {
	return slices.Equal(a.Guesses, b.Guesses) && a.Hints == b.Hints && a.Status == b.Status && a.Unranked == b.Unranked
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

// finish says whether a move ends the round and what the round is then worth.
type finish struct {
	now, ranked bool
	points      *int
}

// ending scores a round that a move ends. The points are frozen then, so a
// later change to the curve leaves past days alone. An unranked round is worth
// nothing: the server saw only part of it.
func ending(mode daily.Mode, current, next daily.Play) finish {
	e := finish{now: next.Finished() && !current.Finished()}
	e.ranked = e.now && !next.Unranked
	if e.ranked {
		n := daily.Points(mode, next)
		e.points = &n
	}
	return e
}

// quotaExceeded is the error the row quota raises (private.enforce_progress_quota).
const quotaExceeded = "54000"

// save writes the round after a move and commits. A ranked round that ends is
// also copied to the player's synced rounds. A player over their row quota
// keeps the play, which still ends: only the copy for their other devices is
// skipped, back to the savepoint.
func save(ctx context.Context, conn *pgxpool.Conn, user string, mode daily.Mode, day int, answer string,
	current, next daily.Play) error {
	end := ending(mode, current, next)
	batch := &pgx.Batch{}
	batch.Queue(
		`update public.daily_plays
		 set guesses = $4, hints = $5, status = $6, unranked = $8,
		     finished_at = case when $7 then now() else finished_at end,
		     points = case when $7 then $9 else points end
		 where user_id = $1 and mode = $2 and day = $3`,
		user, string(mode), day, next.Guesses, next.Hints, string(next.Status), end.now, next.Unranked, end.points)
	if end.ranked {
		batch.Queue(`savepoint played`)
		batch.Queue(
			`insert into public.daily_rounds (user_id, mode, day, round) values ($1, $2, $3, $4::jsonb)
			 on conflict do nothing`,
			user, string(mode), day, string(next.RoundJSON(answer)))
	}
	batch.Queue(`commit`)
	err := conn.SendBatch(ctx, batch).Close()

	var pgErr *pgconn.PgError
	if end.ranked && errors.As(err, &pgErr) && pgErr.Code == quotaExceeded {
		slog.Warn("round not synced: player over the row quota", "user", user, "mode", mode, "day", day)
		if _, err := conn.Exec(ctx, `rollback to savepoint played`); err != nil {
			return err
		}
		_, err = conn.Exec(ctx, `commit`)
	}
	return err
}
