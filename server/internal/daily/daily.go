// Package daily holds the rules of the daily challenge, the part the client
// must not decide: which country is today's, whether a guess hit, and what a
// round may do next. It has no I/O.
package daily

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"math/rand/v2"
	"slices"
	"strconv"
	"time"
	// The time zone database travels with the binary: a minimal container has none.
	_ "time/tzdata"

	"github.com/lirajoaop/geolarium/server/internal/geo"
)

// Mode is a game with a daily challenge.
type Mode string

const (
	HotCold Mode = "hotcold"
	Flag    Mode = "flag"
)

// ValidMode reports whether s names a daily mode.
func ValidMode(s string) bool { return s == string(HotCold) || s == string(Flag) }

// Limit is the guesses a round gets before overtime (src/engine/overtime.ts).
func Limit(m Mode) int {
	if m == Flag {
		return 6
	}
	return 12
}

// MaxHints is how many hints overtime offers.
const MaxHints = 4

// The challenge calendar starts here and turns over at midnight in Brasília,
// which has had no daylight saving since 2019 (src/engine/daily.ts).
var (
	epoch    = time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	timeZone = mustLoad("America/Sao_Paulo")
)

func mustLoad(name string) *time.Location {
	loc, err := time.LoadLocation(name)
	if err != nil {
		panic(err)
	}
	return loc
}

// DayIndex is the challenge day of an instant: 0 on the epoch.
func DayIndex(at time.Time) int {
	local := at.In(timeZone)
	date := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, time.UTC)
	return int(date.Sub(epoch).Hours() / 24)
}

// Week is the first and last day of the week a day is in, Monday to Sunday.
// Day 0 was a Thursday.
func Week(day int) (first, last int) {
	sinceMonday := ((day+3)%7 + 7) % 7
	return day - sinceMonday, day - sinceMonday + 6
}

// Answer is the country of the day for a mode. Each cycle of len(ids) days
// walks a permutation seeded from the secret, so no country repeats until
// every one has been the answer, and nobody without the secret can know it.
func Answer(secret []byte, ids []string, mode Mode, day int) string {
	n := len(ids)
	cycle := day / n
	position := day % n
	if position < 0 {
		position += n
		cycle--
	}
	mac := hmac.New(sha256.New, secret)
	mac.Write([]byte(string(mode) + ":" + strconv.Itoa(cycle)))
	var seed [32]byte
	copy(seed[:], mac.Sum(nil))
	rng := rand.New(rand.NewChaCha8(seed))
	ordered := slices.Clone(ids)
	slices.Sort(ordered)
	rng.Shuffle(n, func(i, j int) { ordered[i], ordered[j] = ordered[j], ordered[i] })
	return ordered[position]
}

// Status of a round.
type Status string

const (
	Playing Status = "playing"
	Won     Status = "won"
	Lost    Status = "lost"
)

// Play is one player's round of one mode on one day.
type Play struct {
	Guesses []string
	Hints   int
	Status  Status
	// Unranked marks a round the device began before the server saw it.
	Unranked bool
}

// Align compares the round with the device's: prior is how many guesses the
// device holds before this move. A device holding more than the server played
// guesses the server never saw (signed out, say): the server holds only part
// of the round, so it is unranked from then on and never handed to the sync,
// where it would replace the device's whole round. A device holding fewer is
// only behind (another device, a lost reply): the server's copy is whole.
func Align(p Play, prior int) Play {
	if prior > len(p.Guesses) {
		p.Unranked = true
	}
	return p
}

// Finished reports whether the round has ended.
func (p Play) Finished() bool { return p.Status == Won || p.Status == Lost }

// Feedback is what a guess tells the player: how far and which way the answer
// is, never the answer itself (until the guess is right).
type Feedback struct {
	Km      int
	Bearing float64
	Correct bool
}

var (
	ErrRepeated       = errors.New("country already guessed")
	ErrFinished       = errors.New("round already finished")
	ErrUnknownCountry = errors.New("unknown country")
	ErrNoHint         = errors.New("no hint available")
)

// Clue is the feedback of a guess against an answer, with no round rules.
func Clue(g *geo.Geo, answer, guess string) (Feedback, error) {
	km, ok := g.Km(guess, answer)
	if !ok {
		return Feedback{}, ErrUnknownCountry
	}
	bearing, _ := g.Bearing(guess, answer)
	return Feedback{Km: km, Bearing: bearing, Correct: guess == answer}, nil
}

// Guess adds a guess to a round. The limit does not end the round: past it
// the round is in overtime and only the answer or giving up ends it.
func Guess(p Play, answer, guess string, g *geo.Geo) (Play, Feedback, error) {
	if p.Status == "" {
		p.Status = Playing
	}
	if p.Finished() {
		return p, Feedback{}, ErrFinished
	}
	fb, err := Clue(g, answer, guess)
	if err != nil {
		return p, Feedback{}, err
	}
	if slices.Contains(p.Guesses, guess) {
		return p, Feedback{}, ErrRepeated
	}
	p.Guesses = append(slices.Clone(p.Guesses), guess)
	if fb.Correct {
		p.Status = Won
	}
	return p, fb, nil
}

// TakeHint takes the next hint. Hints are a lifeline: overtime only. Overtime
// counts the guesses the device holds (prior) when it holds more than the
// server saw, so a round begun signed out can ask for hints once it is past
// the limit. On an unranked round the server's hint count rises to the
// device's own. claimed is how many hints the device will hold after this one:
// a hint the server already counts, whose answer never got there, is not
// charged again.
func TakeHint(p Play, mode Mode, prior, claimed int) (Play, error) {
	if p.Status == "" {
		p.Status = Playing
	}
	if p.Unranked {
		p.Hints = max(p.Hints, min(claimed-1, MaxHints))
	}
	if p.Finished() {
		return p, ErrFinished
	}
	if max(len(p.Guesses), prior) < Limit(mode) {
		return p, ErrNoHint
	}
	if claimed > 0 && claimed <= p.Hints {
		return p, nil
	}
	if p.Hints >= MaxHints {
		return p, ErrNoHint
	}
	p.Hints++
	return p, nil
}

// GiveUp ends a round in play without the answer.
func GiveUp(p Play) Play {
	if p.Status == "" || p.Status == Playing {
		p.Status = Lost
	}
	return p
}

// RoundJSON is the finished round as the client stores it (src/engine/round.ts).
func (p Play) RoundJSON(target string) []byte {
	guesses := p.Guesses
	if guesses == nil {
		guesses = []string{}
	}
	b, _ := json.Marshal(struct {
		Target  string   `json:"target"`
		Guesses []string `json:"guesses"`
		Status  Status   `json:"status"`
		Hints   int      `json:"hints"`
	}{target, guesses, p.Status, p.Hints})
	return b
}
