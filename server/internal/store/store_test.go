package store

import (
	"context"
	"errors"
	"net"
	"os"
	"slices"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/lirajoaop/geolarium/server/internal/daily"
)

// These tests run against a real Postgres with the migrations applied
// (`npx supabase start`, then TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55322/postgres).
// Connections act as the daily_server role, so they also prove its grants are enough.
func open(t *testing.T) (*Postgres, *pgxpool.Pool, string) {
	t.Helper()
	return openVia(t, nil)
}

// openVia is open with a dialer of the test's own.
func openVia(t *testing.T, dial pgconn.DialFunc) (*Postgres, *pgxpool.Pool, string) {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		if os.Getenv("CI") != "" {
			t.Fatal("TEST_DATABASE_URL is not set: in CI these tests must run, not be skipped")
		}
		t.Skip("TEST_DATABASE_URL is not set")
	}
	ctx := context.Background()
	admin, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(admin.Close)

	cfg, err := pgxpool.ParseConfig(url)
	if err != nil {
		t.Fatal(err)
	}
	Configure(cfg)
	if dial != nil {
		cfg.ConnConfig.DialFunc = dial
	}
	cfg.AfterConnect = func(ctx context.Context, c *pgx.Conn) error {
		_, err := c.Exec(ctx, "set role daily_server")
		return err
	}
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)

	user := uuid.NewString()
	if _, err := admin.Exec(ctx, "insert into auth.users (id, email) values ($1, $2)", user, user+"@example.com"); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		admin.Exec(ctx, "delete from auth.users where id = $1", user)
		admin.Exec(ctx, "delete from public.daily_answers where day >= 90000")
		admin.Exec(ctx, "delete from public.daily_climb_days where day >= 90000")
	})
	return NewPostgres(pool), admin, user
}

func TestAnswerIsFrozenOnFirstUse(t *testing.T) {
	s, _, _ := open(t)
	ctx := context.Background()
	first, err := s.Answer(ctx, daily.Flag, 90001, func() string { return "BRA" })
	if err != nil || first != "BRA" {
		t.Fatalf("got %q, %v", first, err)
	}
	// Another instance, or this one restarted, remembers nothing of its own.
	other := NewPostgres(s.pool)
	for range 2 {
		again, err := other.Answer(ctx, daily.Flag, 90001, func() string { return "ARG" })
		if err != nil || again != "BRA" {
			t.Fatalf("the answer changed to %q (%v)", again, err)
		}
	}
}

// trips counts the round trips to the database: a write after a read begins one.
type trips struct {
	net.Conn
	count   *atomic.Int32
	waiting atomic.Bool
}

func (c *trips) Write(b []byte) (int, error) {
	if !c.waiting.Swap(true) {
		c.count.Add(1)
	}
	return c.Conn.Write(b)
}

func (c *trips) Read(b []byte) (int, error) {
	n, err := c.Conn.Read(b)
	if n > 0 {
		c.waiting.Store(false)
	}
	return n, err
}

// The service and the database are far apart, so each round trip of a guess is time the player waits.
func TestAGuessTakesOneRoundTrip(t *testing.T) {
	var count atomic.Int32
	s, _, user := openVia(t, func(ctx context.Context, network, addr string) (net.Conn, error) {
		conn, err := (&net.Dialer{}).DialContext(ctx, network, addr)
		if err != nil {
			return nil, err
		}
		return &trips{Conn: conn, count: &count}, nil
	})
	ctx := context.Background()
	guess := func(day int, id string, status daily.Status) {
		t.Helper()
		answer, err := s.Answer(ctx, daily.Flag, day, func() string { return "BRA" })
		if err != nil {
			t.Fatal(err)
		}
		if _, err := s.Update(ctx, user, daily.Flag, day, answer, func(p daily.Play) (daily.Play, error) {
			p.Guesses, p.Status = append(p.Guesses, id), status
			return p, nil
		}); err != nil {
			t.Fatal(err)
		}
	}
	// The first round prepares the statements of the connection and reads the answer of the second one.
	guess(90010, "ARG", daily.Playing)
	guess(90010, "BRA", daily.Won)
	guess(90011, "ARG", daily.Playing)

	// Players pause between guesses for longer than the pool trusts an idle connection.
	time.Sleep(1100 * time.Millisecond)
	tripsOf := func(what string, want int32, move func()) {
		t.Helper()
		count.Store(0)
		move()
		if n := count.Load(); n != want {
			t.Errorf("%s took %d round trips, want %d", what, n, want)
		}
	}
	tripsOf("a guess", 1, func() { guess(90011, "CHL", daily.Playing) })
	tripsOf("the guess that ends the round", 1, func() { guess(90011, "BRA", daily.Won) })

	if _, _, err := s.Play(ctx, user, daily.HotCold, 90011); err != nil {
		t.Fatal(err)
	}
	tripsOf("the first guess of a round looked at before", 1, func() {
		if _, err := s.Update(ctx, user, daily.HotCold, 90011, "BRA", guessing("ARG")); err != nil {
			t.Fatal(err)
		}
	})
	s.plays.forget(playKey{user, daily.HotCold, 90011})
	tripsOf("a guess on a round not remembered", 2, func() {
		if _, err := s.Update(ctx, user, daily.HotCold, 90011, "BRA", guessing("CHL")); err != nil {
			t.Fatal(err)
		}
	})
}

func TestAGuessSurvivesALostConnection(t *testing.T) {
	s, admin, user := open(t)
	ctx := context.Background()
	guess := func(id string) (daily.Play, error) {
		return s.Update(ctx, user, daily.Flag, 90012, "BRA", func(p daily.Play) (daily.Play, error) {
			p.Guesses, p.Status = append(p.Guesses, id), daily.Playing
			return p, nil
		})
	}
	if _, err := guess("ARG"); err != nil {
		t.Fatal(err)
	}
	// Three connections just used die together, as when the pooler restarts.
	var held []*pgxpool.Conn
	for range 3 {
		conn, err := s.pool.Acquire(ctx)
		if err != nil {
			t.Fatal(err)
		}
		held = append(held, conn)
	}
	for _, conn := range held {
		var died bool
		pid := conn.Conn().PgConn().PID()
		if err := admin.QueryRow(ctx, "select pg_terminate_backend($1, 5000)", pid).Scan(&died); err != nil || !died {
			t.Fatalf("the connection was not closed: %v %v", died, err)
		}
	}
	for _, conn := range held {
		conn.Release()
	}
	p, err := guess("CHL")
	if err != nil || !slices.Equal(p.Guesses, []string{"ARG", "CHL"}) {
		t.Fatalf("the guess after the loss: %+v %v", p, err)
	}
}

func TestARefusedMoveLeavesTheConnectionUsable(t *testing.T) {
	s, _, user := open(t)
	ctx := context.Background()
	boom := errors.New("rule broke")
	for range 3 {
		if _, err := s.Update(ctx, user, daily.Flag, 90013, "BRA", func(p daily.Play) (daily.Play, error) {
			return p, boom
		}); !errors.Is(err, boom) {
			t.Fatalf("got %v", err)
		}
	}
	if _, found, err := s.Play(ctx, user, daily.Flag, 90013); err != nil || found {
		t.Fatalf("a refused first move left a round behind: found=%v err=%v", found, err)
	}
	if n := s.pool.Stat().NewConnsCount(); n > 2 {
		t.Errorf("%d connections opened: refused moves are not giving theirs back", n)
	}
}

func TestConcurrentFirstUseAgrees(t *testing.T) {
	s, _, _ := open(t)
	ctx := context.Background()
	answers := make([]string, 8)
	var wg sync.WaitGroup
	for i := range answers {
		wg.Add(1)
		go func() {
			defer wg.Done()
			answers[i], _ = s.Answer(ctx, daily.HotCold, 90002, func() string { return string(rune('A'+i)) + "XX" })
		}()
	}
	wg.Wait()
	for _, a := range answers {
		if a != answers[0] || a == "" {
			t.Fatalf("callers saw different answers: %v", answers)
		}
	}
}

func TestPlayLifecycle(t *testing.T) {
	s, admin, user := open(t)
	ctx := context.Background()

	if _, found, err := s.Play(ctx, user, daily.Flag, 90003); err != nil || found {
		t.Fatalf("a new player has no play: found=%v err=%v", found, err)
	}

	p, err := s.Update(ctx, user, daily.Flag, 90003, "BRA", func(p daily.Play) (daily.Play, error) {
		p.Guesses, p.Status = append(p.Guesses, "ARG"), daily.Playing
		return p, nil
	})
	if err != nil || len(p.Guesses) != 1 {
		t.Fatalf("first update: %+v %v", p, err)
	}
	var rounds int
	admin.QueryRow(ctx, "select count(*) from public.daily_rounds where user_id = $1", user).Scan(&rounds)
	if rounds != 0 {
		t.Fatal("a round in play was handed to the sync")
	}

	// A failing rule leaves the play as it was.
	boom := errors.New("rule broke")
	if _, err := s.Update(ctx, user, daily.Flag, 90003, "BRA", func(p daily.Play) (daily.Play, error) {
		p.Guesses = append(p.Guesses, "CHL")
		return p, boom
	}); !errors.Is(err, boom) {
		t.Fatalf("got %v", err)
	}
	got, found, err := s.Play(ctx, user, daily.Flag, 90003)
	if err != nil || !found || len(got.Guesses) != 1 {
		t.Fatalf("a failed update changed the play: %+v %v %v", got, found, err)
	}

	// Winning finishes the play and hands the round to the sync, once.
	win := func(p daily.Play) (daily.Play, error) {
		p.Guesses, p.Status = append(p.Guesses, "BRA"), daily.Won
		return p, nil
	}
	if _, err := s.Update(ctx, user, daily.Flag, 90003, "BRA", win); err != nil {
		t.Fatal(err)
	}
	var body string
	if err := admin.QueryRow(ctx,
		"select round::text from public.daily_rounds where user_id = $1 and mode = 'flag' and day = 90003", user).Scan(&body); err != nil {
		t.Fatal(err)
	}
	if want := `{"hints": 0, "status": "won", "target": "BRA", "guesses": ["ARG", "BRA"]}`; body != want {
		t.Errorf("round %s, want %s", body, want)
	}
	var finished bool
	admin.QueryRow(ctx, "select finished_at is not null from public.daily_plays where user_id = $1 and day = 90003", user).Scan(&finished)
	if !finished {
		t.Error("finished_at was not set")
	}
}

func TestConcurrentGuessesDoNotLoseOne(t *testing.T) {
	s, _, user := open(t)
	ctx := context.Background()
	ids := []string{"AAA", "BBB", "CCC", "DDD", "EEE", "FFF"}
	var wg sync.WaitGroup
	for _, id := range ids {
		wg.Add(1)
		go func() {
			defer wg.Done()
			s.Update(ctx, user, daily.HotCold, 90004, "ZZZ", func(p daily.Play) (daily.Play, error) {
				p.Guesses, p.Status = append(p.Guesses, id), daily.Playing
				return p, nil
			})
		}()
	}
	wg.Wait()
	p, _, _ := s.Play(ctx, user, daily.HotCold, 90004)
	if len(p.Guesses) != len(ids) {
		t.Fatalf("kept %d of %d guesses: %v", len(p.Guesses), len(ids), p.Guesses)
	}
}

func TestAnUnrankedRoundIsNotHandedToTheSync(t *testing.T) {
	s, admin, user := open(t)
	ctx := context.Background()
	p, err := s.Update(ctx, user, daily.Flag, 90005, "BRA", func(p daily.Play) (daily.Play, error) {
		p.Guesses, p.Status, p.Unranked = append(p.Guesses, "BRA"), daily.Won, true
		return p, nil
	})
	if err != nil || p.Status != daily.Won {
		t.Fatalf("%+v %v", p, err)
	}
	var rounds int
	admin.QueryRow(ctx, "select count(*) from public.daily_rounds where user_id = $1", user).Scan(&rounds)
	if rounds != 0 {
		t.Error("an unranked round went to the sync")
	}
	got, _, _ := s.Play(ctx, user, daily.Flag, 90005)
	if !got.Unranked {
		t.Error("the play forgot it is unranked")
	}
}

func TestARoundStillEndsWhenThePlayerIsOverTheQuota(t *testing.T) {
	s, admin, user := open(t)
	ctx := context.Background()
	// Fill the player's rows to the cap (20000), so one more is refused.
	if _, err := admin.Exec(ctx,
		`insert into public.progress_events (user_id, id, body)
		 select $1, 'e' || g, jsonb_build_object('id', 'e' || g, 'kind', 'legacy')
		 from generate_series(1, 20000) g`, user); err != nil {
		t.Fatal(err)
	}
	p, err := s.Update(ctx, user, daily.Flag, 90006, "BRA", func(p daily.Play) (daily.Play, error) {
		p.Guesses, p.Status = append(p.Guesses, "BRA"), daily.Won
		return p, nil
	})
	if err != nil || p.Status != daily.Won {
		t.Fatalf("the winning guess failed: %+v %v", p, err)
	}
	got, found, _ := s.Play(ctx, user, daily.Flag, 90006)
	if !found || got.Status != daily.Won {
		t.Errorf("the play was not saved as won: %+v", got)
	}
	var rounds int
	admin.QueryRow(ctx, "select count(*) from public.daily_rounds where user_id = $1", user).Scan(&rounds)
	if rounds != 0 {
		t.Errorf("%d rounds synced past the quota", rounds)
	}
}

func TestPointsAreFrozenWhenARankedRoundEnds(t *testing.T) {
	s, admin, user := open(t)
	ctx := context.Background()
	points := func(day int) (n *int) {
		t.Helper()
		if err := admin.QueryRow(ctx, "select points from public.daily_plays where user_id = $1 and day = $2", user, day).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	end := func(day int, status daily.Status, unranked bool, guesses ...string) {
		t.Helper()
		if _, err := s.Update(ctx, user, daily.Flag, day, "BRA", func(p daily.Play) (daily.Play, error) {
			p.Guesses, p.Status, p.Unranked = guesses, status, unranked
			return p, nil
		}); err != nil {
			t.Fatal(err)
		}
	}

	end(90007, daily.Playing, false, "ARG")
	if got := points(90007); got != nil {
		t.Errorf("a round in play has %d points", *got)
	}
	end(90007, daily.Won, false, "ARG", "BRA")
	if got := points(90007); got == nil || *got != 870 {
		t.Errorf("won on the second guess: %v points, want 870", got)
	}
	// Whatever is written to a finished round later, its points stay.
	end(90007, daily.Won, false, "ARG", "CHL", "BRA")
	if got := points(90007); got == nil || *got != 870 {
		t.Errorf("the points of a finished round changed to %v", got)
	}

	end(90008, daily.Lost, false, "ARG")
	if got := points(90008); got == nil || *got != 0 {
		t.Errorf("a lost round has %v points, want 0", got)
	}
	end(90009, daily.Won, true, "BRA")
	if got := points(90009); got != nil {
		t.Errorf("an unranked round has %d points", *got)
	}
}
