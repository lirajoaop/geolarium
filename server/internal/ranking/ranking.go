// Package ranking turns the plays of a group into its table: who comes where,
// and how much of today's rounds the player looking may see. It has no I/O.
package ranking

import (
	"cmp"
	"slices"

	"github.com/lirajoaop/geolarium/server/internal/daily"
)

// Period is the stretch of days a table adds up.
type Period string

const (
	Day  Period = "day"
	Week Period = "week"
)

// ValidPeriod reports whether s names a period.
func ValidPeriod(s string) bool { return s == string(Day) || s == string(Week) }

// Days are the first and last day of the period that holds today.
func Days(p Period, today int) (first, last int) {
	if p == Week {
		return daily.Week(today)
	}
	return today, today
}

// Member is a player in a group, as the group sees them.
type Member struct {
	// ID is the membership's own id; User, the account's, never leaves the server.
	ID, User string
	Nickname *string
	Title    *string
	Gender   *string
}

// Play is one member's round of one mode on one day.
type Play struct {
	User    string
	Mode    daily.Mode
	Day     int
	Status  daily.Status
	Guesses int
	// Points is nil for a round in play or unranked.
	Points *int
	// Height is how high a climb got, in metres; nil in the other modes, which have guesses.
	Height *int
}

func (p Play) finished() bool { return p.Status == daily.Won || p.Status == daily.Lost }

// Round is what the day's table tells of a member's round: its points, and the
// guesses it took or, for a climb, the height. All nil while the mode is closed
// to the viewer, and for an unranked round.
type Round struct {
	Points  *int `json:"points"`
	Guesses *int `json:"guesses"`
	Height  *int `json:"height,omitempty"`
}

// Row is a member's line in the table.
type Row struct {
	Member
	You    bool
	Owner  bool
	Points int
	// Position is shared by members with the same points: 1, 1, 3.
	Position int
	// Rounds has the rounds the member finished, in the day's table only.
	Rounds map[daily.Mode]Round
}

// Table is a group's ranking as one member sees it.
type Table struct {
	// Open tells, for each mode, whether today's points are in the table.
	Open map[daily.Mode]bool
	Rows []Row
}

type round struct {
	mode daily.Mode
	day  int
}

// Build ranks the members, given in order of arrival, by their plays in the
// period. How a round went can help whoever still has it to play, so a round
// stays closed to the viewer until they finish theirs: today's, and
// yesterday's if they have it in play. Closed points are left out of every
// sum, or the difference between two tables would give them away.
func Build(period Period, members []Member, plays []Play, viewer string, today int) Table {
	finished, playing := map[round]bool{}, map[round]bool{}
	for _, p := range plays {
		if p.User == viewer {
			finished[round{p.Mode, p.Day}] = p.finished()
			playing[round{p.Mode, p.Day}] = !p.finished()
		}
	}
	open := func(r round) bool {
		if r.day >= today {
			return finished[r]
		}
		return r.day < today-1 || !playing[r]
	}

	rows := make([]Row, len(members))
	byUser := make(map[string]*Row, len(members))
	for i, m := range members {
		rows[i] = Row{Member: m, You: m.User == viewer, Owner: i == 0}
		if period == Day {
			rows[i].Rounds = map[daily.Mode]Round{}
		}
		byUser[m.User] = &rows[i]
	}
	for _, p := range plays {
		row := byUser[p.User]
		if row == nil || !p.finished() {
			continue
		}
		shown := Round{}
		if p.Points != nil && open(round{p.Mode, p.Day}) {
			shown = Round{Points: p.Points, Height: p.Height}
			if p.Mode != daily.Path {
				shown.Guesses = &p.Guesses
			}
			row.Points += *p.Points
		}
		if period == Day {
			row.Rounds[p.Mode] = shown
		}
	}

	slices.SortStableFunc(rows, func(a, b Row) int { return cmp.Compare(b.Points, a.Points) })
	for i := range rows {
		rows[i].Position = i + 1
		if i > 0 && rows[i].Points == rows[i-1].Points {
			rows[i].Position = rows[i-1].Position
		}
	}
	return Table{
		Open: map[daily.Mode]bool{
			daily.Path:    open(round{daily.Path, today}),
			daily.HotCold: open(round{daily.HotCold, today}),
			daily.Flag:    open(round{daily.Flag, today}),
		},
		Rows: rows,
	}
}
