package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/lirajoaop/geolarium/server/internal/daily"
	"github.com/lirajoaop/geolarium/server/internal/ranking"
	"github.com/lirajoaop/geolarium/server/internal/store"
	"golang.org/x/text/unicode/norm"
)

const (
	groupNameMin = 2
	groupNameMax = 40
)

// cleanName is a group's name as it is kept, by the rules of a nickname
// (src/engine/nickname.ts): single spaces, none at the ends, no invisible
// characters. False when it is too short or too long.
func cleanName(typed string) (string, bool) {
	visible := strings.Map(func(r rune) rune {
		switch {
		case unicode.IsSpace(r):
			return ' '
		case unicode.In(r, unicode.Cc, unicode.Cf):
			return -1
		}
		return r
	}, typed)
	name := strings.Join(strings.Fields(norm.NFC.String(visible)), " ")
	n := utf8.RuneCountInString(name)
	return name, n >= groupNameMin && n <= groupNameMax
}

// cleanCode reads a code as people type it: any case, with spaces or a dash.
func cleanCode(typed string) string {
	return strings.ToUpper(strings.NewReplacer(" ", "", "-", "").Replace(typed))
}

type groupJSON struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Code    string `json:"code"`
	Members int    `json:"members"`
	Owner   bool   `json:"owner"`
}

// groupError answers a refused group request; anything unforeseen is a 500.
func (s *server) groupError(w http.ResponseWriter, err error) {
	for _, refusal := range []struct {
		err    error
		status int
		code   string
	}{
		{store.ErrNoGroup, http.StatusNotFound, "no_group"},
		{store.ErrNoMember, http.StatusNotFound, "no_member"},
		{store.ErrNotOwner, http.StatusForbidden, "not_owner"},
		{store.ErrNoNickname, http.StatusConflict, "no_nickname"},
		{store.ErrGroupFull, http.StatusConflict, "group_full"},
		{store.ErrManyGroups, http.StatusConflict, "too_many_groups"},
	} {
		if errors.Is(err, refusal.err) {
			fail(w, refusal.status, refusal.code)
			return
		}
	}
	s.internal(w, err)
}

func (s *server) replyGroup(w http.ResponseWriter, status int, g store.Group, err error) {
	if err != nil {
		s.groupError(w, err)
		return
	}
	reply(w, status, groupJSON(g))
}

// member limits a request and lets only signed-in players through, with their id.
func (s *server) member(next func(w http.ResponseWriter, r *http.Request, user string)) http.HandlerFunc {
	return s.limited(func(w http.ResponseWriter, r *http.Request) {
		user, ok := s.user(w, r)
		if !ok {
			return
		}
		if user == "" {
			fail(w, http.StatusUnauthorized, "unauthorized")
			return
		}
		next(w, r, user)
	})
}

func (s *server) groupRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /v1/groups", s.member(s.listGroups))
	mux.HandleFunc("POST /v1/groups", s.member(s.createGroup))
	mux.HandleFunc("GET /v1/invites/{code}", s.member(s.invite))
	mux.HandleFunc("POST /v1/invites/{code}", s.member(s.join))
	mux.HandleFunc("GET /v1/groups/{group}/ranking", s.member(s.ranking))
	mux.HandleFunc("POST /v1/groups/{group}/code", s.member(s.newCode))
	mux.HandleFunc("DELETE /v1/groups/{group}/members/me", s.member(s.leave))
	mux.HandleFunc("DELETE /v1/groups/{group}/members/{member}", s.member(s.removeMember))
}

func (s *server) listGroups(w http.ResponseWriter, r *http.Request, user string) {
	groups, err := s.Groups.List(r.Context(), user)
	if err != nil {
		s.internal(w, err)
		return
	}
	list := make([]groupJSON, len(groups))
	for i, g := range groups {
		list[i] = groupJSON(g)
	}
	reply(w, http.StatusOK, map[string]any{"groups": list})
}

func (s *server) createGroup(w http.ResponseWriter, r *http.Request, user string) {
	var req struct {
		Name string `json:"name"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10)).Decode(&req); err != nil {
		fail(w, http.StatusBadRequest, "bad_request")
		return
	}
	name, ok := cleanName(req.Name)
	if !ok {
		fail(w, http.StatusBadRequest, "bad_name")
		return
	}
	g, err := s.Groups.Create(r.Context(), user, name)
	s.replyGroup(w, http.StatusCreated, g, err)
}

// invite shows what a code leads to, so the player knows the group before joining.
func (s *server) invite(w http.ResponseWriter, r *http.Request, user string) {
	i, err := s.Groups.Invite(r.Context(), user, cleanCode(r.PathValue("code")))
	if err != nil {
		s.groupError(w, err)
		return
	}
	reply(w, http.StatusOK, map[string]any{"name": i.Name, "members": i.Members, "joined": i.Joined})
}

func (s *server) join(w http.ResponseWriter, r *http.Request, user string) {
	g, err := s.Groups.Join(r.Context(), user, cleanCode(r.PathValue("code")))
	s.replyGroup(w, http.StatusOK, g, err)
}

func (s *server) newCode(w http.ResponseWriter, r *http.Request, user string) {
	g, err := s.Groups.NewCode(r.Context(), user, r.PathValue("group"))
	s.replyGroup(w, http.StatusOK, g, err)
}

func (s *server) leave(w http.ResponseWriter, r *http.Request, user string) {
	if err := s.Groups.Leave(r.Context(), user, r.PathValue("group")); err != nil {
		s.groupError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *server) removeMember(w http.ResponseWriter, r *http.Request, user string) {
	g, err := s.Groups.Remove(r.Context(), user, r.PathValue("group"), r.PathValue("member"))
	s.replyGroup(w, http.StatusOK, g, err)
}

type rowJSON struct {
	ID       string                       `json:"id"`
	Nickname *string                      `json:"nickname"`
	Title    *string                      `json:"title"`
	Gender   *string                      `json:"gender"`
	You      bool                         `json:"you"`
	Owner    bool                         `json:"owner"`
	Position int                          `json:"position"`
	Points   int                          `json:"points"`
	Rounds   map[daily.Mode]ranking.Round `json:"rounds,omitempty"`
}

// ranking is the group's table of today or of this week, as far as the player may see it (see ranking.Build).
func (s *server) ranking(w http.ResponseWriter, r *http.Request, user string) {
	asked := r.URL.Query().Get("period")
	if !ranking.ValidPeriod(asked) {
		fail(w, http.StatusBadRequest, "bad_request")
		return
	}
	period, today := ranking.Period(asked), s.today()
	first, last := ranking.Days(period, today)
	members, plays, err := s.Groups.Plays(r.Context(), user, r.PathValue("group"), first, last)
	if err != nil {
		s.groupError(w, err)
		return
	}
	table := ranking.Build(period, members, plays, user, today)
	rows := make([]rowJSON, len(table.Rows))
	for i, row := range table.Rows {
		rows[i] = rowJSON{
			ID: row.ID, Nickname: row.Nickname, Title: row.Title, Gender: row.Gender,
			You: row.You, Owner: row.Owner, Position: row.Position, Points: row.Points, Rounds: row.Rounds,
		}
	}
	reply(w, http.StatusOK, map[string]any{
		"period": period, "today": today, "first": first, "last": last, "open": table.Open, "members": rows,
	})
}
