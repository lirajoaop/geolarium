package store

import (
	"context"
	"errors"
	"log/slog"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/lirajoaop/geolarium/server/internal/daily"
	"github.com/lirajoaop/geolarium/server/internal/geo"
)

// Climbs is what the API needs to keep the daily climbs.
type Climbs interface {
	// Questions returns the stored questions of a day, storing draw() on first use.
	Questions(ctx context.Context, day int, draw func() []geo.Question) ([]geo.Question, error)
	// Climb reads a player's climb; found is false when they have not begun it.
	Climb(ctx context.Context, user string, day int) (c daily.Climb, found bool, err error)
	// UpdateClimb runs a rule over a player's climb and saves the outcome only
	// over the climb the rule saw, or runs it again over the newer one. The rule
	// must have no effects of its own, and only ever add answers. A climb that
	// ends gets its points and also goes to the player's synced rounds.
	UpdateClimb(ctx context.Context, user string, day int, questions []geo.Question,
		rule func(daily.Climb) (daily.Climb, error)) (daily.Climb, error)
}

// ErrNoAccount is a move by an account erased since its token was issued.
var ErrNoAccount = errors.New("the account no longer exists")

func (s *Postgres) Questions(ctx context.Context, day int, draw func() []geo.Question) ([]geo.Question, error) {
	if known, ok := s.questions.Load(day); ok {
		return known.([]geo.Question), nil
	}
	questions, err := s.storedQuestions(ctx, day)
	if errors.Is(err, pgx.ErrNoRows) {
		// Whoever inserts first fixes the questions; everyone then reads the stored ones.
		if _, err := s.pool.Exec(ctx,
			`insert into public.daily_climb_days (day, questions) values ($1, $2) on conflict do nothing`, day, draw()); err != nil {
			return nil, err
		}
		questions, err = s.storedQuestions(ctx, day)
	}
	if err != nil {
		return nil, err
	}
	s.questions.Store(day, questions)
	return questions, nil
}

func (s *Postgres) storedQuestions(ctx context.Context, day int) (questions []geo.Question, err error) {
	err = s.pool.QueryRow(ctx, `select questions from public.daily_climb_days where day = $1`, day).Scan(&questions)
	return questions, err
}

func (s *Postgres) Climb(ctx context.Context, user string, day int) (daily.Climb, bool, error) {
	c := daily.Climb{}
	err := s.pool.QueryRow(ctx,
		`select answers, bands, unranked from public.daily_climbs where user_id = $1 and day = $2`,
		user, day).Scan(&c.Answers, &c.Bands, &c.Unranked)
	if errors.Is(err, pgx.ErrNoRows) {
		return daily.Climb{}, false, nil
	}
	return c, err == nil, err
}

// climbTries bounds the moves another device may make while one is saved: each
// adds an answer, so there are never more than the questions.
const climbTries = daily.ClimbQuestions + 1

func (s *Postgres) UpdateClimb(ctx context.Context, user string, day int, questions []geo.Question,
	rule func(daily.Climb) (daily.Climb, error)) (daily.Climb, error) {
	for range climbTries {
		seen, _, err := s.Climb(ctx, user, day)
		if err != nil {
			return seen, err
		}
		next, err := rule(seen)
		if err != nil || len(next.Answers) == len(seen.Answers) {
			return seen, err
		}
		saved, err := s.saveClimb(ctx, user, day, questions, seen, next)
		if err != nil {
			return seen, err
		}
		if saved {
			return next, nil
		}
	}
	return daily.Climb{}, errors.New("the climb kept changing")
}

// saveClimb saves a climb in one statement, only if the stored one still has
// the answers seen. A player over their row quota keeps the climb: only the
// copy for their other devices is left out.
func (s *Postgres) saveClimb(ctx context.Context, user string, day int, questions []geo.Question, seen, next daily.Climb) (bool, error) {
	var points *int
	var round *string
	if next.Finished() {
		body := string(next.RoundJSON(questions))
		round = &body
		if !next.Unranked {
			n := next.Points()
			points = &n
		}
	}
	saved, err := s.swapClimb(ctx, user, day, seen, next, points, round)
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) {
		return saved, err
	}
	switch {
	case pgErr.Code == quotaExceeded:
		slog.Warn("climb not synced: player over the row quota", "user", user, "day", day)
		return s.swapClimb(ctx, user, day, seen, next, points, nil)
	case pgErr.Code == foreignKeyViolation && pgErr.ConstraintName == "daily_climbs_user_id_fkey":
		return false, ErrNoAccount
	}
	return false, err
}

const foreignKeyViolation = "23503"

func (s *Postgres) swapClimb(ctx context.Context, user string, day int, seen, next daily.Climb, points *int, round *string) (bool, error) {
	before := seen.Answers
	if before == nil {
		before = []string{}
	}
	var saved int
	err := s.pool.QueryRow(ctx, `
		with saved as (
			insert into public.daily_climbs as c (user_id, day, answers, bands, unranked, points, finished_at)
			values ($1, $2, $3, $4, $5, $6, case when $7 then now() end)
			on conflict (user_id, day) do update
			set answers = excluded.answers, bands = excluded.bands, unranked = excluded.unranked,
			    points = excluded.points, finished_at = excluded.finished_at
			where c.answers = $8
			returning 1
		), synced as (
			insert into public.daily_rounds (user_id, mode, day, round)
			select $1, 'path', $2, $9::jsonb from saved where $9::jsonb is not null
			on conflict do nothing
		)
		select count(*) from saved`,
		user, day, next.Answers, next.Bands, next.Unranked, points, next.Finished(), before, round).Scan(&saved)
	return err == nil && saved == 1, err
}
