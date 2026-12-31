package geo

import "testing"

func TestEveryQuestionHasAnswersInEveryBand(t *testing.T) {
	g := load(t)
	questions, err := LoadQuestions()
	if err != nil {
		t.Fatal(err)
	}
	if len(questions) == 0 {
		t.Fatal("no questions")
	}
	for _, q := range questions {
		seen := map[string]bool{}
		for i, band := range q.Bands {
			if len(band) == 0 {
				t.Errorf("%s has no answer in band %d", q.ID, i+1)
			}
			for _, id := range band {
				if !g.Has(id) || seen[id] {
					t.Errorf("%s has %s, unknown or twice", q.ID, id)
				}
				seen[id] = true
				if q.Band(id) != i+1 {
					t.Errorf("%s: %s is in band %d, not %d", q.ID, id, q.Band(id), i+1)
				}
			}
		}
		if q.Band("XXX") != 0 {
			t.Errorf("%s takes an unknown country", q.ID)
		}
	}
}
