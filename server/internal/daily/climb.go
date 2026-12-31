package daily

import (
	"encoding/json"
	"errors"
	"math"
	"slices"

	"github.com/lirajoaop/geolarium/server/internal/geo"
)

// Path is The Climb, as the game's code calls it. Its rounds have no hidden
// answer: five questions with many right ones each, and one try at each
// (src/engine/prompts.ts).
const Path Mode = "path"

// summit is the height of five of the rarest answers, in metres.
const summit = 8849

// Climb is one player's daily climb.
type Climb struct {
	// Answers are the countries given so far, in the order of the questions.
	Answers []string
	// Bands say how rare each answer was, from 1 to 5; 0 for a wrong one.
	Bands []int
	// Unranked marks a climb played in part where the server did not see it.
	Unranked bool
}

// Finished reports whether every question was answered.
func (c Climb) Finished() bool { return len(c.Answers) == ClimbQuestions }

// Height is how high the answers so far took the player, in metres.
func (c Climb) Height() int {
	sum := 0
	for _, band := range c.Bands {
		sum += band
	}
	return int(math.Round(float64(summit*sum) / (geo.Bands * ClimbQuestions)))
}

// Points is what a finished climb is worth, on the scale of the other modes:
// the share of the way to the summit (src/engine/scoring.ts). Both sides are
// tested against testdata/climb-points.json.
func (c Climb) Points() int {
	return int(math.Round(float64(c.Height())/summit*100)) * 10
}

var (
	// ErrAnswered refuses another country for a question already answered.
	ErrAnswered = errors.New("question already answered")
	// ErrBadClimb refuses a climb with no answers, or with more than there are questions.
	ErrBadClimb = errors.New("not a climb")
)

// AnswerClimb brings a climb up to the one the device holds, whose last answer
// is the new one. A climb the server already has that far stays as it is, so a
// request may be repeated. Answers never change: a device that disagrees with
// one is refused. A climb counts for the ranking only if its answers came here
// one at a time; apart marks one the device played in part signed out.
func AnswerClimb(c Climb, questions []geo.Question, held []string, apart bool, g *geo.Geo) (Climb, error) {
	if len(held) == 0 || len(held) > len(questions) {
		return c, ErrBadClimb
	}
	for i, country := range held {
		if !g.Has(country) {
			return c, ErrUnknownCountry
		}
		if slices.Contains(held[:i], country) {
			return c, ErrRepeated
		}
	}
	both := min(len(held), len(c.Answers))
	if !slices.Equal(held[:both], c.Answers[:both]) {
		return c, ErrAnswered
	}
	fresh := held[both:]
	if len(fresh) == 0 {
		return c, nil
	}
	next := Climb{Answers: slices.Clone(held), Bands: slices.Clone(c.Bands), Unranked: c.Unranked || apart || len(fresh) > 1}
	for i, country := range fresh {
		next.Bands = append(next.Bands, questions[both+i].Band(country))
	}
	return next, nil
}

// BandsJSON are the bands as the client stores them: null for a wrong answer.
func (c Climb) BandsJSON() []*int {
	bands := make([]*int, len(c.Bands))
	for i, band := range c.Bands {
		if band > 0 {
			bands[i] = &band
		}
	}
	return bands
}

// RoundJSON is the finished climb as the sync carries it (src/engine/path-sync.ts).
func (c Climb) RoundJSON(questions []geo.Question) []byte {
	b, _ := json.Marshal(struct {
		Prompts []string `json:"prompts"`
		Answers []string `json:"answers"`
		Bands   []*int   `json:"bands"`
	}{QuestionIDs(questions), c.Answers, c.BandsJSON()})
	return b
}
