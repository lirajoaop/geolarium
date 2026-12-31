package ranking

import (
	"testing"

	"github.com/lirajoaop/geolarium/server/internal/daily"
)

// Day 151 is Monday, 2026-06-01.
const today = 153

func members(users ...string) []Member {
	list := make([]Member, len(users))
	for i, u := range users {
		list[i] = Member{ID: "m-" + u, User: u}
	}
	return list
}

func ended(user string, mode daily.Mode, day, guesses, points int) Play {
	return Play{User: user, Mode: mode, Day: day, Status: daily.Won, Guesses: guesses, Points: &points}
}

func inPlay(user string, mode daily.Mode, day int) Play {
	return Play{User: user, Mode: mode, Day: day, Status: daily.Playing, Guesses: 1}
}

func row(t *testing.T, table Table, user string) Row {
	t.Helper()
	for _, r := range table.Rows {
		if r.User == user {
			return r
		}
	}
	t.Fatalf("%s is not in the table", user)
	return Row{}
}

func TestDays(t *testing.T) {
	if first, last := Days(Day, today); first != today || last != today {
		t.Errorf("day: %d to %d", first, last)
	}
	if first, last := Days(Week, today); first != 151 || last != 157 {
		t.Errorf("week: %d to %d, want 151 to 157", first, last)
	}
}

func TestTheDayAddsBothModesAndTiesShareAPosition(t *testing.T) {
	table := Build(Day, members("ana", "bia", "caio", "davi"), []Play{
		ended("ana", daily.Flag, today, 2, 870), ended("ana", daily.HotCold, today, 12, 500),
		ended("bia", daily.Flag, today, 1, 1000), ended("bia", daily.HotCold, today, 13, 370),
		ended("caio", daily.Flag, today, 1, 1000), ended("caio", daily.HotCold, today, 1, 1000),
	}, "ana", today)

	want := []struct {
		user             string
		points, position int
	}{{"caio", 2000, 1}, {"ana", 1370, 2}, {"bia", 1370, 2}, {"davi", 0, 4}}
	for i, w := range want {
		if r := table.Rows[i]; r.User != w.user || r.Points != w.points || r.Position != w.position {
			t.Errorf("line %d: %s with %d points in position %d, want %+v", i, r.User, r.Points, r.Position, w)
		}
	}
	ana := row(t, table, "ana")
	if !ana.You || !ana.Owner || row(t, table, "bia").You || row(t, table, "bia").Owner {
		t.Error("the viewer or the owner is marked wrong")
	}
	if r := ana.Rounds[daily.Flag]; *r.Points != 870 || *r.Guesses != 2 {
		t.Errorf("ana's flag round: %+v", r)
	}
	if len(row(t, table, "davi").Rounds) != 0 {
		t.Error("davi has rounds without playing")
	}
}

func TestAModeStaysClosedUntilTheViewerFinishesIt(t *testing.T) {
	plays := []Play{
		ended("ana", daily.Flag, today, 3, 760), inPlay("ana", daily.HotCold, today),
		ended("bia", daily.Flag, today, 2, 870), ended("bia", daily.HotCold, today, 4, 960),
	}
	for _, period := range []Period{Day, Week} {
		table := Build(period, members("ana", "bia"), plays, "ana", today)
		if !table.Open[daily.Flag] || table.Open[daily.HotCold] {
			t.Errorf("%s: open modes %v", period, table.Open)
		}
		if got := row(t, table, "bia").Points; got != 870 {
			t.Errorf("%s: bia shows %d points, want only the 870 of the open mode", period, got)
		}
	}
	closed, played := row(t, Build(Day, members("ana", "bia"), plays, "ana", today), "bia").Rounds[daily.HotCold]
	if !played || closed.Points != nil || closed.Guesses != nil {
		t.Errorf("the closed round should only show it was played: %+v %v", closed, played)
	}
}

func TestTheWeekAddsPastDaysTheViewerDidNotPlay(t *testing.T) {
	table := Build(Week, members("ana", "bia"), []Play{
		ended("bia", daily.Flag, today-2, 1, 1000), ended("bia", daily.Flag, today-1, 6, 500),
		ended("bia", daily.Flag, today, 1, 1000),
	}, "ana", today)
	bia := row(t, table, "bia")
	if bia.Points != 1500 {
		t.Errorf("bia has %d points, want 1500 without today's", bia.Points)
	}
	if bia.Rounds != nil {
		t.Error("the week lists rounds one by one")
	}
}

func TestYesterdayIsClosedWhileTheViewerHasItInPlay(t *testing.T) {
	points := func(day int) int {
		plays := []Play{inPlay("ana", daily.Flag, day), ended("bia", daily.Flag, day, 1, 1000)}
		return row(t, Build(Week, members("ana", "bia"), plays, "ana", today), "bia").Points
	}
	if got := points(today - 1); got != 0 {
		t.Errorf("yesterday's round, which ana can still play, shows %d points", got)
	}
	if got := points(today - 2); got != 1000 {
		t.Errorf("a round ana can no longer play shows %d points, want 1000", got)
	}
}

func TestAnUnrankedRoundOnlyShowsItWasPlayed(t *testing.T) {
	unranked := Play{User: "bia", Mode: daily.Flag, Day: today, Status: daily.Won, Guesses: 1}
	table := Build(Day, members("ana", "bia"), []Play{ended("ana", daily.Flag, today, 1, 1000), unranked}, "ana", today)
	r, played := row(t, table, "bia").Rounds[daily.Flag]
	if !played || r.Points != nil || r.Guesses != nil {
		t.Errorf("%+v %v", r, played)
	}
}

func climbed(user string, day, height, points int) Play {
	return Play{User: user, Mode: daily.Path, Day: day, Status: daily.Won, Points: &points, Height: &height}
}

func TestAClimbAddsToTheDayAndTellsItsHeight(t *testing.T) {
	table := Build(Day, members("ana", "bia"), []Play{
		climbed("ana", today, 5310, 600), climbed("bia", today, 8849, 1000), ended("ana", daily.Flag, today, 2, 870),
	}, "ana", today)
	ana, bia := row(t, table, "ana"), row(t, table, "bia")
	if !table.Open[daily.Path] || ana.Points != 1470 || ana.Position != 1 || bia.Points != 1000 {
		t.Errorf("open %v, ana %+v, bia %+v", table.Open, ana, bia)
	}
	if r := bia.Rounds[daily.Path]; r.Points == nil || *r.Points != 1000 || r.Height == nil || *r.Height != 8849 || r.Guesses != nil {
		t.Errorf("bia's climb: %+v", r)
	}
	if r := ana.Rounds[daily.Flag]; r.Height != nil {
		t.Errorf("a flag round has a height: %+v", r)
	}
}

// Someone on a version of the game without the climb never ends one: the
// others' stay closed today, count once the day is past, and hold back nothing else.
func TestAClimbIsClosedToWhoDoesNotPlayIt(t *testing.T) {
	plays := []Play{
		climbed("bia", today, 8849, 1000),
		ended("ana", daily.Flag, today, 1, 1000), ended("bia", daily.Flag, today, 2, 870),
	}
	day := Build(Day, members("ana", "bia"), plays, "ana", today)
	r, played := row(t, day, "bia").Rounds[daily.Path]
	if day.Open[daily.Path] || !played || r.Points != nil || r.Height != nil {
		t.Errorf("open %v, bia's climb %+v %v", day.Open, r, played)
	}
	if got := row(t, day, "bia").Points; got != 870 {
		t.Errorf("the day shows %d points, want 870", got)
	}
	plays = append(plays, climbed("bia", today-1, 5310, 600))
	if got := row(t, Build(Week, members("ana", "bia"), plays, "ana", today), "bia").Points; got != 1470 {
		t.Errorf("the week shows %d points, want 1470", got)
	}
}

func TestAPlayOfSomeoneWhoLeftIsIgnored(t *testing.T) {
	table := Build(Day, members("ana"), []Play{ended("eva", daily.Flag, today, 1, 1000)}, "ana", today)
	if len(table.Rows) != 1 || table.Rows[0].Points != 0 {
		t.Errorf("%+v", table.Rows)
	}
}
