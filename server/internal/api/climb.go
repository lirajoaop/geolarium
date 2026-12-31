package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strconv"

	"github.com/lirajoaop/geolarium/server/internal/daily"
	"github.com/lirajoaop/geolarium/server/internal/geo"
	"github.com/lirajoaop/geolarium/server/internal/store"
)

// The daily climb of signed-in players. It hides nothing: the browser knows
// the questions and the right answers, and shows a result without waiting. The
// server says which questions the day has and keeps one climb for all the
// devices of a player.

func (s *server) climbRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /v1/daily/climb", s.member(s.climb))
	mux.HandleFunc("POST /v1/daily/climb", s.member(s.answerClimb))
}

type climbJSON struct {
	// Prompts are the ids of the day's questions, in order.
	Prompts []string `json:"prompts"`
	Answers []string `json:"answers"`
	Bands   []*int   `json:"bands"`
	// Unranked is a climb that does not count for the groups.
	Unranked bool `json:"unranked"`
}

func replyClimb(w http.ResponseWriter, questions []geo.Question, c daily.Climb) {
	answers := c.Answers
	if answers == nil {
		answers = []string{}
	}
	reply(w, http.StatusOK, climbJSON{daily.QuestionIDs(questions), answers, c.BandsJSON(), c.Unranked})
}

// climbOpen checks the day of a request, by the rule of the other modes (see
// round): today, or yesterday to go on with a climb already begun, here or on
// the device. A refusal is answered.
func (s *server) climbOpen(w http.ResponseWriter, r *http.Request, user string, day, before int) bool {
	today := s.today()
	if day == today {
		return true
	}
	if day == today-1 {
		if before > 0 {
			return true
		}
		_, found, err := s.Climbs.Climb(r.Context(), user, day)
		if err != nil {
			s.internal(w, err)
			return false
		}
		if found {
			return true
		}
	}
	fail(w, http.StatusForbidden, "closed")
	return false
}

func (s *server) questions(r *http.Request, day int) ([]geo.Question, error) {
	return s.Climbs.Questions(r.Context(), day, func() []geo.Question { return daily.ClimbOfDay(s.Questions, day) })
}

// climb is the player's climb of a day as the server holds it, with no answers when they have not begun it.
func (s *server) climb(w http.ResponseWriter, r *http.Request, user string) {
	day, err := strconv.Atoi(r.URL.Query().Get("day"))
	if err != nil {
		fail(w, http.StatusBadRequest, "bad_request")
		return
	}
	if !s.climbOpen(w, r, user, day, 0) {
		return
	}
	questions, err := s.questions(r, day)
	if err != nil {
		s.internal(w, err)
		return
	}
	c, _, err := s.Climbs.Climb(r.Context(), user, day)
	if err != nil {
		s.internal(w, err)
		return
	}
	replyClimb(w, questions, c)
}

// answerClimb takes the climb as the device holds it after a new answer (see daily.AnswerClimb).
func (s *server) answerClimb(w http.ResponseWriter, r *http.Request, user string) {
	var req struct {
		Day     *int     `json:"day"`
		Prompts []string `json:"prompts"`
		Answers []string `json:"answers"`
		// Unranked tells that the device played part of it signed out.
		Unranked bool `json:"unranked"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10)).Decode(&req); err != nil || req.Day == nil || len(req.Answers) == 0 {
		fail(w, http.StatusBadRequest, "bad_request")
		return
	}
	if !s.climbOpen(w, r, user, *req.Day, len(req.Answers)-1) {
		return
	}
	questions, err := s.questions(r, *req.Day)
	if err != nil {
		s.internal(w, err)
		return
	}
	// A device on another version of the data may have drawn others.
	if !slices.Equal(req.Prompts, daily.QuestionIDs(questions)) {
		fail(w, http.StatusConflict, "other_questions")
		return
	}
	c, err := s.Climbs.UpdateClimb(r.Context(), user, *req.Day, questions, func(c daily.Climb) (daily.Climb, error) {
		return daily.AnswerClimb(c, questions, req.Answers, req.Unranked, s.Geo)
	})
	switch {
	case errors.Is(err, store.ErrNoAccount):
		fail(w, http.StatusUnauthorized, "unauthorized")
	case err != nil:
		if !ruleError(w, err) {
			s.internal(w, err)
		}
	default:
		replyClimb(w, questions, c)
	}
}
