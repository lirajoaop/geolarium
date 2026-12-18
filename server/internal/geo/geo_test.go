package geo

import (
	"math"
	"testing"
)

func load(t *testing.T) *Geo {
	t.Helper()
	g, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	return g
}

func TestLoadHasEveryPlayableCountry(t *testing.T) {
	g := load(t)
	if got := len(g.IDs()); got != 197 {
		t.Fatalf("got %d countries, want 197", got)
	}
	ids := g.IDs()
	for i := 1; i < len(ids); i++ {
		if ids[i-1] >= ids[i] {
			t.Fatalf("ids are not sorted and unique at %d: %s, %s", i, ids[i-1], ids[i])
		}
	}
}

// The expected values come from the game's TypeScript engine (src/engine/geo.ts
// and distances.json), which the client used to compute the same numbers.
func TestKmAndBearingMatchTheClientEngine(t *testing.T) {
	g := load(t)
	cases := []struct {
		from, to string
		km       int
		bearing  float64
	}{
		{"BRA", "JPN", 13821, 337.61976986510876},
		{"ARG", "CHL", 0, 302.07678356364477},
		{"NOR", "AUS", 11369, 73.92458552937813},
		{"FRA", "DEU", 0, 40.27045761427769},
		{"USA", "RUS", 85, 351.48855281576874},
	}
	for _, c := range cases {
		km, ok := g.Km(c.from, c.to)
		if !ok || km != c.km {
			t.Errorf("Km(%s,%s) = %d, %v; want %d", c.from, c.to, km, ok, c.km)
		}
		b, ok := g.Bearing(c.from, c.to)
		if !ok || math.Abs(b-c.bearing) > 1e-9 {
			t.Errorf("Bearing(%s,%s) = %v, %v; want %v", c.from, c.to, b, ok, c.bearing)
		}
	}
}

func TestUnknownCountry(t *testing.T) {
	g := load(t)
	if _, ok := g.Km("BRA", "XXX"); ok {
		t.Error("Km accepted an unknown country")
	}
	if _, ok := g.Bearing("XXX", "BRA"); ok {
		t.Error("Bearing accepted an unknown country")
	}
	if g.Has("XXX") || !g.Has("BRA") {
		t.Error("Has is wrong")
	}
}

func TestHintsGoFromBroadestAndNeverNameTheCountry(t *testing.T) {
	g := load(t)
	hints, ok := g.Hints("BRA", 4)
	if !ok || len(hints) != 4 {
		t.Fatalf("got %d hints, ok=%v", len(hints), ok)
	}
	kinds := []string{"region", "language", "currency", "initial"}
	for i, h := range hints {
		if h.Kind != kinds[i] {
			t.Errorf("hint %d is %q, want %q", i, h.Kind, kinds[i])
		}
	}
	if hints[0].Subregion != "South America" || hints[3].Initial["pt"] != "B" {
		t.Errorf("unexpected hint values: %+v", hints)
	}
	if two, _ := g.Hints("BRA", 2); len(two) != 2 {
		t.Errorf("asked for 2 hints, got %d", len(two))
	}
}
