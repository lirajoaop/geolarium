package daily

import (
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/lirajoaop/geolarium/server/internal/geo"
)

var secret = []byte("test-secret-with-at-least-32-bytes!!")

func ids(n int) []string {
	out := make([]string, n)
	for i := range out {
		out[i] = fmt.Sprintf("C%03d", i)
	}
	return out
}

func TestAnswerIsStableAndDependsOnSecretModeAndDay(t *testing.T) {
	all := ids(197)
	a := Answer(secret, all, HotCold, 10)
	if a != Answer(secret, all, HotCold, 10) {
		t.Fatal("same inputs gave different answers")
	}
	other := Answer([]byte("another-secret-with-32-bytes-long!!"), all, HotCold, 10)
	same := 0
	for day := 0; day < 30; day++ {
		if Answer(secret, all, HotCold, day) == Answer([]byte("another-secret-with-32-bytes-long!!"), all, HotCold, day) {
			same++
		}
	}
	if same > 3 {
		t.Errorf("a different secret gave the same answer on %d of 30 days (%s)", same, other)
	}
	flagSame := 0
	for day := 0; day < 30; day++ {
		if Answer(secret, all, HotCold, day) == Answer(secret, all, Flag, day) {
			flagSame++
		}
	}
	if flagSame > 3 {
		t.Errorf("both modes had the same answer on %d of 30 days", flagSame)
	}
}

func TestEachCycleVisitsEveryCountryOnce(t *testing.T) {
	all := ids(197)
	for _, mode := range []Mode{HotCold, Flag} {
		for cycle := 0; cycle < 2; cycle++ {
			seen := map[string]bool{}
			for i := 0; i < len(all); i++ {
				seen[Answer(secret, all, mode, cycle*len(all)+i)] = true
			}
			if len(seen) != len(all) {
				t.Errorf("%s cycle %d visited %d countries, want %d", mode, cycle, len(seen), len(all))
			}
		}
	}
}

func TestAnswerIgnoresTheOrderOfIDs(t *testing.T) {
	all := ids(20)
	reversed := make([]string, len(all))
	for i, id := range all {
		reversed[len(all)-1-i] = id
	}
	if Answer(secret, all, Flag, 3) != Answer(secret, reversed, Flag, 3) {
		t.Error("the answer depends on the order the ids came in")
	}
}

func TestDayIndexTurnsOverAtMidnightInBrasilia(t *testing.T) {
	brasilia, err := time.LoadLocation("America/Sao_Paulo")
	if err != nil {
		t.Fatal(err)
	}
	cases := []struct {
		at   time.Time
		want int
	}{
		{time.Date(2026, 1, 1, 0, 0, 0, 0, brasilia), 0},
		{time.Date(2026, 1, 1, 23, 59, 59, 0, brasilia), 0},
		{time.Date(2026, 1, 2, 0, 0, 0, 0, brasilia), 1},
		// 02:30 UTC is still the day before in Brasília.
		{time.Date(2026, 1, 2, 2, 30, 0, 0, time.UTC), 0},
		{time.Date(2026, 1, 2, 3, 0, 0, 0, time.UTC), 1},
		{time.Date(2026, 12, 18, 12, 0, 0, 0, brasilia), 351},
	}
	for _, c := range cases {
		if got := DayIndex(c.at); got != c.want {
			t.Errorf("DayIndex(%v) = %d, want %d", c.at, got, c.want)
		}
	}
}

func TestLimits(t *testing.T) {
	if Limit(HotCold) != 12 || Limit(Flag) != 6 {
		t.Errorf("limits are %d and %d", Limit(HotCold), Limit(Flag))
	}
	if !ValidMode("flag") || ValidMode("silhouette") {
		t.Error("ValidMode is wrong")
	}
}

func loadGeo(t *testing.T) *geo.Geo {
	t.Helper()
	g, err := geo.Load()
	if err != nil {
		t.Fatal(err)
	}
	return g
}

func TestGuessGivesTheCluesAndWinsOnTheAnswer(t *testing.T) {
	g := loadGeo(t)
	p := Play{}
	p, fb, err := Guess(p, "BRA", "JPN", g)
	if err != nil {
		t.Fatal(err)
	}
	if fb.Correct || fb.Km != 13821 || p.Status != Playing || len(p.Guesses) != 1 {
		t.Errorf("wrong guess: %+v %+v", fb, p)
	}
	p, fb, err = Guess(p, "BRA", "BRA", g)
	if err != nil || !fb.Correct || p.Status != Won || fb.Km != 0 {
		t.Errorf("right guess: %+v %+v %v", fb, p, err)
	}
}

func TestGuessErrors(t *testing.T) {
	g := loadGeo(t)
	p, _, _ := Guess(Play{}, "BRA", "ARG", g)
	if _, _, err := Guess(p, "BRA", "ARG", g); !errors.Is(err, ErrRepeated) {
		t.Errorf("repeated guess: %v", err)
	}
	if _, _, err := Guess(p, "BRA", "XXX", g); !errors.Is(err, ErrUnknownCountry) {
		t.Errorf("unknown country: %v", err)
	}
	won, _, _ := Guess(p, "BRA", "BRA", g)
	if _, _, err := Guess(won, "BRA", "CHL", g); !errors.Is(err, ErrFinished) {
		t.Errorf("guess after the round ended: %v", err)
	}
}

// Past the limit the round goes on: only the answer or giving up ends it.
func TestTheLimitDoesNotEndTheRound(t *testing.T) {
	g := loadGeo(t)
	p := Play{}
	for _, id := range g.IDs()[:Limit(Flag)+2] {
		if id == "BRA" {
			continue
		}
		p, _, _ = Guess(p, "BRA", id, g)
	}
	if p.Status != Playing || len(p.Guesses) < Limit(Flag) {
		t.Fatalf("round ended early: %+v", p)
	}
}

func TestHintsOnlyInOvertimeAndInOrder(t *testing.T) {
	g := loadGeo(t)
	p := Play{}
	if _, err := TakeHint(p, Flag, len(p.Guesses), 0); !errors.Is(err, ErrNoHint) {
		t.Errorf("hint before overtime: %v", err)
	}
	for _, id := range g.IDs() {
		if len(p.Guesses) == Limit(Flag) {
			break
		}
		if id != "BRA" {
			p, _, _ = Guess(p, "BRA", id, g)
		}
	}
	for want := 1; want <= 4; want++ {
		var err error
		if p, err = TakeHint(p, Flag, len(p.Guesses), 0); err != nil || p.Hints != want {
			t.Fatalf("hint %d: %v %+v", want, err, p)
		}
	}
	if _, err := TakeHint(p, Flag, len(p.Guesses), 0); !errors.Is(err, ErrNoHint) {
		t.Errorf("fifth hint: %v", err)
	}
}

func TestGiveUp(t *testing.T) {
	p := GiveUp(Play{})
	if p.Status != Lost {
		t.Fatalf("status %s", p.Status)
	}
	if again := GiveUp(Play{Status: Won}); again.Status != Won {
		t.Error("giving up undid a win")
	}
}

func TestRoundJSONHasTheClientShape(t *testing.T) {
	p := Play{Guesses: []string{"ARG", "BRA"}, Hints: 1, Status: Won}
	got := string(p.RoundJSON("BRA"))
	want := `{"target":"BRA","guesses":["ARG","BRA"],"status":"won","hints":1}`
	if got != want {
		t.Errorf("got %s, want %s", got, want)
	}
}

// A round the device began before the server saw it (signed out, say) is not
// the server's to rank: what the server holds is only part of it.
func TestAlignMarksARoundThatBeganElsewhere(t *testing.T) {
	if p := Align(Play{}, 0); p.Unranked {
		t.Error("a round begun on the server is ranked")
	}
	if p := Align(Play{Guesses: []string{"ARG", "BRA"}}, 2); p.Unranked {
		t.Error("a device in step with the server keeps the round ranked")
	}
	if p := Align(Play{}, 5); !p.Unranked {
		t.Error("five guesses the server never saw must make the round unranked")
	}
	if p := Align(Play{Guesses: []string{"ARG"}, Unranked: true}, 1); !p.Unranked {
		t.Error("an unranked round never becomes ranked again")
	}
}

// A device behind the server (another device played, or a reply got lost)
// holds nothing the server lacks: the server's copy is the whole round.
func TestAlignKeepsARoundRankedWhenTheDeviceIsBehind(t *testing.T) {
	if p := Align(Play{Guesses: []string{"ARG", "BRA", "CHL"}}, 1); p.Unranked {
		t.Error("a device one reply behind made the round unranked")
	}
	if p := Align(Play{Guesses: []string{"ARG"}}, 0); p.Unranked {
		t.Error("a device that never saw the server's round made it unranked")
	}
}

// A round begun signed out: the server saw few guesses, the device is past the limit.
func TestHintsCountTheGuessesTheDeviceHolds(t *testing.T) {
	p := Align(Play{Guesses: []string{"BRA"}}, Limit(Flag))
	p, err := TakeHint(p, Flag, Limit(Flag), 3)
	if err != nil || p.Hints != 3 {
		t.Fatalf("hint on a round begun signed out: %v %+v", err, p)
	}
	if _, err := TakeHint(Play{Guesses: []string{"BRA"}}, Flag, 1, 1); !errors.Is(err, ErrNoHint) {
		t.Errorf("hint with too few guesses: %v", err)
	}
}

// The answer to a hint got lost: the device asks for the same one, which it already paid for.
func TestAHintAskedForAgainIsNotChargedAgain(t *testing.T) {
	round := func(hints int) Play {
		return Play{Guesses: []string{"ARG", "CHL", "PER", "COL", "ECU", "URY"}, Hints: hints, Status: Playing}
	}
	for _, c := range []struct{ held, claimed, want int }{
		{0, 1, 1},
		{1, 1, 1},
		{1, 2, 2},
		{3, 1, 3}, // Behind by more than one: another device took the others.
		{MaxHints, MaxHints, MaxHints},
	} {
		p, err := TakeHint(round(c.held), Flag, Limit(Flag), c.claimed)
		if err != nil || p.Hints != c.want {
			t.Errorf("%d hints, asking for number %d: %v, %d hints", c.held, c.claimed, err, p.Hints)
		}
	}
	if _, err := TakeHint(round(MaxHints), Flag, Limit(Flag), MaxHints+1); !errors.Is(err, ErrNoHint) {
		t.Errorf("a hint past the last: %v", err)
	}
	lost := round(2)
	lost.Status = Lost
	if _, err := TakeHint(lost, Flag, Limit(Flag), 2); !errors.Is(err, ErrFinished) {
		t.Errorf("a hint again after the end: %v", err)
	}
}

// On a round begun signed out the count rises to the device's, and a hint asked for again is still charged once.
func TestAHintAskedForAgainOnAnUnrankedRound(t *testing.T) {
	p := Play{Hints: 1, Status: Playing, Unranked: true}
	for _, c := range []struct{ claimed, want int }{
		{3, 3}, // The device took another one signed out.
		{3, 3},
		{1, 3}, // The count never falls.
		{MaxHints, MaxHints},
		{MaxHints, MaxHints},
	} {
		var err error
		if p, err = TakeHint(p, Flag, Limit(Flag), c.claimed); err != nil || p.Hints != c.want {
			t.Fatalf("asking for number %d: %v, %d hints, want %d", c.claimed, err, p.Hints, c.want)
		}
	}
	if _, err := TakeHint(p, Flag, Limit(Flag), MaxHints+1); !errors.Is(err, ErrNoHint) {
		t.Errorf("a hint past the last: %v", err)
	}
}

func TestWeekRunsFromMondayToSunday(t *testing.T) {
	for day := range 400 {
		first, last := Week(day)
		if day < first || day > last || last-first != 6 {
			t.Fatalf("day %d is outside its week %d to %d", day, first, last)
		}
		if got := epoch.AddDate(0, 0, first).Weekday(); got != time.Monday {
			t.Fatalf("the week of day %d begins on a %s", day, got)
		}
	}
}
