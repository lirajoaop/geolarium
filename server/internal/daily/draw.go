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

// samePlace are the kinds that take the place of another in a climb, never beside it.
var samePlace = map[string]string{"higher": "larger"}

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

// kindOf is the kind a question counts as, from its id: "language" of
// "language:spa", and "larger" of "higher:JPN" too.
func kindOf(id string) string {
	kind, _, _ := strings.Cut(id, ":")
	if other, ok := samePlace[kind]; ok {
		return other
	}
	return kind
}

// drawable are the questions that may be drawn.
func drawable(questions []geo.Question) []geo.Question {
	return slices.DeleteFunc(slices.Clone(questions), func(q geo.Question) bool { return q.Undrawn })
}

// listsOf are the lists the day's questions come from, and their names in
// order. It panics if there are too few to fill a climb, which the test of the
// data rules out.
func listsOf(ids []string) (names []string, lists map[string][]string) {
	ids = slices.Sorted(slices.Values(ids))
	var kinds []string // in the order of the ids
	byKind := map[string][]string{}
	for _, id := range ids {
		kind := kindOf(id)
		if byKind[kind] == nil {
			kinds = append(kinds, kind)
		}
		byKind[kind] = append(byKind[kind], id)
	}
	names, lists = []string{shared}, map[string][]string{}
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
	return names, lists
}

// canReachSummit says whether the questions have a country each among their
// rarest answers, all different: a perfect climb.
func canReachSummit(questions []geo.Question, used ...string) bool {
	if len(questions) == 0 {
		return true
	}
	return slices.ContainsFunc(questions[0].Bands[geo.Bands-1], func(id string) bool {
		return !slices.Contains(used, id) && canReachSummit(questions[1:], append(slices.Clone(used), id)...)
	})
}

// standIns are what a list may ask on a day out of its turn, in the order to
// try: nothing whose turn comes less than returnDays before or after. Other
// days' stand-ins are not looked at (see path-daily.ts).
func standIns(items []string, name string, day int) []string {
	var near []string
	for d := max(0, day-returnDays+1); d < day+returnDays; d++ {
		near = append(near, itemOfDay(items, name, d))
	}
	return slices.DeleteFunc(shuffled(items, seeded(name, strconv.Itoa(day), "instead")), func(id string) bool {
		return slices.Contains(near, id)
	})
}

// ClimbOfDay draws the questions of a day, from day 0 on, among the ones that
// may be drawn. When no five answers reach the summit, one question gives its
// place to another of its list.
func ClimbOfDay(questions []geo.Question, day int) []geo.Question {
	questions = drawable(questions)
	byID := make(map[string]geo.Question, len(questions))
	for _, q := range questions {
		byID[q.ID] = q
	}
	names, lists := listsOf(QuestionIDs(questions))
	names = shuffled(names, seeded(strconv.Itoa(day)))[:ClimbQuestions]
	round := make([]geo.Question, ClimbQuestions)
	for i, name := range names {
		round[i] = byID[itemOfDay(lists[name], name, day)]
	}
	if canReachSummit(round) {
		return round
	}
	for i, name := range names {
		for _, id := range standIns(lists[name], name, day) {
			changed := slices.Clone(round)
			changed[i] = byID[id]
			if canReachSummit(changed) {
				return changed
			}
		}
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
