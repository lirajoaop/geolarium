package store

import (
	"context"
	"errors"
	"reflect"
	"slices"
	"sync"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/lirajoaop/geolarium/server/internal/daily"
	"github.com/lirajoaop/geolarium/server/internal/geo"
)

// climbDay freezes the questions of a day: "Q1" to "Q5", each with one country a band.
func climbDay(t *testing.T, s *Postgres, day int) []geo.Question {
	t.Helper()
	questions, err := s.Questions(context.Background(), day, func() []geo.Question {
		return []geo.Question{
			{ID: "Q1", Bands: [5][]string{{"ARG"}, {"CHL"}, {"PER"}, {"BOL"}, {"PRY"}}},
			{ID: "Q2", Bands: [5][]string{{"FRA"}, {"DEU"}, {"ITA"}, {"ESP"}, {"PRT"}}},
			{ID: "Q3", Bands: [5][]string{{"JPN"}, {"CHN"}, {"KOR"}, {"PRK"}, {"MNG"}}},
			{ID: "Q4", Bands: [5][]string{{"EGY"}, {"LBY"}, {"TUN"}, {"DZA"}, {"MAR"}}},
			{ID: "Q5", Bands: [5][]string{{"USA"}, {"CAN"}, {"MEX"}, {"CUB"}, {"HTI"}}},
		}
	})
	if err != nil {
		t.Fatal(err)
	}
	return questions
}

func countries(t *testing.T) *geo.Geo {
	t.Helper()
	g, err := geo.Load()
	if err != nil {
		t.Fatal(err)
	}
	return g
}

// climbTo saves the climb a device holds.
func climbTo(t *testing.T, s *Postgres, user string, day int, held ...string) (daily.Climb, error) {
	t.Helper()
	questions, g := climbDay(t, s, day), countries(t)
	return s.UpdateClimb(context.Background(), user, day, questions, func(c daily.Climb) (daily.Climb, error) {
		return daily.AnswerClimb(c, questions, held, false, g)
	})
}

type climbRow struct {
	points   *int
	finished bool
	synced   *string
}

func readClimb(t *testing.T, admin *pgxpool.Pool, user string, day int) (r climbRow) {
	t.Helper()
	if err := admin.QueryRow(context.Background(),
		`select c.points, c.finished_at is not null,
		        (select r.round::text from public.daily_rounds r where r.user_id = c.user_id and r.mode = 'path' and r.day = c.day)
		 from public.daily_climbs c where c.user_id = $1 and c.day = $2`, user, day).Scan(&r.points, &r.finished, &r.synced); err != nil {
		t.Fatal(err)
	}
	return r
}

func TestQuestionsAreFrozenOnFirstUse(t *testing.T) {
	s, _, _ := open(t)
	ctx := context.Background()
	draws := make([][]geo.Question, 8)
	var wg sync.WaitGroup
	for i := range draws {
		wg.Add(1)
		go func() {
			defer wg.Done()
			// Instances of the service on different versions of the data.
			draws[i], _ = NewPostgres(s.pool).Questions(ctx, 90101, func() []geo.Question {
				q := geo.Question{ID: string(rune('A' + i)), Bands: [5][]string{{"ARG"}, {"CHL"}, {"PER"}, {"BOL"}, {"PRY"}}}
				return []geo.Question{q, q, q, q, q}
			})
		}()
	}
	wg.Wait()
	for _, draw := range draws {
		if len(draw) != 5 || !reflect.DeepEqual(draw, draws[0]) {
			t.Fatalf("callers saw different questions: %v", draws)
		}
	}
	again, err := s.Questions(ctx, 90101, func() []geo.Question { t.Error("drawn again"); return nil })
	if err != nil || !reflect.DeepEqual(again, draws[0]) {
		t.Fatalf("the questions changed to %v (%v)", again, err)
	}
}

func TestClimbLifecycle(t *testing.T) {
	s, admin, user := open(t)
	ctx := context.Background()
	const day = 90102
	if _, found, err := s.Climb(ctx, user, day); err != nil || found {
		t.Fatalf("a new player has no climb: found=%v err=%v", found, err)
	}
	// A refused first move leaves no climb behind.
	if _, err := climbTo(t, s, user, day, "XXX"); !errors.Is(err, daily.ErrUnknownCountry) {
		t.Fatalf("got %v", err)
	}
	if _, found, _ := s.Climb(ctx, user, day); found {
		t.Fatal("a refused answer began a climb")
	}

	held := []string{"PRY", "BRA", "JPN", "DZA", "HTI"}
	for n := 1; n <= 4; n++ {
		if _, err := climbTo(t, s, user, day, held[:n]...); err != nil {
			t.Fatal(err)
		}
	}
	if r := readClimb(t, admin, user, day); r.points != nil || r.finished || r.synced != nil {
		t.Fatalf("a climb in play: %+v", r)
	}
	for range 2 {
		c, err := climbTo(t, s, user, day, held...)
		if err != nil || !slices.Equal(c.Answers, held) || !slices.Equal(c.Bands, []int{5, 0, 1, 4, 5}) || c.Unranked {
			t.Fatalf("the fifth answer: %+v %v", c, err)
		}
	}
	r := readClimb(t, admin, user, day)
	if r.points == nil || *r.points != 600 || !r.finished {
		t.Errorf("a finished climb: %+v", r)
	}
	want := `{"bands": [5, null, 1, 4, 5], "answers": ["PRY", "BRA", "JPN", "DZA", "HTI"], "prompts": ["Q1", "Q2", "Q3", "Q4", "Q5"]}`
	if r.synced == nil || *r.synced != want {
		t.Errorf("the synced round is not %s", want)
	}
	stored, found, err := s.Climb(ctx, user, day)
	if err != nil || !found || !slices.Equal(stored.Answers, held) || !slices.Equal(stored.Bands, []int{5, 0, 1, 4, 5}) {
		t.Errorf("read back: %+v %v %v", stored, found, err)
	}
	if _, err := climbTo(t, s, user, day, "PRY", "BRA", "JPN", "DZA", "USA"); !errors.Is(err, daily.ErrAnswered) {
		t.Errorf("changing the last answer: %v", err)
	}
}

// Two devices of a player answer the same question at once: one answer is kept, and the other device hears so.
func TestTwoDevicesAnswerTheSameQuestion(t *testing.T) {
	s, _, user := open(t)
	const day = 90103
	if _, err := climbTo(t, s, user, day, "ARG"); err != nil {
		t.Fatal(err)
	}
	second := []string{"FRA", "DEU", "ITA", "ESP", "PRT", "BRA"}
	errs := make([]error, len(second))
	var wg sync.WaitGroup
	for i, id := range second {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, errs[i] = climbTo(t, s, user, day, "ARG", id)
		}()
	}
	wg.Wait()
	c, _, err := s.Climb(context.Background(), user, day)
	if err != nil || len(c.Answers) != 2 || c.Unranked {
		t.Fatalf("got %+v %v", c, err)
	}
	for i, id := range second {
		if won := id == c.Answers[1]; won != (errs[i] == nil) || (!won && !errors.Is(errs[i], daily.ErrAnswered)) {
			t.Errorf("%s answered with %s stored: %v", id, c.Answers[1], errs[i])
		}
	}
}

// The same request, sent again while the first is on its way, is one answer.
func TestARepeatedFirstAnswerIsOne(t *testing.T) {
	s, _, user := open(t)
	const day = 90104
	var wg sync.WaitGroup
	for range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if c, err := climbTo(t, s, user, day, "ARG"); err != nil || len(c.Answers) != 1 || c.Unranked {
				t.Errorf("got %+v %v", c, err)
			}
		}()
	}
	wg.Wait()
}

func TestAnUnrankedClimbHasNoPointsButIsSynced(t *testing.T) {
	s, admin, user := open(t)
	const day = 90105
	c, err := climbTo(t, s, user, day, "PRY", "PRT", "MNG", "MAR", "HTI")
	if err != nil || !c.Unranked || !c.Finished() {
		t.Fatalf("%+v %v", c, err)
	}
	if r := readClimb(t, admin, user, day); r.points != nil || !r.finished || r.synced == nil {
		t.Errorf("%+v", r)
	}
}

func TestAClimbStillEndsWhenThePlayerIsOverTheQuota(t *testing.T) {
	s, admin, user := open(t)
	ctx := context.Background()
	const day = 90106
	if _, err := climbTo(t, s, user, day, "PRY", "PRT", "MNG", "MAR"); err != nil {
		t.Fatal(err)
	}
	if _, err := admin.Exec(ctx,
		`insert into public.progress_events (user_id, id, body)
		 select $1, 'e' || g, jsonb_build_object('id', 'e' || g, 'kind', 'legacy')
		 from generate_series(1, 20000) g`, user); err != nil {
		t.Fatal(err)
	}
	if c, err := climbTo(t, s, user, day, "PRY", "PRT", "MNG", "MAR", "HTI"); err != nil || !c.Finished() {
		t.Fatalf("the last answer failed: %+v %v", c, err)
	}
	if r := readClimb(t, admin, user, day); !r.finished || r.synced != nil {
		t.Errorf("%+v", r)
	}
}

// The token of an account outlives it for a while.
func TestAnErasedAccountHasNoClimb(t *testing.T) {
	s, admin, user := open(t)
	ctx := context.Background()
	const day = 90107
	if _, err := climbTo(t, s, user, day, "ARG"); err != nil {
		t.Fatal(err)
	}
	if _, err := admin.Exec(ctx, "delete from auth.users where id = $1", user); err != nil {
		t.Fatal(err)
	}
	if _, err := climbTo(t, s, user, day, "ARG", "FRA"); !errors.Is(err, ErrNoAccount) {
		t.Errorf("got %v", err)
	}
	if _, found, err := s.Climb(ctx, user, day); err != nil || found {
		t.Errorf("the climb came back: %v %v", found, err)
	}
}
