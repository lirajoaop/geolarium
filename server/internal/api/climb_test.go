package api

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/lirajoaop/geolarium/server/internal/daily"
	"github.com/lirajoaop/geolarium/server/internal/geo"
	"github.com/lirajoaop/geolarium/server/internal/store"
)

type fakeClimbs struct {
	mu     sync.Mutex
	days   map[int][]geo.Question
	climbs map[string]daily.Climb
	err    error
	// updateErr fails only the update.
	updateErr error
}

func (f *fakeClimbs) Questions(_ context.Context, day int, draw func() []geo.Question) ([]geo.Question, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.days[day] == nil {
		f.days[day] = draw()
	}
	return f.days[day], f.err
}

func (f *fakeClimbs) Climb(_ context.Context, user string, day int) (daily.Climb, bool, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	c, found := f.climbs[key(user, daily.Path, day)]
	return c, found, f.err
}

func (f *fakeClimbs) UpdateClimb(_ context.Context, user string, day int, _ []geo.Question,
	rule func(daily.Climb) (daily.Climb, error)) (daily.Climb, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if err := errors.Join(f.err, f.updateErr); err != nil {
		return daily.Climb{}, err
	}
	c, err := rule(f.climbs[key(user, daily.Path, day)])
	if err == nil {
		f.climbs[key(user, daily.Path, day)] = c
	}
	return c, err
}

type climbEnv struct {
	*env
	climbs    *fakeClimbs
	questions []geo.Question
}

func withClimbs(t *testing.T, mutate ...func(*Config)) climbEnv {
	t.Helper()
	questions, err := geo.LoadQuestions()
	if err != nil {
		t.Fatal(err)
	}
	f := &fakeClimbs{days: map[int][]geo.Question{}, climbs: map[string]daily.Climb{}}
	return climbEnv{setup(t, append(mutate, func(c *Config) { c.Climbs, c.Questions = f, questions })...), f, questions}
}

// rarest is the rarest answers of a day's questions, one each.
func (e climbEnv) rarest(day int) []string {
	var ids []string
	for _, q := range daily.ClimbOfDay(e.questions, day) {
		i := slices.IndexFunc(q.Bands[4], func(id string) bool { return !slices.Contains(ids, id) })
		ids = append(ids, q.Bands[4][i])
	}
	return ids
}

func (e climbEnv) body(day int, answers ...string) map[string]any {
	return map[string]any{"day": day, "prompts": daily.QuestionIDs(daily.ClimbOfDay(e.questions, day)), "answers": answers}
}

func (e climbEnv) answer(token string, day int, answers ...string) resp {
	return e.call("POST", "/v1/daily/climb", token, e.body(day, answers...))
}

func (e climbEnv) state(token string, day int) resp {
	return e.call("GET", fmt.Sprintf("/v1/daily/climb?day=%d", day), token, nil)
}

func TestAClimbIsKeptByTheServer(t *testing.T) {
	e := withClimbs(t)
	fresh := e.state("tok-ana", today)
	if fresh.code != 200 || !strings.Contains(fresh.raw, `"answers":[],"bands":[],"unranked":false`) {
		t.Fatalf("a climb not begun: %d %s", fresh.code, fresh.raw)
	}
	if prompts, _ := fresh.body["prompts"].([]any); len(prompts) != 5 {
		t.Fatalf("the day's questions: %s", fresh.raw)
	}
	ids := e.rarest(today)
	// The third is wrong, and asked twice, as after a lost reply.
	ids[2] = "VAT"
	for _, n := range []int{1, 2, 3, 3, 4, 5} {
		r := e.answer("tok-ana", today, ids[:n]...)
		if r.code != 200 || len(r.body["answers"].([]any)) != n || r.body["unranked"] != false {
			t.Fatalf("answer %d: %d %s", n, r.code, r.raw)
		}
	}
	if st := e.state("tok-ana", today); !strings.Contains(st.raw, `"bands":[5,5,null,5,5]`) {
		t.Errorf("the climb ended as %s", st.raw)
	}
	// Another player has their own.
	if st := e.state("tok-bia", today); len(st.body["answers"].([]any)) != 0 {
		t.Errorf("bia sees %s", st.raw)
	}
}

func TestClimbRequestsAreValidated(t *testing.T) {
	e := withClimbs(t)
	ids := e.rarest(today)
	if r := e.answer("tok-ana", today, ids[0]); r.code != 200 {
		t.Fatalf("%d %s", r.code, r.raw)
	}
	other := e.body(today, ids[0], ids[1])
	other["prompts"] = daily.QuestionIDs(daily.ClimbOfDay(e.questions, today-1))
	huge := e.body(today, ids[0], ids[1])
	huge["padding"] = strings.Repeat("x", 1<<20)
	many := make([]string, 200)
	for i := range many {
		many[i] = "BRA"
	}
	post := func(token string, body any) resp { return e.call("POST", "/v1/daily/climb", token, body) }
	for _, c := range []struct {
		name string
		r    resp
		code int
		err  string
	}{
		{"signed out", e.answer("", today, ids[0]), 401, "unauthorized"},
		{"a forged token", e.answer("tok-forged", today, ids[0]), 401, "unauthorized"},
		{"reading signed out", e.state("", today), 401, "unauthorized"},
		{"tomorrow", e.answer("tok-ana", today+1, ids[0]), 403, "closed"},
		{"tomorrow, begun on the device", e.answer("tok-ana", today+1, ids...), 403, "closed"},
		{"reading tomorrow", e.state("tok-ana", today+1), 403, "closed"},
		{"yesterday, not begun", e.answer("tok-ana", today-1, e.rarest(today - 1)[0]), 403, "closed"},
		{"reading yesterday, not begun", e.state("tok-ana", today-1), 403, "closed"},
		{"two days ago", e.answer("tok-ana", today-2, e.rarest(today-2)...), 403, "closed"},
		{"changing an answer", e.answer("tok-ana", today, ids[1]), 409, "answered"},
		{"changing an answer behind a new one", e.answer("tok-ana", today, ids[1], ids[2]), 409, "answered"},
		{"a country already used", e.answer("tok-ana", today, ids[0], ids[0]), 409, "repeated"},
		{"an unknown country", e.answer("tok-ana", today, ids[0], "XXX"), 400, "bad_request"},
		{"questions of another day", post("tok-ana", other), 409, "other_questions"},
		{"no questions", post("tok-ana", map[string]any{"day": today, "answers": ids[:2]}), 409, "other_questions"},
		{"no answers", e.answer("tok-ana", today), 400, "bad_request"},
		{"no day", post("tok-ana", map[string]any{"answers": ids[:1]}), 400, "bad_request"},
		{"six answers", e.answer("tok-ana", today, append(slices.Clone(ids), "BRA")...), 400, "bad_request"},
		{"two hundred answers", e.answer("tok-ana", today, many...), 400, "bad_request"},
		{"a huge body", post("tok-ana", huge), 400, "bad_request"},
		{"not an object", post("tok-ana", "BRA"), 400, "bad_request"},
		{"reading no day", e.call("GET", "/v1/daily/climb", "tok-ana", nil), 400, "bad_request"},
	} {
		if c.r.code != c.code || c.r.body["error"] != c.err {
			t.Errorf("%s: %d %s, want %d %s", c.name, c.r.code, c.r.raw, c.code, c.err)
		}
	}
	if got := e.climbs.climbs; len(got) != 1 || !slices.Equal(got[key("ana", daily.Path, today)].Answers, ids[:1]) {
		t.Errorf("a refused request changed the climbs: %v", got)
	}
	if e.climbs.days[today+1] != nil || e.climbs.days[today-2] != nil {
		t.Error("the questions of a closed day were frozen")
	}
}

func TestAClimbBegunElsewhereIsUnranked(t *testing.T) {
	e := withClimbs(t)
	ids := e.rarest(today)
	if r := e.answer("tok-ana", today, ids[:3]...); r.code != 200 || r.body["unranked"] != true || len(r.body["answers"].([]any)) != 3 {
		t.Errorf("three answers at once: %d %s", r.code, r.raw)
	}
	if r := e.answer("tok-ana", today, ids[:4]...); r.body["unranked"] != true {
		t.Errorf("the next one: %s", r.raw)
	}
	signedOut := e.body(today, ids[0])
	signedOut["unranked"] = true
	if r := e.call("POST", "/v1/daily/climb", "tok-bia", signedOut); r.code != 200 || r.body["unranked"] != true {
		t.Errorf("a first answer given signed out: %d %s", r.code, r.raw)
	}
}

func TestAClimbBegunBeforeMidnightCanEnd(t *testing.T) {
	clock := now
	e := withClimbs(t, func(c *Config) { c.Now = func() time.Time { return clock } })
	ids := e.rarest(today)
	if r := e.answer("tok-ana", today, ids[0]); r.code != 200 {
		t.Fatalf("%d %s", r.code, r.raw)
	}
	clock = clock.AddDate(0, 0, 1)
	if r := e.answer("tok-ana", today, ids[:2]...); r.code != 200 || r.body["unranked"] != false {
		t.Errorf("begun here: %d %s", r.code, r.raw)
	}
	if r := e.state("tok-ana", today); r.code != 200 {
		t.Errorf("read the next day: %d %s", r.code, r.raw)
	}
	if r := e.answer("tok-bia", today, ids[:2]...); r.code != 200 || r.body["unranked"] != true {
		t.Errorf("begun on the device: %d %s", r.code, r.raw)
	}
	clock = clock.AddDate(0, 0, 1)
	if r := e.answer("tok-ana", today, ids[:3]...); r.code != 403 {
		t.Errorf("two days later: %d %s", r.code, r.raw)
	}
}

// The service was updated with new data in the middle of the day.
func TestTheQuestionsOfADayOutliveAChangeOfTheData(t *testing.T) {
	e := withClimbs(t)
	ids := e.rarest(today)
	e.answer("tok-ana", today, ids[0])
	newer := e.questions[1:]
	h := New(Config{Geo: e.geo, Store: e.store, Climbs: e.climbs, Questions: newer, Auth: fakeAuth{"tok-ana": "ana", "tok-bia": "bia"},
		Now: func() time.Time { return now }, Limiter: NewLimiter(1000, 1000)})
	e.h = h
	for token, answers := range map[string][]string{"tok-ana": ids[:2], "tok-bia": ids[:1]} {
		if r := e.answer(token, today, answers...); r.code != 200 || r.body["unranked"] != false {
			t.Errorf("%s: %d %s", token, r.code, r.raw)
		}
	}
}

// The day was frozen while the question could still be drawn.
func TestAClimbGoesOnWithAQuestionNoLongerDrawn(t *testing.T) {
	e := withClimbs(t)
	undrawn := slices.IndexFunc(e.questions, func(q geo.Question) bool { return q.Undrawn })
	if undrawn < 0 {
		t.Fatal("every question may be drawn")
	}
	frozen := slices.Clone(daily.ClimbOfDay(e.questions, today))
	frozen[0] = e.questions[undrawn]
	e.climbs.days[today] = frozen
	var ids []string
	for _, q := range frozen {
		i := slices.IndexFunc(q.Bands[4], func(id string) bool { return !slices.Contains(ids, id) })
		ids = append(ids, q.Bands[4][i])
		body := map[string]any{"day": today, "prompts": daily.QuestionIDs(frozen), "answers": ids}
		if r := e.call("POST", "/v1/daily/climb", "tok-ana", body); r.code != 200 {
			t.Fatalf("answer %d: %d %s", len(ids), r.code, r.raw)
		}
	}
	if st := e.state("tok-ana", today); !strings.Contains(st.raw, `"bands":[5,5,5,5,5],"unranked":false`) {
		t.Errorf("the climb ended as %s", st.raw)
	}
}

func TestClimbFailures(t *testing.T) {
	e := withClimbs(t)
	ids := e.rarest(today)
	e.climbs.err = errors.New("the database is down")
	for _, r := range []resp{e.state("tok-ana", today), e.answer("tok-ana", today, ids[0]), e.state("tok-ana", today-1)} {
		if r.code != 500 || strings.Contains(r.raw, "database") {
			t.Errorf("%d %s", r.code, r.raw)
		}
	}
	e.climbs.err, e.climbs.updateErr = nil, store.ErrNoAccount
	if r := e.answer("tok-ana", today, ids[0]); r.code != 401 || r.body["error"] != "unauthorized" {
		t.Errorf("an erased account: %d %s", r.code, r.raw)
	}
}

func TestClimbsShareTheRateLimit(t *testing.T) {
	e := withClimbs(t, func(c *Config) { c.Limiter = NewLimiter(1, 0) })
	if r := e.state("tok-ana", today); r.code != 200 {
		t.Fatalf("%d %s", r.code, r.raw)
	}
	if r := e.answer("tok-ana", today, e.rarest(today)[0]); r.code != 429 {
		t.Errorf("%d %s", r.code, r.raw)
	}
}
