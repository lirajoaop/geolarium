package api

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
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
