package geo

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"slices"
)

//go:embed climb.json
var rawQuestions []byte

// Bands is how many bands of rarity the right answers of a question are split into.
const Bands = 5

// Question is one of The Climb, with every right answer by band, from the
// commonest to the rarest (src/engine/prompts.ts). climb.json is generated
// along with geo.json.
type Question struct {
	ID string `json:"id"`
	// Undrawn marks one that is never drawn, though a day that already has it goes on.
	Undrawn bool            `json:"undrawn,omitempty"`
	Bands   [Bands][]string `json:"bands"`
}

// Band is how rare a country is among the right answers, from 1 to 5, or 0
// when it is not one of them.
func (q Question) Band(country string) int {
	return slices.IndexFunc(q.Bands[:], func(band []string) bool { return slices.Contains(band, country) }) + 1
}

// LoadQuestions reads every question of The Climb.
func LoadQuestions() ([]Question, error) {
	var questions []Question
	if err := json.Unmarshal(rawQuestions, &questions); err != nil {
		return nil, fmt.Errorf("climb.json: %w", err)
	}
	return questions, nil
}
