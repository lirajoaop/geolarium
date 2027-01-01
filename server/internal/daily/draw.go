package daily

import (
	"fmt"
	"slices"
	"strconv"
	"strings"
	"unicode/utf16"

	"github.com/lirajoaop/geolarium/server/internal/geo"
)

// The draw of the day's questions of The Climb, the same as the game's
// (src/engine/path-daily.ts, which explains it, and random.ts). Both sides are
// tested against testdata/climb-days.json.
const (
	// ClimbQuestions is how many questions a climb has, each of a kind of its own.
	ClimbQuestions = 5
	// returnDays is the soonest a question comes back.
	returnDays = 10
	// shared is the list of the kinds with fewer than returnDays questions.
	shared = "shared"
)

// hashString is FNV-1a over the UTF-16 units of a string, as JavaScript reads it.
func hashString(s string) uint32 {
	hash := uint32(0x811c9dc5)
	for _, unit := range utf16.Encode([]rune(s)) {
		hash = (hash ^ uint32(unit)) * 0x01000193
	}
	return hash
}

// mulberry is the generator Mulberry32.
type mulberry uint32

// below is a whole number from 0 to n-1.
func (m *mulberry) below(n int) int {
	*m += 0x6d2b79f5
	t := uint32(*m)
	t = (t ^ t>>15) * (t | 1)
	t ^= t + (t^t>>7)*(t|61)
	return int(uint64(t^t>>14) * uint64(n) >> 32)
}

func shuffled(items []string, rng *mulberry) []string {
	result := slices.Clone(items)
	for i := len(result) - 1; i > 0; i-- {
		j := rng.below(i + 1)
		result[i], result[j] = result[j], result[i]
	}
	return result
}

func seeded(parts ...string) *mulberry {
	m := mulberry(hashString(strings.Join(append([]string{"climb"}, parts...), ":")))
	return &m
}

// itemOfDay is the item of the day in an endless turn through a list, each
// turn shuffled only inside groups small enough to keep returnDays.
func itemOfDay(items []string, name string, day int) string {
	n := len(items)
	turn, position := day/n, day%n
	size := n - returnDays + 1
	start := position - position%size
	group := shuffled(items, seeded(name))[start:min(start+size, n)]
	return shuffled(group, seeded(name, strconv.Itoa(turn), strconv.Itoa(start)))[position-start]
}

// kindOf is the part of a question's id that says its kind: "language" of "language:spa".
func kindOf(id string) string {
	kind, _, _ := strings.Cut(id, ":")
	return kind
}

// drawable are the questions that may be drawn.
func drawable(questions []geo.Question) []geo.Question {
	return slices.DeleteFunc(slices.Clone(questions), func(q geo.Question) bool { return q.Undrawn })
}

// ClimbOfDay draws the questions of a day, from day 0 on, among the ones that
// may be drawn. It panics if the data has too few to fill a climb, which its
// test rules out.
func ClimbOfDay(questions []geo.Question, day int) []geo.Question {
	questions = drawable(questions)
	ids := make([]string, len(questions))
	byID := make(map[string]geo.Question, len(questions))
	for i, q := range questions {
		ids[i], byID[q.ID] = q.ID, q
	}
	slices.Sort(ids)
	var kinds []string // in the order of the ids
	byKind := map[string][]string{}
	for _, id := range ids {
		kind := kindOf(id)
		if byKind[kind] == nil {
			kinds = append(kinds, kind)
		}
		byKind[kind] = append(byKind[kind], id)
	}
	names, lists := []string{shared}, map[string][]string{}
	for _, kind := range kinds {
		if len(byKind[kind]) >= returnDays {
			names, lists[kind] = append(names, kind), byKind[kind]
		} else {
			lists[shared] = append(lists[shared], byKind[kind]...)
		}
	}
	names = slices.DeleteFunc(names, func(name string) bool { return len(lists[name]) < returnDays })
	if len(names) < ClimbQuestions {
		panic(fmt.Sprintf("only %d lists of %d questions or more, for %d a day", len(names), returnDays, ClimbQuestions))
	}

	round := make([]geo.Question, ClimbQuestions)
	for i, name := range shuffled(names, seeded(strconv.Itoa(day)))[:ClimbQuestions] {
		round[i] = byID[itemOfDay(lists[name], name, day)]
	}
	return round
}

// QuestionIDs names the questions, in order.
func QuestionIDs(questions []geo.Question) []string {
	ids := make([]string, len(questions))
	for i, q := range questions {
		ids[i] = q.ID
	}
	return ids
}
