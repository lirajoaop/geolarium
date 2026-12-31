// Package api is the daily server's HTTP surface. A guess goes to the server,
// which answers with clues (how far, which way, whether it hit) and keeps the
// answer to itself until the round ends.
package api

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/lirajoaop/geolarium/server/internal/auth"
	"github.com/lirajoaop/geolarium/server/internal/daily"
	"github.com/lirajoaop/geolarium/server/internal/geo"
	"github.com/lirajoaop/geolarium/server/internal/store"
)

// Config wires the server. Signed-in players get a round kept in Store;
// anonymous ones get the clues only, and nothing they do counts for a ranking.
type Config struct {
	Geo    *geo.Geo
	Store  store.Store
	Groups store.Groups
	Climbs store.Climbs
	Auth   auth.Verifier
	Flags  FlagSource
	// Questions are all the ones The Climb may ask, to draw the day's from.
	Questions      []geo.Question
	Secret         []byte
	Now            func() time.Time
	AllowedOrigins []string
	Limiter        *Limiter
	// WrongCodes limits the wrong invite codes of an account; the default is 10 at once, then one a minute.
	WrongCodes *Limiter
	// ClientIP names the caller for rate limiting; the default is the connection's address.
	ClientIP func(*http.Request) string
}

type server struct{ Config }

// New builds the handler.
func New(cfg Config) http.Handler {
	if cfg.ClientIP == nil {
		cfg.ClientIP = func(r *http.Request) string {
			host, _, err := net.SplitHostPort(r.RemoteAddr)
			if err != nil {
				return r.RemoteAddr
			}
			return host
		}
	}
	if cfg.WrongCodes == nil {
		cfg.WrongCodes = newWrongCodes()
	}
	s := &server{cfg}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) { w.Write([]byte("ok")) })
	mux.HandleFunc("POST /v1/daily/guess", s.limited(s.guess))
	mux.HandleFunc("POST /v1/daily/hint", s.limited(s.hint))
	mux.HandleFunc("POST /v1/daily/giveup", s.limited(s.giveUp))
	mux.HandleFunc("GET /v1/daily/state", s.limited(s.state))
	mux.HandleFunc("GET /v1/daily/flag", s.limited(s.flag))
	s.climbRoutes(mux)
	s.groupRoutes(mux)
	return s.cors(mux)
}

func (s *server) cors(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if origin := r.Header.Get("Origin"); origin != "" && slices.Contains(s.AllowedOrigins, origin) {
			h := w.Header()
			h.Set("Access-Control-Allow-Origin", origin)
			h.Set("Vary", "Origin")
			h.Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
			h.Set("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
			h.Set("Access-Control-Max-Age", "7200")
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *server) limited(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !s.Limiter.Allow(s.ClientIP(r)) {
			w.Header().Set("Retry-After", "10")
			fail(w, http.StatusTooManyRequests, "rate_limited")
			return
		}
		next(w, r)
	}
}

func fail(w http.ResponseWriter, status int, code string) {
	reply(w, status, map[string]string{"error": code})
}

func reply(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(body)
}

// user is the signed-in player's id, or "" for an anonymous one. A token that
// is sent but not valid is refused, not played as anonymous.
func (s *server) user(w http.ResponseWriter, r *http.Request) (string, bool) {
	header := r.Header.Get("Authorization")
	if header == "" {
		return "", true
	}
	token, ok := strings.CutPrefix(header, "Bearer ")
	if !ok {
		fail(w, http.StatusUnauthorized, "unauthorized")
		return "", false
	}
	id, err := s.Auth.Verify(token)
	if errors.Is(err, auth.ErrNoKeys) {
		s.internal(w, err)
		return "", false
	}
	if err != nil {
		fail(w, http.StatusUnauthorized, "unauthorized")
		return "", false
	}
	return id, true
}

type request struct {
	Mode  string `json:"mode"`
	Day   *int   `json:"day"`
	Guess string `json:"guess"`
	Hints int    `json:"hints"`
	// Prior is how many guesses the device holds before this move (see
	// daily.Align). A signed-in move must send it: missing, it is refused
	// rather than read as zero.
	Prior *int `json:"prior"`
}

func decode(w http.ResponseWriter, r *http.Request) (request, bool) {
	var req request
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10)).Decode(&req); err != nil {
		fail(w, http.StatusBadRequest, "bad_request")
		return req, false
	}
	return req, true
}

// move reads a guess, hint or surrender: who sends it, what it asks and which round, all checked.
func (s *server) move(w http.ResponseWriter, r *http.Request) (string, request, target, bool) {
	user, ok := s.user(w, r)
	if !ok {
		return "", request{}, target{}, false
	}
	req, ok := decode(w, r)
	if !ok {
		return "", request{}, target{}, false
	}
	if user != "" && (req.Prior == nil || *req.Prior < 0) {
		fail(w, http.StatusBadRequest, "bad_request")
		return "", request{}, target{}, false
	}
	prior := 0
	if req.Prior != nil {
		prior = *req.Prior
	}
	t, ok := s.round(w, r, req.Mode, req.Day, user, prior)
	return user, req, t, ok
}

// target is a round named by a request, checked.
type target struct {
	mode daily.Mode
	day  int
}

func (s *server) today() int { return daily.DayIndex(s.Now()) }

// round checks the mode and the day. Only today and yesterday can be asked
// about (never the future, whose answer is not to be probed). A signed-in
// player goes on with yesterday's round only when it was already begun: on
// the server, or on the device (prior guesses, played signed out, so the
// round turns unranked).
func (s *server) round(w http.ResponseWriter, r *http.Request, mode string, day *int, user string, prior int) (target, bool) {
	if !daily.ValidMode(mode) || day == nil {
		fail(w, http.StatusBadRequest, "bad_request")
		return target{}, false
	}
	t := target{daily.Mode(mode), *day}
	today := s.today()
	if t.day == today {
		return t, true
	}
	if t.day == today-1 {
		if user == "" || prior > 0 {
			return t, true
		}
		_, found, err := s.Store.Play(r.Context(), user, t.mode, t.day)
		if err != nil {
			s.internal(w, err)
			return target{}, false
		}
		if found {
			return t, true
		}
	}
	fail(w, http.StatusForbidden, "closed")
	return target{}, false
}

func (s *server) answer(ctx context.Context, t target) (string, error) {
	return s.Store.Answer(ctx, t.mode, t.day, func() string {
		return daily.Answer(s.Secret, s.Geo.IDs(), t.mode, t.day)
	})
}

func (s *server) internal(w http.ResponseWriter, err error) {
	slog.Error("request failed", "error", err)
	fail(w, http.StatusInternalServerError, "internal")
}

// ruleError answers a broken round rule; false when err is not one.
func ruleError(w http.ResponseWriter, err error) bool {
	switch {
	case errors.Is(err, daily.ErrRepeated):
		fail(w, http.StatusConflict, "repeated")
	case errors.Is(err, daily.ErrFinished):
		fail(w, http.StatusConflict, "finished")
	case errors.Is(err, daily.ErrNoHint):
		fail(w, http.StatusConflict, "no_hint")
	case errors.Is(err, daily.ErrAnswered):
		fail(w, http.StatusConflict, "answered")
	case errors.Is(err, daily.ErrUnknownCountry), errors.Is(err, daily.ErrBadClimb):
		fail(w, http.StatusBadRequest, "bad_request")
	default:
		return false
	}
	return true
}

type clue struct {
	Guess   string  `json:"guess"`
	Km      int     `json:"km"`
	Bearing float64 `json:"bearing"`
}

type outcome struct {
	clue
	Correct bool         `json:"correct"`
	Status  daily.Status `json:"status"`
	Target  *string      `json:"target"`
	Hints   int          `json:"hints"`
}

// revealed is the answer, once the round has ended.
func revealed(p daily.Play, answer string) *string {
	if p.Finished() {
		return &answer
	}
	return nil
}

func (s *server) guess(w http.ResponseWriter, r *http.Request) {
	user, req, t, ok := s.move(w, r)
	if !ok {
		return
	}
	if !s.Geo.Has(req.Guess) {
		fail(w, http.StatusBadRequest, "bad_request")
		return
	}
	answer, err := s.answer(r.Context(), t)
	if err != nil {
		s.internal(w, err)
		return
	}
	fb, err := daily.Clue(s.Geo, answer, req.Guess)
	if err != nil {
		ruleError(w, err)
		return
	}

	play := daily.Play{Guesses: []string{req.Guess}, Status: daily.Playing}
	if fb.Correct {
		play.Status = daily.Won
	}
	if user != "" {
		play, err = s.Store.Update(r.Context(), user, t.mode, t.day, answer, func(p daily.Play) (daily.Play, error) {
			next, _, err := daily.Guess(daily.Align(p, *req.Prior), answer, req.Guess, s.Geo)
			return next, err
		})
		if err != nil {
			if !ruleError(w, err) {
				s.internal(w, err)
			}
			return
		}
	}
	reply(w, http.StatusOK, outcome{
		clue:    clue{req.Guess, fb.Km, fb.Bearing},
		Correct: fb.Correct, Status: play.Status, Target: revealed(play, answer), Hints: play.Hints,
	})
}

func (s *server) hint(w http.ResponseWriter, r *http.Request) {
	user, req, t, ok := s.move(w, r)
	if !ok {
		return
	}
	count := req.Hints
	if user == "" && (count < 1 || count > daily.MaxHints) {
		fail(w, http.StatusBadRequest, "bad_request")
		return
	}
	answer, err := s.answer(r.Context(), t)
	if err != nil {
		s.internal(w, err)
		return
	}
	if user != "" {
		play, err := s.Store.Update(r.Context(), user, t.mode, t.day, answer, func(p daily.Play) (daily.Play, error) {
			return daily.TakeHint(daily.Align(p, *req.Prior), t.mode, *req.Prior, req.Hints)
		})
		if err != nil {
			if !ruleError(w, err) {
				s.internal(w, err)
			}
			return
		}
		count = play.Hints
	}
	hints, _ := s.Geo.Hints(answer, count)
	reply(w, http.StatusOK, map[string]any{"hints": hints})
}

func (s *server) giveUp(w http.ResponseWriter, r *http.Request) {
	user, req, t, ok := s.move(w, r)
	if !ok {
		return
	}
	answer, err := s.answer(r.Context(), t)
	if err != nil {
		s.internal(w, err)
		return
	}
	// An anonymous surrender is answered with the day's answer, since the
	// round ends on it (the result, the country card, the atlas, the share);
	// one call is enough to learn it. Anonymous rounds are never ranked
	// because the server keeps no state for them, so nothing they claim can
	// be checked; this call is not the reason. Signed-in players can be
	// probed the same way (ADR 2).
	play := daily.Play{Status: daily.Lost}
	if user != "" {
		play, err = s.Store.Update(r.Context(), user, t.mode, t.day, answer, func(p daily.Play) (daily.Play, error) {
			if p.Finished() {
				return p, daily.ErrFinished
			}
			return daily.GiveUp(daily.Align(p, *req.Prior)), nil
		})
		if err != nil {
			if !ruleError(w, err) {
				s.internal(w, err)
			}
			return
		}
	}
	reply(w, http.StatusOK, map[string]any{"status": play.Status, "target": answer})
}

// state is a signed-in player's round as the server holds it, for a device that has lost its copy.
func (s *server) state(w http.ResponseWriter, r *http.Request) {
	user, ok := s.user(w, r)
	if !ok {
		return
	}
	if user == "" {
		fail(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	var day *int
	if d, err := strconv.Atoi(r.URL.Query().Get("day")); err == nil {
		day = &d
	}
	t, ok := s.round(w, r, r.URL.Query().Get("mode"), day, user, 0)
	if !ok {
		return
	}
	play, found, err := s.Store.Play(r.Context(), user, t.mode, t.day)
	if err != nil {
		s.internal(w, err)
		return
	}
	if !found {
		reply(w, http.StatusOK, map[string]any{"status": "new"})
		return
	}
	answer, err := s.answer(r.Context(), t)
	if err != nil {
		s.internal(w, err)
		return
	}
	clues := make([]clue, 0, len(play.Guesses))
	for _, g := range play.Guesses {
		fb, err := daily.Clue(s.Geo, answer, g)
		if err != nil {
			s.internal(w, err)
			return
		}
		clues = append(clues, clue{g, fb.Km, fb.Bearing})
	}
	hints, _ := s.Geo.Hints(answer, play.Hints)
	reply(w, http.StatusOK, map[string]any{
		"status": play.Status, "guesses": clues, "hints": hints, "target": revealed(play, answer),
		"unranked": play.Unranked,
	})
}

// flag is the picture of today's Flag challenge. Its address says nothing about the country.
func (s *server) flag(w http.ResponseWriter, r *http.Request) {
	var day *int
	if d, err := strconv.Atoi(r.URL.Query().Get("day")); err == nil {
		day = &d
	}
	t, ok := s.round(w, r, string(daily.Flag), day, "", 0)
	if !ok {
		return
	}
	answer, err := s.answer(r.Context(), t)
	if err != nil {
		s.internal(w, err)
		return
	}
	iso2, _ := s.Geo.Iso2(answer)
	svg, err := s.Flags.Flag(r.Context(), iso2)
	if err != nil {
		s.internal(w, err)
		return
	}
	// The file names the country in its ids; the picture itself must not.
	svg = scrub(svg, iso2)
	h := w.Header()
	h.Set("Content-Type", "image/svg+xml")
	h.Set("Cache-Control", "no-store")
	// The page that shows it lives on another origin.
	h.Set("Cross-Origin-Resource-Policy", "cross-origin")
	w.Write(svg)
}
