package api

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestHTTPFlagsFetchesOnceAndOnlyFlagFiles(t *testing.T) {
	hits := 0
	origin := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits++
		if r.URL.Path != "/flags/br.svg" {
			http.NotFound(w, r)
			return
		}
		w.Write([]byte("<svg>br</svg>"))
	}))
	defer origin.Close()
	f := NewHTTPFlags(origin.URL + "/flags")
	for i := 0; i < 3; i++ {
		b, err := f.Flag(context.Background(), "br")
		if err != nil || string(b) != "<svg>br</svg>" {
			t.Fatalf("%q %v", b, err)
		}
	}
	if hits != 1 {
		t.Errorf("fetched %d times, want 1", hits)
	}
	for _, bad := range []string{"../x", "BR", "bra", ""} {
		if _, err := f.Flag(context.Background(), bad); err == nil {
			t.Errorf("accepted %q", bad)
		}
	}
	if _, err := f.Flag(context.Background(), "xx"); err == nil {
		t.Error("a missing flag was not an error")
	}
}

func TestHTTPFlagsFollowsTheSite(t *testing.T) {
	drawing, etag, down := "old", `"1"`, false
	var statuses []int
	origin := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		status := http.StatusOK
		switch {
		case down:
			status = http.StatusBadGateway
		case etag != "" && r.Header.Get("If-None-Match") == etag:
			status = http.StatusNotModified
		}
		statuses = append(statuses, status)
		if etag != "" {
			w.Header().Set("ETag", etag)
		}
		w.WriteHeader(status)
		if status == http.StatusOK {
			w.Write([]byte(drawing))
		}
	}))
	defer origin.Close()
	now := time.Date(2026, 12, 25, 12, 0, 0, 0, time.UTC)
	f := NewHTTPFlags(origin.URL)
	f.now = func() time.Time { return now }

	steps := []struct {
		name   string
		change func()
		want   string
		// asked is what the site answered, or 0 when it was not asked.
		asked int
	}{
		{"the first time", func() {}, "old", http.StatusOK},
		{"new drawing, within the hour", func() { drawing, etag = "new", `"2"` }, "old", 0},
		{"an hour later", func() { now = now.Add(flagFresh) }, "new", http.StatusOK},
		{"right after", func() {}, "new", 0},
		{"unchanged after another hour", func() { now = now.Add(flagFresh) }, "new", http.StatusNotModified},
		{"right after being confirmed", func() {}, "new", 0},
		{"the site is down", func() { now, down = now.Add(flagFresh), true }, "new", http.StatusBadGateway},
		{"not asked at once again", func() {}, "new", 0},
		{"back within a minute, with another drawing", func() { now, down, drawing, etag = now.Add(flagRetry), false, "newer", "" }, "newer", http.StatusOK},
		{"with no ETag, read whole", func() { now, drawing = now.Add(flagFresh), "newest" }, "newest", http.StatusOK},
	}
	for _, s := range steps {
		s.change()
		statuses = nil
		b, err := f.Flag(context.Background(), "br")
		if err != nil || string(b) != s.want {
			t.Errorf("%s: %q %v, want %q", s.name, b, err, s.want)
		}
		if (s.asked == 0 && len(statuses) > 0) || (s.asked != 0 && (len(statuses) != 1 || statuses[0] != s.asked)) {
			t.Errorf("%s: the site answered %v, want %d", s.name, statuses, s.asked)
		}
	}
}
