package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/lirajoaop/geolarium/server/internal/auth"
	"github.com/lirajoaop/geolarium/server/internal/daily"
	"github.com/lirajoaop/geolarium/server/internal/geo"
)

var secret = []byte("test-secret-with-at-least-32-bytes!!")

// 12:00 in Brasília on 2026-06-01, day 151 of the challenge.
var now = time.Date(2026, 6, 1, 15, 0, 0, 0, time.UTC)

const today = 151

type fakeStore struct {
	mu      sync.Mutex
	answers map[string]string
	plays   map[string]daily.Play
	rounds  map[string]string
	down    error // what reading a play fails with
}

func newFakeStore() *fakeStore {
	return &fakeStore{answers: map[string]string{}, plays: map[string]daily.Play{}, rounds: map[string]string{}}
}

func key(a string, m daily.Mode, d int) string { return fmt.Sprintf("%s|%s|%d", a, m, d) }

func (s *fakeStore) Answer(_ context.Context, m daily.Mode, d int, derive func() string) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	k := key("", m, d)
	if _, ok := s.answers[k]; !ok {
		s.answers[k] = derive()
	}
	return s.answers[k], nil
}

func (s *fakeStore) Play(_ context.Context, u string, m daily.Mode, d int) (daily.Play, bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	p, ok := s.plays[key(u, m, d)]
	return p, ok, s.down
}

func (s *fakeStore) Update(_ context.Context, u string, m daily.Mode, d int, answer string,
	rule func(daily.Play) (daily.Play, error)) (daily.Play, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	cur := s.plays[key(u, m, d)]
	next, err := rule(cur)
	if err != nil {
		return cur, err
	}
	s.plays[key(u, m, d)] = next
	if next.Finished() && !cur.Finished() && !next.Unranked {
		s.rounds[key(u, m, d)] = string(next.RoundJSON(answer))
	}
	return next, nil
}

type fakeAuth map[string]string

func (f fakeAuth) Verify(token string) (string, error) {
	if u, ok := f[token]; ok {
		return u, nil
	}
	if token == "tok-unchecked" {
		return "", fmt.Errorf("%w: down", auth.ErrNoKeys)
	}
	return "", errors.New("bad token")
}

var _ auth.Verifier = fakeAuth{}

type fakeFlags struct{ asked []string }

func (f *fakeFlags) Flag(_ context.Context, iso2 string) ([]byte, error) {
	f.asked = append(f.asked, iso2)
	return []byte(`<svg id="flag-icons-` + iso2 + `"><g id="` + iso2 + `-a"/></svg>`), nil
}

type env struct {
	t      *testing.T
	h      http.Handler
	store  *fakeStore
	flags  *fakeFlags
	geo    *geo.Geo
	answer func(m daily.Mode, d int) string
}

func setup(t *testing.T, mutate ...func(*Config)) *env {
	t.Helper()
	g, err := geo.Load()
	if err != nil {
		t.Fatal(err)
	}
	st, fl := newFakeStore(), &fakeFlags{}
	cfg := Config{
		Geo: g, Store: st, Auth: fakeAuth{"tok-ana": "ana", "tok-bia": "bia"},
		Secret: secret, Now: func() time.Time { return now }, Flags: fl,
		AllowedOrigins: []string{"https://geolarium.test"},
		Limiter:        NewLimiter(1000, 1000),
	}
	for _, m := range mutate {
		m(&cfg)
	}
	return &env{t: t, h: New(cfg), store: st, flags: fl, geo: g,
		answer: func(m daily.Mode, d int) string { return daily.Answer(secret, g.IDs(), m, d) }}
}

type resp struct {
	code   int
	header http.Header
	body   map[string]any
	raw    string
}

func (e *env) call(method, path, token string, body any) resp {
	e.t.Helper()
	var r *http.Request
	if body != nil {
		b, _ := json.Marshal(body)
		r = httptest.NewRequest(method, path, bytes.NewReader(b))
	} else {
		r = httptest.NewRequest(method, path, nil)
	}
	if token != "" {
		r.Header.Set("Authorization", "Bearer "+token)
	}
	w := httptest.NewRecorder()
	e.h.ServeHTTP(w, r)
	out := resp{code: w.Code, header: w.Header(), raw: w.Body.String()}
	json.Unmarshal(w.Body.Bytes(), &out.body)
	return out
}

// guess plays as a device in step with the server: it sends as `prior` the guesses the server holds.
func (e *env) guess(token string, mode string, day int, id string) resp {
	prior := 0
	if user, ok := (fakeAuth{"tok-ana": "ana", "tok-bia": "bia"})[token]; ok {
		prior = len(e.store.plays[key(user, daily.Mode(mode), day)].Guesses)
	}
	return e.guessAfter(token, mode, day, id, prior)
}

func (e *env) guessAfter(token string, mode string, day int, id string, prior int) resp {
	return e.call("POST", "/v1/daily/guess", token, map[string]any{"mode": mode, "day": day, "guess": id, "prior": prior})
}

// wrong returns a country that is not the answer.
func (e *env) wrong(m daily.Mode, d int, skip ...string) string {
	for _, id := range e.geo.IDs() {
		if id == e.answer(m, d) {
			continue
		}
		taken := false
		for _, s := range skip {
			taken = taken || s == id
		}
		if !taken {
			return id
		}
	}
	e.t.Fatal("no country left")
	return ""
}

func TestAnonymousGuessGivesCluesAndHidesTheAnswer(t *testing.T) {
	e := setup(t)
	target := e.answer(daily.HotCold, today)
	miss := e.wrong(daily.HotCold, today)
	r := e.guess("", "hotcold", today, miss)
	if r.code != 200 || r.body["correct"] != false || r.body["status"] != "playing" {
		t.Fatalf("%d %s", r.code, r.raw)
	}
	if r.body["target"] != nil || strings.Contains(r.raw, target) {
		t.Errorf("a wrong guess leaked the answer: %s", r.raw)
	}
	km, _ := e.geo.Km(miss, target)
	if r.body["km"] != float64(km) {
		t.Errorf("km %v, want %d", r.body["km"], km)
	}
	win := e.guess("", "hotcold", today, target)
	if win.body["correct"] != true || win.body["status"] != "won" || win.body["target"] != target {
		t.Errorf("right guess: %s", win.raw)
	}
}

func TestRequestsAreValidated(t *testing.T) {
	e := setup(t)
	cases := []struct {
		name string
		r    resp
		want int
	}{
		{"unknown mode", e.guess("", "silhouette", today, "BRA"), 400},
		{"unknown country", e.guess("", "flag", today, "XXX"), 400},
		{"tomorrow", e.guess("", "flag", today+1, "BRA"), 403},
		{"two days ago", e.guess("", "flag", today-2, "BRA"), 403},
		{"negative day", e.guess("", "flag", -1, "BRA"), 403},
		{"bad json", e.call("POST", "/v1/daily/guess", "", "not an object"), 400},
		{"wrong method", e.call("GET", "/v1/daily/guess", "", nil), 405},
		{"unknown route", e.call("GET", "/v1/nope", "", nil), 404},
		{"signed in, no prior", e.call("POST", "/v1/daily/guess", "tok-ana", map[string]any{"mode": "flag", "day": today, "guess": "BRA"}), 400},
		{"signed in, negative prior", e.guessAfter("tok-ana", "flag", today, "BRA", -1), 400},
		{"signed in, surrender with no prior", e.call("POST", "/v1/daily/giveup", "tok-ana", map[string]any{"mode": "flag", "day": today}), 400},
		{"anonymous, no prior", e.call("POST", "/v1/daily/guess", "", map[string]any{"mode": "flag", "day": today, "guess": "BRA"}), 200},
	}
	for _, c := range cases {
		if c.r.code != c.want {
			t.Errorf("%s: %d %s, want %d", c.name, c.r.code, c.r.raw, c.want)
		}
	}
}

func TestTheFutureIsNeverAsked(t *testing.T) {
	e := setup(t)
	e.guess("", "flag", today+1, "BRA")
	e.call("GET", "/v1/daily/flag?day=152", "", nil)
	if len(e.store.answers) != 0 {
		t.Errorf("an answer for a future day was created: %v", e.store.answers)
	}
}

func TestSignedInRoundIsKeptByTheServer(t *testing.T) {
	e := setup(t)
	target := e.answer(daily.Flag, today)
	a := e.wrong(daily.Flag, today)
	b := e.wrong(daily.Flag, today, a)

	if r := e.guess("tok-ana", "flag", today, a); r.code != 200 {
		t.Fatalf("%d %s", r.code, r.raw)
	}
	if r := e.guess("tok-ana", "flag", today, a); r.code != 409 || r.body["error"] != "repeated" {
		t.Errorf("repeated guess: %d %s", r.code, r.raw)
	}
	e.guess("tok-ana", "flag", today, b)

	st := e.call("GET", "/v1/daily/state?mode=flag&day=151", "tok-ana", nil)
	guesses, _ := st.body["guesses"].([]any)
	if st.code != 200 || st.body["status"] != "playing" || len(guesses) != 2 || strings.Contains(st.raw, target) {
		t.Fatalf("state: %d %s", st.code, st.raw)
	}
	// Another player has their own round.
	other := e.call("GET", "/v1/daily/state?mode=flag&day=151", "tok-bia", nil)
	if other.body["status"] != "new" {
		t.Errorf("bia sees ana's round: %s", other.raw)
	}

	win := e.guess("tok-ana", "flag", today, target)
	if win.body["status"] != "won" || win.body["target"] != target {
		t.Fatalf("win: %s", win.raw)
	}
	if r := e.guess("tok-ana", "flag", today, e.wrong(daily.Flag, today, a, b)); r.code != 409 || r.body["error"] != "finished" {
		t.Errorf("guess after the end: %d %s", r.code, r.raw)
	}
	done := e.call("GET", "/v1/daily/state?mode=flag&day=151", "tok-ana", nil)
	if done.body["target"] != target || done.body["status"] != "won" {
		t.Errorf("finished state: %s", done.raw)
	}
	if e.store.rounds[key("ana", daily.Flag, today)] == "" {
		t.Error("the finished round was not handed to the sync")
	}
}

func TestAuthorization(t *testing.T) {
	e := setup(t)
	if r := e.guess("tok-nobody", "flag", today, "BRA"); r.code != 401 {
		t.Errorf("a bad token must be refused, not played as anonymous: %d", r.code)
	}
	if r := e.call("GET", "/v1/daily/state?mode=flag&day=151", "", nil); r.code != 401 {
		t.Errorf("state without a token: %d", r.code)
	}
}

// The server failing is not the player being signed out, nor the day being over.
func TestTheServersOwnFailuresAreNotRefusals(t *testing.T) {
	e := setup(t)
	if r := e.guess("tok-unchecked", "flag", today, "BRA"); r.code != 500 || r.body["error"] != "internal" {
		t.Errorf("a token that could not be checked: %d %s", r.code, r.raw)
	}
	e.store.down = errors.New("no database")
	if r := e.guess("tok-ana", "flag", today-1, "BRA"); r.code != 500 || r.body["error"] != "internal" {
		t.Errorf("yesterday's round that could not be read: %d %s", r.code, r.raw)
	}
}

func TestNewRoundsOnlyForToday(t *testing.T) {
	e := setup(t)
	if r := e.guess("tok-ana", "flag", today-1, "BRA"); r.code != 403 {
		t.Errorf("a new round of yesterday: %d %s", r.code, r.raw)
	}
	// A round started before midnight can be finished after it.
	e.store.plays[key("bia", daily.Flag, today-1)] = daily.Play{Guesses: []string{"ARG"}, Status: daily.Playing}
	target := e.answer(daily.Flag, today-1)
	if r := e.guess("tok-bia", "flag", today-1, target); r.code != 200 || r.body["status"] != "won" {
		t.Errorf("finishing yesterday's round: %d %s", r.code, r.raw)
	}
	// A round begun signed out before midnight goes on after signing in, unranked.
	r := e.call("POST", "/v1/daily/guess", "tok-ana", map[string]any{"mode": "flag", "day": today - 1, "guess": e.wrong(daily.Flag, today-1), "prior": 2})
	if r.code != 200 || r.body["status"] != "playing" {
		t.Fatalf("going on with a round begun on the device: %d %s", r.code, r.raw)
	}
	if !e.store.plays[key("ana", daily.Flag, today-1)].Unranked {
		t.Error("a round begun on the device must be unranked")
	}
}

func TestHintsOnlyInOvertime(t *testing.T) {
	e := setup(t)
	if r := e.call("POST", "/v1/daily/hint", "tok-ana", map[string]any{"mode": "flag", "day": today, "prior": len(e.store.plays[key("ana", daily.Flag, today)].Guesses)}); r.code != 409 || r.body["error"] != "no_hint" {
		t.Errorf("hint with no guesses: %d %s", r.code, r.raw)
	}
	var skip []string
	for i := 0; i < daily.Limit(daily.Flag); i++ {
		id := e.wrong(daily.Flag, today, skip...)
		skip = append(skip, id)
		e.guess("tok-ana", "flag", today, id)
	}
	r := e.call("POST", "/v1/daily/hint", "tok-ana", map[string]any{"mode": "flag", "day": today, "prior": len(e.store.plays[key("ana", daily.Flag, today)].Guesses)})
	hints, _ := r.body["hints"].([]any)
	if r.code != 200 || len(hints) != 1 || hints[0].(map[string]any)["kind"] != "region" {
		t.Fatalf("first hint: %d %s", r.code, r.raw)
	}
	r = e.call("POST", "/v1/daily/hint", "tok-ana", map[string]any{"mode": "flag", "day": today, "prior": len(e.store.plays[key("ana", daily.Flag, today)].Guesses)})
	if hints, _ = r.body["hints"].([]any); len(hints) != 2 {
		t.Errorf("second hint: %s", r.raw)
	}
	// The device never got the second one and asks for it again.
	r = e.call("POST", "/v1/daily/hint", "tok-ana", map[string]any{"mode": "flag", "day": today, "hints": 2, "prior": len(e.store.plays[key("ana", daily.Flag, today)].Guesses)})
	if hints, _ = r.body["hints"].([]any); r.code != 200 || len(hints) != 2 {
		t.Errorf("second hint again: %d %s", r.code, r.raw)
	}
	st := e.call("GET", "/v1/daily/state?mode=flag&day=151", "tok-ana", nil)
	if h, _ := st.body["hints"].([]any); len(h) != 2 {
		t.Errorf("state forgot the hints: %s", st.raw)
	}
}

func TestAnonymousHintsAreAskedByCount(t *testing.T) {
	e := setup(t)
	r := e.call("POST", "/v1/daily/hint", "", map[string]any{"mode": "flag", "day": today, "hints": 3})
	if h, _ := r.body["hints"].([]any); r.code != 200 || len(h) != 3 {
		t.Errorf("%d %s", r.code, r.raw)
	}
	if r := e.call("POST", "/v1/daily/hint", "", map[string]any{"mode": "flag", "day": today, "hints": 0}); r.code != 400 {
		t.Errorf("zero hints: %d", r.code)
	}
}

func TestGiveUpRevealsTheAnswerAndEndsTheRound(t *testing.T) {
	e := setup(t)
	target := e.answer(daily.HotCold, today)
	e.guess("tok-ana", "hotcold", today, e.wrong(daily.HotCold, today))
	r := e.call("POST", "/v1/daily/giveup", "tok-ana", map[string]any{"mode": "hotcold", "day": today, "prior": len(e.store.plays[key("ana", daily.HotCold, today)].Guesses)})
	if r.code != 200 || r.body["status"] != "lost" || r.body["target"] != target {
		t.Fatalf("%d %s", r.code, r.raw)
	}
	if g := e.guess("tok-ana", "hotcold", today, target); g.code != 409 {
		t.Errorf("won after giving up: %d", g.code)
	}
	// Anonymous players have no round to protect: the answer is simply told.
	if r := e.call("POST", "/v1/daily/giveup", "", map[string]any{"mode": "hotcold", "day": today}); r.body["target"] != target {
		t.Errorf("anonymous give up: %s", r.raw)
	}
}

func TestFlagImageIsTodaysAndNeverCached(t *testing.T) {
	e := setup(t)
	target := e.answer(daily.Flag, today)
	iso, _ := e.geo.Iso2(target)
	w := httptest.NewRecorder()
	e.h.ServeHTTP(w, httptest.NewRequest("GET", "/v1/daily/flag?day=151", nil))
	if w.Code != 200 || w.Header().Get("Content-Type") != "image/svg+xml" || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("%d %v", w.Code, w.Header())
	}
	if body := w.Body.String(); body != `<svg><g id="f-a"/></svg>` || strings.Contains(body, iso) {
		t.Errorf("the picture names the country: %q", body)
	}
	if r := e.call("GET", "/v1/daily/flag?day=152", "", nil); r.code != 403 {
		t.Errorf("tomorrow's flag: %d", r.code)
	}
}

func TestCORS(t *testing.T) {
	e := setup(t)
	pre := httptest.NewRequest("OPTIONS", "/v1/daily/guess", nil)
	pre.Header.Set("Origin", "https://geolarium.test")
	pre.Header.Set("Access-Control-Request-Method", "POST")
	w := httptest.NewRecorder()
	e.h.ServeHTTP(w, pre)
	if w.Code != 204 || w.Header().Get("Access-Control-Allow-Origin") != "https://geolarium.test" ||
		!strings.Contains(w.Header().Get("Access-Control-Allow-Headers"), "Authorization") ||
		w.Header().Get("Access-Control-Max-Age") != "7200" {
		t.Errorf("preflight: %d %v", w.Code, w.Header())
	}
	bad := httptest.NewRequest("POST", "/v1/daily/guess", strings.NewReader("{}"))
	bad.Header.Set("Origin", "https://evil.test")
	w = httptest.NewRecorder()
	e.h.ServeHTTP(w, bad)
	if w.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Error("an unknown origin was allowed")
	}
}

func TestRateLimitPerClient(t *testing.T) {
	e := setup(t, func(c *Config) { c.Limiter = NewLimiter(3, 0.0001) })
	var last int
	for i := 0; i < 5; i++ {
		last = e.guess("", "flag", today, "BRA").code
	}
	if last != 429 {
		t.Errorf("the fifth request got %d, want 429", last)
	}
}

func TestHealth(t *testing.T) {
	e := setup(t)
	if r := e.call("GET", "/healthz", "", nil); r.code != 200 {
		t.Errorf("%d", r.code)
	}
}

// Five guesses signed out, then sign in and win on the seventh: the server saw
// two of seven, so it must not hand its two-guess round to the sync, where it
// would replace the device's whole round.
func TestARoundBegunSignedOutIsNotHandedToTheSync(t *testing.T) {
	e := setup(t)
	target := e.answer(daily.Flag, today)
	var local []string
	for len(local) < 5 {
		local = append(local, e.wrong(daily.Flag, today, local...))
	}
	sixth := e.wrong(daily.Flag, today, local...)
	if r := e.guessAfter("tok-ana", "flag", today, sixth, 5); r.code != 200 {
		t.Fatalf("%d %s", r.code, r.raw)
	}
	win := e.guessAfter("tok-ana", "flag", today, target, 6)
	if win.code != 200 || win.body["status"] != "won" {
		t.Fatalf("%d %s", win.code, win.raw)
	}
	if got, ok := e.store.rounds[key("ana", daily.Flag, today)]; ok {
		t.Errorf("a partial round went to the sync: %s", got)
	}
	if !e.store.plays[key("ana", daily.Flag, today)].Unranked {
		t.Error("the partial round is still ranked")
	}
}

func TestGivingUpARoundBegunSignedOutIsNotHandedToTheSync(t *testing.T) {
	e := setup(t)
	r := e.call("POST", "/v1/daily/giveup", "tok-ana", map[string]any{"mode": "hotcold", "day": today, "prior": 3})
	if r.code != 200 || r.body["status"] != "lost" {
		t.Fatalf("%d %s", r.code, r.raw)
	}
	if got, ok := e.store.rounds[key("ana", daily.HotCold, today)]; ok {
		t.Errorf("an empty server round went to the sync over three local guesses: %s", got)
	}
}

// Two devices on one account: the second is behind when it plays, yet every
// guess it lacks is on the server, so the server's copy still goes to the sync.
func TestADeviceBehindTheServerKeepsTheRoundRanked(t *testing.T) {
	e := setup(t)
	target := e.answer(daily.Flag, today)
	first := e.wrong(daily.Flag, today)
	second := e.wrong(daily.Flag, today, first)
	e.guessAfter("tok-ana", "flag", today, first, 0)
	e.guessAfter("tok-ana", "flag", today, second, 1)
	win := e.guessAfter("tok-ana", "flag", today, target, 0)
	if win.code != 200 || win.body["status"] != "won" {
		t.Fatalf("%d %s", win.code, win.raw)
	}
	if e.store.plays[key("ana", daily.Flag, today)].Unranked {
		t.Error("a device behind the server made the round unranked")
	}
	if _, ok := e.store.rounds[key("ana", daily.Flag, today)]; !ok {
		t.Error("the whole round did not go to the sync")
	}
}

// Seven guesses signed out, then sign in: the server saw one, the device is past the limit.
func TestHintOnARoundBegunSignedOut(t *testing.T) {
	e := setup(t)
	var local []string
	for len(local) < daily.Limit(daily.Flag) {
		local = append(local, e.wrong(daily.Flag, today, local...))
	}
	if r := e.guessAfter("tok-ana", "flag", today, e.wrong(daily.Flag, today, local...), len(local)); r.code != 200 {
		t.Fatalf("%d %s", r.code, r.raw)
	}
	r := e.call("POST", "/v1/daily/hint", "tok-ana", map[string]any{"mode": "flag", "day": today, "hints": 3, "prior": len(local) + 1})
	if h, _ := r.body["hints"].([]any); r.code != 200 || len(h) != 3 {
		t.Fatalf("hint after a signed-out start: %d %s", r.code, r.raw)
	}
	st := e.call("GET", fmt.Sprintf("/v1/daily/state?mode=flag&day=%d", today), "tok-ana", nil)
	if st.body["unranked"] != true {
		t.Errorf("state does not say the round is partial: %s", st.raw)
	}
}

// Six guesses and two hints signed out, then sign in: the server saw none of them.
func TestAHintAskedForAgainOnARoundBegunSignedOut(t *testing.T) {
	e := setup(t)
	ask := func(hints int) resp {
		return e.call("POST", "/v1/daily/hint", "tok-ana",
			map[string]any{"mode": "flag", "day": today, "hints": hints, "prior": daily.Limit(daily.Flag)})
	}
	replies := map[int]string{}
	// The third and the fourth are each asked for twice.
	for _, n := range []int{3, 3, 4, 4} {
		r := ask(n)
		if h, _ := r.body["hints"].([]any); r.code != 200 || len(h) != n {
			t.Fatalf("hint %d: %d %s", n, r.code, r.raw)
		}
		if first, asked := replies[n]; asked && r.raw != first {
			t.Errorf("hint %d again: %s, want %s", n, r.raw, first)
		}
		replies[n] = r.raw
		if p := e.store.plays[key("ana", daily.Flag, today)]; p.Hints != n || !p.Unranked {
			t.Errorf("after hint %d: %+v", n, p)
		}
	}
	if r := ask(daily.MaxHints + 1); r.code != 409 || r.body["error"] != "no_hint" {
		t.Errorf("a hint past the last: %d %s", r.code, r.raw)
	}
	if p := e.store.plays[key("ana", daily.Flag, today)]; p.Hints != daily.MaxHints {
		t.Errorf("%d hints, want %d", p.Hints, daily.MaxHints)
	}
}
