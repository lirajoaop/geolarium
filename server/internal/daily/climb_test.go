package daily

import (
	"errors"
	"reflect"
	"slices"
	"testing"

	"github.com/lirajoaop/geolarium/server/internal/geo"
)

// The same cases run against the game's own scoring (src/engine/scoring.test.ts).
func TestClimbPointsMatchTheGame(t *testing.T) {
	var cases []struct {
		Bands          []int // null reads as 0
		Height, Points int
	}
	fixture(t, "climb-points.json", &cases)
	sums := map[int]bool{}
	for _, c := range cases {
		climb := Climb{Bands: c.Bands}
		if climb.Height() != c.Height || climb.Points() != c.Points {
			t.Errorf("%v: got %d m and %d points, want %d and %d", c.Bands, climb.Height(), climb.Points(), c.Height, c.Points)
		}
		sum := 0
		for _, band := range c.Bands {
			sum += band
		}
		sums[sum] = true
	}
	if len(sums) != geo.Bands*ClimbQuestions+1 {
		t.Errorf("only %d of the heights a climb can end at have a case", len(sums))
	}
}

func TestAnswerClimb(t *testing.T) {
	g := loadGeo(t)
	// Each question takes one country a band; Brazil is wrong in all of them.
	bands := func(ids ...string) geo.Question {
		q := geo.Question{ID: "border:" + ids[0]}
		for i, id := range ids {
			q.Bands[i] = []string{id}
		}
		return q
	}
	questions := []geo.Question{
		bands("ARG", "CHL", "PER", "BOL", "PRY"),
		bands("FRA", "DEU", "ITA", "ESP", "PRT"),
		bands("JPN", "CHN", "KOR", "PRK", "MNG"),
		bands("EGY", "LBY", "TUN", "DZA", "MAR"),
		bands("USA", "CAN", "MEX", "CUB", "HTI"),
	}
	two := Climb{Answers: []string{"PRY", "BRA"}, Bands: []int{5, 0}}
	four := Climb{Answers: []string{"PRY", "BRA", "JPN", "DZA"}, Bands: []int{5, 0, 1, 4}}
	apart := func(c Climb) Climb { c.Unranked = true; return c }

	for _, c := range []struct {
		name  string
		climb Climb
		held  []string
		apart bool
		want  Climb
		err   error
	}{
		{name: "the first answer", held: []string{"PRY"}, want: Climb{Answers: []string{"PRY"}, Bands: []int{5}}},
		{name: "a wrong one", climb: Climb{Answers: []string{"PRY"}, Bands: []int{5}}, held: []string{"PRY", "BRA"}, want: two},
		{name: "the same request again", climb: two, held: []string{"PRY", "BRA"}, want: two},
		{name: "a device behind", climb: four, held: []string{"PRY"}, want: four},
		{name: "a device that did not see the server's start", held: []string{"PRY", "BRA"}, want: apart(two)},
		{name: "answers missed on the way", climb: two, held: []string{"PRY", "BRA", "JPN", "DZA"}, want: apart(four)},
		{name: "a first answer given signed out", held: []string{"PRY"}, apart: true, want: Climb{Answers: []string{"PRY"}, Bands: []int{5}, Unranked: true}},
		{name: "nothing new from a device that played signed out", climb: two, held: []string{"PRY", "BRA"}, apart: true, want: two},
		{name: "out of the ranking for good", climb: apart(two), held: []string{"PRY", "BRA", "JPN"},
			want: Climb{Answers: []string{"PRY", "BRA", "JPN"}, Bands: []int{5, 0, 1}, Unranked: true}},
		{name: "another answer to a question", climb: two, held: []string{"PRY", "FRA"}, err: ErrAnswered},
		{name: "another answer followed by a new one", climb: two, held: []string{"ARG", "BRA", "JPN"}, err: ErrAnswered},
		{name: "a country used before", climb: two, held: []string{"PRY", "BRA", "PRY"}, err: ErrRepeated},
		{name: "an unknown country", climb: two, held: []string{"PRY", "BRA", "XXX"}, err: ErrUnknownCountry},
		{name: "no answers", climb: two, err: ErrBadClimb},
		{name: "a sixth answer", climb: four, held: []string{"PRY", "BRA", "JPN", "DZA", "USA", "CAN"}, err: ErrBadClimb},
	} {
		got, err := AnswerClimb(c.climb, questions, c.held, c.apart, g)
		if !errors.Is(err, c.err) {
			t.Errorf("%s: got error %v, want %v", c.name, err, c.err)
			continue
		}
		if err != nil {
			c.want = c.climb
		}
		if !reflect.DeepEqual(got, c.want) {
			t.Errorf("%s: got %+v, want %+v", c.name, got, c.want)
		}
	}

	over, err := AnswerClimb(four, questions, append(slices.Clone(four.Answers), "HTI"), false, g)
	if err != nil || !over.Finished() || four.Finished() || over.Points() != 600 {
		t.Errorf("the fifth answer: %+v, %v, %d points", over, err, over.Points())
	}
	want := `{"prompts":["border:ARG","border:FRA","border:JPN","border:EGY","border:USA"],"answers":["PRY","BRA","JPN","DZA","HTI"],"bands":[5,null,1,4,5]}`
	if got := string(over.RoundJSON(questions)); got != want {
		t.Errorf("the round for the sync:\ngot  %s\nwant %s", got, want)
	}
}
