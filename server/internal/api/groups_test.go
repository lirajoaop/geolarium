package api

import (
	"context"
	"errors"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/lirajoaop/geolarium/server/internal/daily"
	"github.com/lirajoaop/geolarium/server/internal/ranking"
	"github.com/lirajoaop/geolarium/server/internal/store"
)

// fakeGroups answers every request with what it holds, and keeps what it was asked.
type fakeGroups struct {
	group   store.Group
	list    []store.Group
	members []ranking.Member
	plays   []ranking.Play
	err     error
	asked   []any
}

func (f *fakeGroups) ask(args ...any) { f.asked = args }

func (f *fakeGroups) Create(_ context.Context, user, name string) (store.Group, error) {
	f.ask("create", user, name)
	return f.group, f.err
}
func (f *fakeGroups) List(_ context.Context, user string) ([]store.Group, error) {
	f.ask("list", user)
	return f.list, f.err
}
func (f *fakeGroups) Invite(_ context.Context, user, code string) (store.Invite, error) {
	f.ask("invite", user, code)
	return store.Invite{Name: f.group.Name, Members: f.group.Members}, f.err
}
func (f *fakeGroups) Join(_ context.Context, user, code string) (store.Group, error) {
	f.ask("join", user, code)
	return f.group, f.err
}
func (f *fakeGroups) Leave(_ context.Context, user, group string) error {
	f.ask("leave", user, group)
	return f.err
}
func (f *fakeGroups) Remove(_ context.Context, user, group, member string) (store.Group, error) {
	f.ask("remove", user, group, member)
	return f.group, f.err
}
func (f *fakeGroups) NewCode(_ context.Context, user, group string) (store.Group, error) {
	f.ask("code", user, group)
	return f.group, f.err
}
func (f *fakeGroups) Plays(_ context.Context, user, group string, first, last int) ([]ranking.Member, []ranking.Play, error) {
	f.ask("plays", user, group, first, last)
	return f.members, f.plays, f.err
}

func withGroups(t *testing.T) (*env, *fakeGroups) {
	f := &fakeGroups{group: store.Group{ID: "g1", Name: "Família", Code: "ABCD2345", Members: 2, Owner: true}}
	return setup(t, func(c *Config) { c.Groups = f }), f
}

var groupRequests = []struct {
	method, path string
	body         any
	code         int
	asked        []any
}{
	{"GET", "/v1/groups", nil, 200, []any{"list", "ana"}},
	{"POST", "/v1/groups", map[string]any{"name": "Família"}, 201, []any{"create", "ana", "Família"}},
	{"GET", "/v1/invites/ABCD2345", nil, 200, []any{"invite", "ana", "ABCD2345"}},
	{"POST", "/v1/invites/ABCD2345", nil, 200, []any{"join", "ana", "ABCD2345"}},
	{"GET", "/v1/groups/g1/ranking?period=day", nil, 200, []any{"plays", "ana", "g1", today, today}},
	{"POST", "/v1/groups/g1/code", nil, 200, []any{"code", "ana", "g1"}},
	{"DELETE", "/v1/groups/g1/members/me", nil, 204, []any{"leave", "ana", "g1"}},
	{"DELETE", "/v1/groups/g1/members/m2", nil, 200, []any{"remove", "ana", "g1", "m2"}},
}

func same(a, b []any) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func TestGroupRoutes(t *testing.T) {
	for _, c := range groupRequests {
		t.Run(c.method+" "+c.path, func(t *testing.T) {
			e, f := withGroups(t)
			for _, token := range []string{"", "tok-forged"} {
				if r := e.call(c.method, c.path, token, c.body); r.code != 401 || f.asked != nil {
					t.Fatalf("token %q: %d %s, asked %v", token, r.code, r.raw, f.asked)
				}
			}
			if r := e.call(c.method, c.path, "tok-ana", c.body); r.code != c.code || !same(f.asked, c.asked) {
				t.Errorf("%d %s, asked %v", r.code, r.raw, f.asked)
			}
			f.err = errors.New("the database is down")
			if r := e.call(c.method, c.path, "tok-ana", c.body); r.code != 500 || strings.Contains(r.raw, "database") {
				t.Errorf("failure: %d %s", r.code, r.raw)
			}
		})
	}
}

func TestGroupRefusals(t *testing.T) {
	e, f := withGroups(t)
	for _, c := range []struct {
		err  error
		code int
		name string
	}{
		{store.ErrNoGroup, 404, "no_group"},
		{store.ErrNoMember, 404, "no_member"},
		{store.ErrNotOwner, 403, "not_owner"},
		{store.ErrNoNickname, 409, "no_nickname"},
		{store.ErrGroupFull, 409, "group_full"},
		{store.ErrManyGroups, 409, "too_many_groups"},
	} {
		f.err = c.err
		if r := e.call("POST", "/v1/invites/ABCD2345", "tok-ana", nil); r.code != c.code || r.body["error"] != c.name {
			t.Errorf("%v: %d %s", c.err, r.code, r.raw)
		}
	}
}

func TestAGroupsNameIsCleaned(t *testing.T) {
	e, f := withGroups(t)
	for typed, want := range map[string]string{
		"  Os   da\tfirma ":        "Os da firma",
		"Fami\u0301lia":            "Família",
		"Ami\u200bgos\u202e":       "Amigos",
		strings.Repeat("á", 40):    strings.Repeat("á", 40),
		"\u00a0Turma\u00a0do bar ": "Turma do bar",
	} {
		if r := e.call("POST", "/v1/groups", "tok-ana", map[string]any{"name": typed}); r.code != 201 || f.asked[2] != want {
			t.Errorf("%q: %d, kept as %q", typed, r.code, f.asked[2])
		}
	}
	f.asked = nil
	for _, typed := range []string{"", " a ", "\u200b\u200b\u200b", strings.Repeat("a", 41)} {
		if r := e.call("POST", "/v1/groups", "tok-ana", map[string]any{"name": typed}); r.code != 400 || r.body["error"] != "bad_name" {
			t.Errorf("%q: %d %s", typed, r.code, r.raw)
		}
	}
	if r := e.call("POST", "/v1/groups", "tok-ana", map[string]any{"name": strings.Repeat("a", 2000)}); r.code != 400 {
		t.Errorf("a huge request: %d", r.code)
	}
	if f.asked != nil {
		t.Errorf("a refused name went on: %v", f.asked)
	}
}

func TestACodeIsReadAsPeopleTypeIt(t *testing.T) {
	e, f := withGroups(t)
	for _, typed := range []string{"abcd2345", "ABCD-2345", "%20abcd%202345"} {
		if e.call("GET", "/v1/invites/"+typed, "tok-ana", nil); f.asked[2] != "ABCD2345" {
			t.Errorf("%q read as %q", typed, f.asked[2])
		}
	}
}

func TestGroupsAreListedAsAnArray(t *testing.T) {
	e, f := withGroups(t)
	if r := e.call("GET", "/v1/groups", "tok-ana", nil); strings.TrimSpace(r.raw) != `{"groups":[]}` {
		t.Errorf("no groups: %s", r.raw)
	}
	f.list = []store.Group{f.group}
	want := `{"groups":[{"id":"g1","name":"Família","code":"ABCD2345","members":2,"owner":true}]}`
	if r := e.call("GET", "/v1/groups", "tok-ana", nil); strings.TrimSpace(r.raw) != want {
		t.Errorf("one group: %s", r.raw)
	}
}

func TestTheRankingTellsNoSecret(t *testing.T) {
	e, f := withGroups(t)
	name := func(s string) *string { return &s }
	points := func(n int) *int { return &n }
	f.members = []ranking.Member{
		{ID: "m1", User: "ana", Nickname: name("Ana")},
		{ID: "m2", User: "bia", Nickname: name("Bia"), Title: name("firstColour"), Gender: name("f")},
	}
	f.plays = []ranking.Play{
		{User: "bia", Mode: daily.Flag, Day: today, Status: daily.Won, Guesses: 2, Points: points(870)},
		{User: "bia", Mode: daily.HotCold, Day: today, Status: daily.Won, Guesses: 3, Points: points(777)},
		{User: "ana", Mode: daily.HotCold, Day: today, Status: daily.Won, Guesses: 1, Points: points(1000)},
	}
	r := e.call("GET", "/v1/groups/g1/ranking?period=day", "tok-ana", nil)
	want := `{"first":151,"last":151,"members":[` +
		`{"id":"m1","nickname":"Ana","title":null,"gender":null,"you":true,"owner":true,"position":1,"points":1000,"rounds":{"hotcold":{"points":1000,"guesses":1}}},` +
		`{"id":"m2","nickname":"Bia","title":"firstColour","gender":"f","you":false,"owner":false,"position":2,"points":777,"rounds":{"flag":{"points":null,"guesses":null},"hotcold":{"points":777,"guesses":3}}}` +
		`],"open":{"flag":false,"hotcold":true},"period":"day","today":151}`
	if r.code != 200 || strings.TrimSpace(r.raw) != want {
		t.Errorf("day: %d\n got %s\nwant %s", r.code, r.raw, want)
	}

	// The account's id never leaves the server, and the week adds no round of a closed mode.
	week := e.call("GET", "/v1/groups/g1/ranking?period=week", "tok-ana", nil)
	first, last := daily.Week(today)
	if !same(f.asked, []any{"plays", "ana", "g1", first, last}) {
		t.Errorf("the week asked for %v", f.asked)
	}
	for _, leak := range []string{`"ana"`, `"bia"`, "870", "1647", "rounds"} {
		if strings.Contains(week.raw, leak) {
			t.Errorf("the week tells %s: %s", leak, week.raw)
		}
	}
	for _, period := range []string{"", "year"} {
		if r := e.call("GET", "/v1/groups/g1/ranking?period="+period, "tok-ana", nil); r.code != 400 {
			t.Errorf("period %q: %d", period, r.code)
		}
	}
}

func TestGroupsAreRateLimitedAndOpenToTheSite(t *testing.T) {
	f := &fakeGroups{}
	e := setup(t, func(c *Config) { c.Groups, c.Limiter = f, NewLimiter(0, 2) })
	for range 2 {
		e.call("GET", "/v1/invites/ABCD2345", "tok-ana", nil)
	}
	if r := e.call("GET", "/v1/invites/ABCD2345", "tok-ana", nil); r.code != 429 {
		t.Errorf("a third try at a code: %d", r.code)
	}

	pre := httptest.NewRequest("OPTIONS", "/v1/groups/g1/members/me", nil)
	pre.Header.Set("Origin", "https://geolarium.test")
	pre.Header.Set("Access-Control-Request-Method", "DELETE")
	w := httptest.NewRecorder()
	e.h.ServeHTTP(w, pre)
	if w.Code != 204 || !strings.Contains(w.Header().Get("Access-Control-Allow-Methods"), "DELETE") {
		t.Errorf("preflight: %d %v", w.Code, w.Header())
	}
}
