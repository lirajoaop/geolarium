// Package geo holds what the daily server needs to know about each country:
// where it lies, how far it is from every other, and the facts hints reveal.
// geo.json is generated from the game's data by `npm run data`.
package geo

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"math"
	"sort"
)

//go:embed geo.json
var raw []byte

type country struct {
	ID         string            `json:"id"`
	Iso2       string            `json:"iso2"`
	Lat        float64           `json:"lat"`
	Lng        float64           `json:"lng"`
	Subregion  string            `json:"subregion"`
	Languages  []string          `json:"languages"`
	Currencies []string          `json:"currencies"`
	Initial    map[string]string `json:"initial"`
}

// Geo answers questions about the playable countries.
type Geo struct {
	countries map[string]country
	index     map[string]int // position in the distance matrix
	km        []int
	ids       []string
}

// Hint is one fact about the answer. The client names the codes in each language.
type Hint struct {
	Kind      string            `json:"kind"`
	Subregion string            `json:"subregion,omitempty"`
	Codes     []string          `json:"codes,omitempty"`
	Initial   map[string]string `json:"initial,omitempty"`
}

// Load reads the embedded data.
func Load() (*Geo, error) {
	var file struct {
		Countries []country `json:"countries"`
		Km        []int     `json:"km"`
	}
	if err := json.Unmarshal(raw, &file); err != nil {
		return nil, fmt.Errorf("geo.json: %w", err)
	}
	n := len(file.Countries)
	if len(file.Km) != n*n {
		return nil, fmt.Errorf("geo.json: %d distances for %d countries", len(file.Km), n)
	}
	g := &Geo{countries: make(map[string]country, n), index: make(map[string]int, n), km: file.Km}
	for i, c := range file.Countries {
		g.countries[c.ID] = c
		g.index[c.ID] = i
		g.ids = append(g.ids, c.ID)
	}
	sort.Strings(g.ids)
	return g, nil
}

// IDs lists every playable country, sorted.
func (g *Geo) IDs() []string { return append([]string(nil), g.ids...) }

// Has reports whether id is a playable country.
func (g *Geo) Has(id string) bool { _, ok := g.countries[id]; return ok }

// Iso2 is the lowercase ISO 3166-1 alpha-2 code, the name of the flag file.
func (g *Geo) Iso2(id string) (string, bool) {
	c, ok := g.countries[id]
	return c.Iso2, ok
}

// Km is the border-to-border distance between two countries.
func (g *Geo) Km(a, b string) (int, bool) {
	i, okA := g.index[a]
	j, okB := g.index[b]
	if !okA || !okB {
		return 0, false
	}
	return g.km[i*len(g.ids)+j], true
}

// Bearing is the initial great-circle bearing in degrees (0 north, clockwise)
// from a to b, between their reference points.
func (g *Geo) Bearing(a, b string) (float64, bool) {
	from, okA := g.countries[a]
	to, okB := g.countries[b]
	if !okA || !okB {
		return 0, false
	}
	const rad = math.Pi / 180
	phi1, phi2 := from.Lat*rad, to.Lat*rad
	dLng := (to.Lng - from.Lng) * rad
	y := math.Sin(dLng) * math.Cos(phi2)
	x := math.Cos(phi1)*math.Sin(phi2) - math.Sin(phi1)*math.Cos(phi2)*math.Cos(dLng)
	deg := math.Mod(math.Atan2(y, x)/rad, 360)
	if deg < 0 {
		deg += 360
	}
	return deg, true
}

// Hints returns the first n hints about a country, from the broadest:
// region, languages, currencies, initial.
func (g *Geo) Hints(id string, n int) ([]Hint, bool) {
	c, ok := g.countries[id]
	if !ok {
		return nil, false
	}
	all := []Hint{
		{Kind: "region", Subregion: c.Subregion},
		{Kind: "language", Codes: c.Languages},
		{Kind: "currency", Codes: c.Currencies},
		{Kind: "initial", Initial: c.Initial},
	}
	if n < 0 {
		n = 0
	}
	if n > len(all) {
		n = len(all)
	}
	return all[:n], true
}
