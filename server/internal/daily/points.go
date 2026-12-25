package daily

import "math"

// The points of a won round (src/engine/scoring.ts, which explains the scale).
// Both sides are tested against testdata/points.json.
const (
	firstGuessScore = 1000
	atLimitScore    = 500
	overtimeScore   = 400
	extraGuessCost  = 25
	hintCost        = 75
	minWinScore     = 50
)

// drop is the share of the fall from the first guess's score to the limit's
// taken at progress (0 on the first guess, 1 on the last one within the limit).
func drop(m Mode, progress float64) float64 {
	if m == Flag {
		return 2 * (1 - math.Pow(0.5, progress))
	}
	return progress * progress
}

// Points is what a round is worth in a mode: 0 unless it was won.
func Points(m Mode, p Play) int {
	if p.Status != Won {
		return 0
	}
	limit, guesses := Limit(m), len(p.Guesses)
	if extra := guesses - limit; extra > 0 {
		return max(minWinScore, overtimeScore-(extra-1)*extraGuessCost-p.Hints*hintCost)
	}
	progress := float64(guesses-1) / float64(limit-1)
	score := firstGuessScore - (firstGuessScore-atLimitScore)*drop(m, progress)
	return int(math.Round(score/10)) * 10
}
