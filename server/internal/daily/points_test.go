package daily

import (
	"encoding/json"
	"os"
	"testing"
)

// The same cases run against the game's own scoring (src/engine/scoring.test.ts),
// so the ranking and the result screen never disagree.
func TestPointsMatchTheGame(t *testing.T) {
	raw, err := os.ReadFile("testdata/points.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases []struct {
		Mode    Mode
		Status  Status
		Guesses int
		Hints   int
		Points  int
	}
	if err := json.Unmarshal(raw, &cases); err != nil {
		t.Fatal(err)
	}
	won := map[Mode]map[int]bool{HotCold: {}, Flag: {}}
	for _, c := range cases {
		p := Play{Guesses: make([]string, c.Guesses), Hints: c.Hints, Status: c.Status}
		if got := Points(c.Mode, p); got != c.Points {
			t.Errorf("%s, %s in %d guesses and %d hints: got %d points, want %d",
				c.Mode, c.Status, c.Guesses, c.Hints, got, c.Points)
		}
		if c.Status == Won {
			won[c.Mode][c.Guesses] = true
		}
	}
	for mode, seen := range won {
		for n := 1; n <= Limit(mode)+1; n++ {
			if !seen[n] {
				t.Errorf("no case for %s won in %d guesses", mode, n)
			}
		}
	}
}
