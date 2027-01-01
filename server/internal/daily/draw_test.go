package daily

import (
	"encoding/json"
	"fmt"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/lirajoaop/geolarium/server/internal/geo"
)

func fixture(t *testing.T, name string, into any) {
	t.Helper()
	raw, err := os.ReadFile("testdata/" + name)
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(raw, into); err != nil {
		t.Fatal(err)
	}
}

func allQuestions(t *testing.T) []geo.Question {
	t.Helper()
	questions, err := geo.LoadQuestions()
	if err != nil {
		t.Fatal(err)
	}
	return questions
}

// The same days are checked against the game's own draw (src/engine/path-daily.test.ts).
func TestClimbOfDayMatchesTheGame(t *testing.T) {
	var want struct {
		Questions []string
		Days      []struct {
			Day int
			IDs []string
		}
	}
	fixture(t, "climb-days.json", &want)
	questions := allQuestions(t)
	ids := QuestionIDs(drawable(questions))
	slices.Sort(ids)
	if !slices.Equal(ids, want.Questions) {
		t.Fatal("the questions to draw in climb.json are not the ones the days were drawn from")
	}
	if len(want.Days) < 30 {
		t.Fatalf("only %d days to check", len(want.Days))
	}
	backwards := slices.Clone(questions)
	slices.Reverse(backwards)
	for _, day := range want.Days {
		if got := QuestionIDs(ClimbOfDay(questions, day.Day)); !slices.Equal(got, day.IDs) {
			t.Errorf("day %d: got %v, want %v", day.Day, got, day.IDs)
		}
		if got := QuestionIDs(ClimbOfDay(backwards, day.Day)); !slices.Equal(got, day.IDs) {
			t.Errorf("day %d changes with the order of the data: %v", day.Day, got)
		}
	}
}

func TestClimbOfDayRefusesDataThatCannotFillADay(t *testing.T) {
	few := slices.DeleteFunc(allQuestions(t), func(q geo.Question) bool { return kindOf(q.ID) == "region" })
	defer func() {
		if got := fmt.Sprint(recover()); !strings.HasPrefix(got, "only 4 lists") {
			t.Errorf("drawing from too few questions ended in %q", got)
		}
	}()
	ClimbOfDay(few, 0)
}

func TestClimbOfDayAlwaysHasFiveKindsAndASummit(t *testing.T) {
	questions := allQuestions(t)
	for day := range 20 * 365 {
		kinds := map[string]bool{}
		round := ClimbOfDay(questions, day)
		if !canReachSummit(round) {
			t.Fatalf("day %d has no perfect climb: %v", day, QuestionIDs(round))
		}
		for _, q := range round {
			if q.ID == "" || q.Undrawn {
				t.Fatalf("day %d has %+v, which is not to be drawn", day, q)
			}
			kinds[kindOf(q.ID)] = true
		}
		if len(kinds) != ClimbQuestions {
			t.Fatalf("day %d has only the kinds %v", day, kinds)
		}
	}
}
