package store

import (
	"context"
	"errors"
	"io"
	"net"
	"slices"
	"strconv"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/lirajoaop/geolarium/server/internal/daily"
)

// guessing is the rule of a guess with no geography: BRA is the answer.
func guessing(id string) func(daily.Play) (daily.Play, error) {
	return func(p daily.Play) (daily.Play, error) {
		if p.Finished() {
			return p, daily.ErrFinished
		}
		if slices.Contains(p.Guesses, id) {
			return p, daily.ErrRepeated
		}
		p.Guesses = append(p.Guesses, id)
		if id == "BRA" {
			p.Status = daily.Won
		}
		return p, nil
	}
}

func TestMemoryKeepsTwoDaysAndCopies(t *testing.T) {
	var m memory
	key := func(day int) playKey { return playKey{"ana", daily.Flag, day} }
	for day := 1; day <= 3; day++ {
		m.put(key(day), remembered{started: true})
	}
	m.put(key(1), remembered{started: true})
	for day, want := range map[int]bool{1: false, 2: true, 3: true} {
		if _, ok := m.get(key(day)); ok != want {
			t.Errorf("day %d remembered: %v, want %v", day, ok, want)
		}
	}

	guesses := append(make([]string, 0, 4), "ARG")
	m.put(key(3), remembered{play: daily.Play{Guesses: guesses}})
	guesses[0] = "XXX"
	got, _ := m.get(key(3))
	got.play.Guesses[0] = "YYY"
	if again, _ := m.get(key(3)); again.play.Guesses[0] != "ARG" {
		t.Errorf("a caller changed the memory: %v", again.play.Guesses)
	}

	for i := range maxRemembered + 10 {
		m.put(playKey{strconv.Itoa(i), daily.Flag, 3}, remembered{})
	}
	if len(m.rounds) != maxRemembered {
		t.Errorf("%d rounds remembered, want at most %d", len(m.rounds), maxRemembered)
	}
	last := playKey{strconv.Itoa(maxRemembered + 9), daily.Flag, 3}
	if _, ok := m.get(last); !ok {
		t.Error("the round just seen was not remembered")
	}
}

func TestAStaleMemoryGivesWayToTheDatabase(t *testing.T) {
	s, _, user := open(t)
	other := NewPostgres(s.pool)
	ctx := context.Background()
	update := func(s *Postgres, id string) (daily.Play, error) {
		return s.Update(ctx, user, daily.Flag, 90020, "BRA", guessing(id))
	}
	// Both remember a round not started.
	for _, store := range []*Postgres{s, other} {
		if _, found, err := store.Play(ctx, user, daily.Flag, 90020); found || err != nil {
			t.Fatalf("found=%v err=%v", found, err)
		}
	}
	for _, step := range []struct {
		store *Postgres
		id    string
		want  []string
	}{
		{s, "ARG", []string{"ARG"}},
		{other, "CHL", []string{"ARG", "CHL"}},
		{s, "PER", []string{"ARG", "CHL", "PER"}},
		{other, "BRA", []string{"ARG", "CHL", "PER", "BRA"}},
	} {
		if p, err := update(step.store, step.id); err != nil || !slices.Equal(p.Guesses, step.want) {
			t.Fatalf("%s: %+v %v, want %v", step.id, p, err, step.want)
		}
	}
	// This one still remembers the round in play.
	if _, err := update(s, "URY"); !errors.Is(err, daily.ErrFinished) {
		t.Errorf("a guess on a finished round: %v", err)
	}
}

func TestAMoveRefusedByAStaleMemoryIsJudgedAgain(t *testing.T) {
	s, admin, user := open(t)
	ctx := context.Background()
	if _, err := s.Update(ctx, user, daily.Flag, 90021, "BRA", guessing("ARG")); err != nil {
		t.Fatal(err)
	}
	if _, err := admin.Exec(ctx, "update public.daily_plays set guesses = '{CHL}' where user_id = $1", user); err != nil {
		t.Fatal(err)
	}
	p, err := s.Update(ctx, user, daily.Flag, 90021, "BRA", guessing("ARG"))
	if err != nil || !slices.Equal(p.Guesses, []string{"CHL", "ARG"}) {
		t.Errorf("%+v %v", p, err)
	}
}

func TestConcurrentGuessesFromTwoProcessesLoseNothing(t *testing.T) {
	s, admin, user := open(t)
	stores := []*Postgres{s, NewPostgres(s.pool)}
	ctx := context.Background()
	for _, store := range stores {
		store.Play(ctx, user, daily.HotCold, 90022)
	}
	const each = 12
	var wg sync.WaitGroup
	for i := range each * len(stores) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if _, err := stores[i%len(stores)].Update(ctx, user, daily.HotCold, 90022, "BRA", guessing("G"+strconv.Itoa(i))); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	p, _, _ := s.Play(ctx, user, daily.HotCold, 90022)
	if slices.Sort(p.Guesses); len(slices.Compact(p.Guesses)) != each*len(stores) {
		t.Fatalf("kept %d of %d guesses: %v", len(p.Guesses), each*len(stores), p.Guesses)
	}

	// All of them end the round at once: it ends one time.
	var won atomic.Int32
	for i := range each * len(stores) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := stores[i%len(stores)].Update(ctx, user, daily.HotCold, 90022, "BRA", guessing("BRA"))
			if err == nil {
				won.Add(1)
			} else if !errors.Is(err, daily.ErrFinished) {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	if won.Load() != 1 {
		t.Errorf("the round was won %d times", won.Load())
	}
	var rounds int
	admin.QueryRow(ctx, "select count(*) from public.daily_rounds where user_id = $1", user).Scan(&rounds)
	if rounds != 1 {
		t.Errorf("%d rounds synced, want 1", rounds)
	}
}

// hinting is the rule of a request for hint number claimed, from a device past the guess limit.
func hinting(claimed int) func(daily.Play) (daily.Play, error) {
	return func(p daily.Play) (daily.Play, error) {
		prior := daily.Limit(daily.Flag)
		return daily.TakeHint(daily.Align(p, prior), daily.Flag, prior, claimed)
	}
}

// overtime stores a round with one hint taken, of which the server saw the first seen guesses.
// Seeing fewer than the limit makes the round unranked on its next hint.
func overtime(t *testing.T, s *Postgres, user string, day, seen int) {
	t.Helper()
	guesses := []string{"ARG", "CHL", "PER", "COL", "ECU", "URY"}[:seen]
	if _, err := s.Update(context.Background(), user, daily.Flag, day, "BRA", func(p daily.Play) (daily.Play, error) {
		p.Guesses, p.Hints, p.Status = guesses, 1, daily.Playing
		return p, nil
	}); err != nil {
		t.Fatal(err)
	}
}

// Both requests are judged on the remembered round, and the one judged first is saved last.
func TestAHintOvertakenByAnotherIsJudgedAgain(t *testing.T) {
	s, _, user := open(t)
	ctx := context.Background()
	day := 90040
	for _, c := range []struct {
		name                string
		seen                int
		early, late         int // The hint each asks for, in the order they are saved.
		earlyGets, lateGets int
	}{
		{"the same hint", 6, 2, 2, 2, 2},
		{"the next one saved last", 6, 2, 3, 2, 3},
		{"the next one saved first", 6, 3, 2, 2, 2}, // A ranked round charges one at a time.
		{"unranked, the same hint", 1, 2, 2, 2, 2},
		{"unranked, the next one saved last", 1, 2, 3, 2, 3},
		{"unranked, the next one saved first", 1, 3, 2, 3, 3},
	} {
		// One process, then two.
		for _, other := range []*Postgres{s, NewPostgres(s.pool)} {
			day++
			overtime(t, s, user, day, c.seen)
			if _, _, err := other.Play(ctx, user, daily.Flag, day); err != nil {
				t.Fatal(err)
			}
			var early daily.Play
			var earlyErr error
			var once sync.Once
			late, lateErr := s.Update(ctx, user, daily.Flag, day, "BRA", func(p daily.Play) (daily.Play, error) {
				next, err := hinting(c.late)(p)
				once.Do(func() {
					// A limit, in case this one already holds the round.
					limited, cancel := context.WithTimeout(ctx, 10*time.Second)
					defer cancel()
					early, earlyErr = other.Update(limited, user, daily.Flag, day, "BRA", hinting(c.early))
				})
				return next, err
			})
			if earlyErr != nil || lateErr != nil {
				t.Fatalf("%s: %v, %v", c.name, earlyErr, lateErr)
			}
			stored, _, err := s.Play(ctx, user, daily.Flag, day)
			if err != nil {
				t.Fatal(err)
			}
			if early.Hints != c.earlyGets || late.Hints != c.lateGets || stored.Hints != c.lateGets {
				t.Errorf("%s: got %d and %d hints, %d stored; want %d, %d, %d",
					c.name, early.Hints, late.Hints, stored.Hints, c.earlyGets, c.lateGets, c.lateGets)
			}
		}
	}
}

// Two processes that remember nothing ask at once: they take the round in turns, in either order.
// Each case is played on several days, since two requests may not meet on one.
func TestHintsAskedAtOnce(t *testing.T) {
	s, _, user := open(t)
	ctx := context.Background()
	day := 90200
	for _, c := range []struct {
		name        string
		seen        int
		claimed     [2]int
		least, most int // The hints the round ends with.
	}{
		{"the same hint", 6, [2]int{2, 2}, 2, 2},
		{"two hints", 6, [2]int{2, 3}, 2, 3},
		{"unranked, the same hint", 1, [2]int{2, 2}, 2, 2},
		{"unranked, two hints", 1, [2]int{2, 3}, 3, 3},
	} {
		for range 8 {
			day++
			overtime(t, s, user, day, c.seen)
			var got [2]daily.Play
			var errs [2]error
			var wg sync.WaitGroup
			for j, claimed := range c.claimed {
				store := NewPostgres(s.pool)
				wg.Add(1)
				go func() {
					defer wg.Done()
					got[j], errs[j] = store.Update(ctx, user, daily.Flag, day, "BRA", hinting(claimed))
				}()
			}
			wg.Wait()
			if errs[0] != nil || errs[1] != nil {
				t.Fatalf("%s: %v", c.name, errs)
			}
			stored, _, err := s.Play(ctx, user, daily.Flag, day)
			if err != nil {
				t.Fatal(err)
			}
			// The first request asks for the lower hint, the second for the higher.
			if stored.Hints < c.least || stored.Hints > c.most ||
				got[0].Hints < 2 || got[0].Hints > stored.Hints || got[1].Hints != stored.Hints {
				t.Errorf("%s: got %d and %d hints, %d stored", c.name, got[0].Hints, got[1].Hints, stored.Hints)
			}
		}
	}
}

// The round as stored must not depend on which way it was saved.
func TestARememberedRoundEndsLikeALockedOne(t *testing.T) {
	s, admin, user := open(t)
	ctx := context.Background()
	giveUp := func(p daily.Play) (daily.Play, error) { return daily.GiveUp(p), nil }
	unranked := func(p daily.Play) (daily.Play, error) { return guessing("BRA")(daily.Align(p, 5)) }
	for i, c := range []struct {
		name  string
		moves []func(daily.Play) (daily.Play, error)
	}{
		{"won on the second guess", []func(daily.Play) (daily.Play, error){guessing("ARG"), guessing("BRA")}},
		{"won on the first guess", []func(daily.Play) (daily.Play, error){guessing("BRA")}},
		{"given up with no guess", []func(daily.Play) (daily.Play, error){giveUp}},
		{"unranked", []func(daily.Play) (daily.Play, error){guessing("ARG"), unranked}},
	} {
		var stored [2]string
		for way, mode := range []daily.Mode{daily.Flag, daily.HotCold} {
			day := 90030 + i
			for _, move := range c.moves {
				if way == 0 {
					s.Play(ctx, user, mode, day)
				} else {
					s.plays.forget(playKey{user, mode, day})
				}
				if _, err := s.Update(ctx, user, mode, day, "BRA", move); err != nil {
					t.Fatalf("%s: %v", c.name, err)
				}
			}
			// How many points depends on the mode: here, only whether there are any.
			if err := admin.QueryRow(ctx,
				`select concat_ws(' ', p.guesses, p.hints, p.status, p.unranked, p.finished_at >= p.started_at,
				        p.points is not null, coalesce(r.round::text, 'not synced'))
				 from public.daily_plays p left join public.daily_rounds r using (user_id, mode, day)
				 where p.user_id = $1 and p.mode = $2 and p.day = $3`, user, string(mode), day).Scan(&stored[way]); err != nil {
				t.Fatalf("%s: %v", c.name, err)
			}
		}
		if stored[0] != stored[1] {
			t.Errorf("%s: remembered %s, locked %s", c.name, stored[0], stored[1])
		}
	}
	var points int
	admin.QueryRow(ctx, "select points from public.daily_plays where user_id = $1 and mode = 'flag' and day = 90030", user).Scan(&points)
	if points != 870 {
		t.Errorf("won on the second guess: %d points, want 870", points)
	}
}

func TestARememberedRoundStillEndsOverTheQuota(t *testing.T) {
	s, admin, user := open(t)
	ctx := context.Background()
	if _, err := s.Update(ctx, user, daily.Flag, 90023, "BRA", guessing("ARG")); err != nil {
		t.Fatal(err)
	}
	if _, err := admin.Exec(ctx,
		`insert into public.progress_events (user_id, id, body)
		 select $1, 'e' || g, jsonb_build_object('id', 'e' || g, 'kind', 'legacy')
		 from generate_series(1, 20000) g`, user); err != nil {
		t.Fatal(err)
	}
	p, err := s.Update(ctx, user, daily.Flag, 90023, "BRA", guessing("BRA"))
	if err != nil || p.Status != daily.Won {
		t.Fatalf("the winning guess failed: %+v %v", p, err)
	}
	var status string
	var points, rounds int
	if err := admin.QueryRow(ctx,
		`select status, points, (select count(*) from public.daily_rounds where user_id = $1)
		 from public.daily_plays where user_id = $1`, user).Scan(&status, &points, &rounds); err != nil {
		t.Fatal(err)
	}
	if status != "won" || points != 870 || rounds != 0 {
		t.Errorf("status %s, %d points, %d rounds synced; want won, 870, 0", status, points, rounds)
	}
}

// deaf loses the next reply of the database once armed, and the connection with it.
type deaf struct {
	net.Conn
	armed *atomic.Bool
}

func (c *deaf) Read(b []byte) (int, error) {
	n, err := c.Conn.Read(b)
	if n > 0 && c.armed.Swap(false) {
		c.Conn.Close()
		return 0, io.ErrUnexpectedEOF
	}
	return n, err
}

func TestAMoveSavedWithItsReplyLostIsNotPlayedAgain(t *testing.T) {
	var armed atomic.Bool
	s, admin, user := openVia(t, func(ctx context.Context, network, addr string) (net.Conn, error) {
		conn, err := (&net.Dialer{}).DialContext(ctx, network, addr)
		if err != nil {
			return nil, err
		}
		return &deaf{conn, &armed}, nil
	})
	ctx := context.Background()
	hint := func(p daily.Play) (daily.Play, error) {
		p.Hints++
		return p, nil
	}
	for i, move := range []func(daily.Play) (daily.Play, error){guessing("ARG"), hint, guessing("BRA")} {
		if _, _, err := s.Play(ctx, user, daily.Flag, 90024); err != nil {
			t.Fatal(err)
		}
		armed.Store(true)
		p, err := s.Update(ctx, user, daily.Flag, 90024, "BRA", move)
		if err != nil || armed.Load() {
			t.Fatalf("move %d: %+v %v, reply lost: %v", i, p, err, !armed.Load())
		}
	}
	p, _, err := s.Play(ctx, user, daily.Flag, 90024)
	if err != nil || !slices.Equal(p.Guesses, []string{"ARG", "BRA"}) || p.Hints != 1 || p.Status != daily.Won {
		t.Errorf("%+v %v", p, err)
	}
	var rounds int
	admin.QueryRow(ctx, "select count(*) from public.daily_rounds where user_id = $1", user).Scan(&rounds)
	if rounds != 1 {
		t.Errorf("%d rounds synced, want 1", rounds)
	}
}

func TestAnErasedAccountCannotPlayFromMemory(t *testing.T) {
	s, admin, user := open(t)
	ctx := context.Background()
	if _, err := s.Update(ctx, user, daily.Flag, 90025, "BRA", guessing("ARG")); err != nil {
		t.Fatal(err)
	}
	s.Play(ctx, user, daily.HotCold, 90025)
	if _, err := admin.Exec(ctx, "delete from auth.users where id = $1", user); err != nil {
		t.Fatal(err)
	}
	for _, mode := range []daily.Mode{daily.Flag, daily.HotCold} {
		// The second try has nothing remembered: both must fail alike.
		for range 2 {
			_, err := s.Update(ctx, user, mode, 90025, "BRA", guessing("CHL"))
			var pgErr *pgconn.PgError
			if !errors.As(err, &pgErr) || pgErr.Code != "23503" {
				t.Errorf("%s: %v, want a foreign key error", mode, err)
			}
		}
	}
	var plays int
	admin.QueryRow(ctx, "select count(*) from public.daily_plays where user_id = $1", user).Scan(&plays)
	if plays != 0 {
		t.Errorf("%d plays left of an erased account", plays)
	}
}
