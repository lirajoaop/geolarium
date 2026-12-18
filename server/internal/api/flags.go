package api

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"sync"
	"time"
)

// FlagSource gives the SVG of a flag by its two-letter code.
type FlagSource interface {
	Flag(ctx context.Context, iso2 string) ([]byte, error)
}

// HTTPFlags reads the flags the site itself serves (public/flags), so the
// server needs no copy of them. Flags never change, so they are kept.
type HTTPFlags struct {
	base   string
	client *http.Client
	mu     sync.Mutex
	cache  map[string][]byte
}

func NewHTTPFlags(baseURL string) *HTTPFlags {
	return &HTTPFlags{base: baseURL, client: &http.Client{Timeout: 5 * time.Second}, cache: map[string][]byte{}}
}

var iso2Pattern = regexp.MustCompile(`^[a-z]{2}$`)

func (f *HTTPFlags) Flag(ctx context.Context, iso2 string) ([]byte, error) {
	if !iso2Pattern.MatchString(iso2) {
		return nil, fmt.Errorf("bad flag code %q", iso2)
	}
	f.mu.Lock()
	cached, ok := f.cache[iso2]
	f.mu.Unlock()
	if ok {
		return cached, nil
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, f.base+"/"+iso2+".svg", nil)
	if err != nil {
		return nil, err
	}
	resp, err := f.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("flag %s: status %d", iso2, resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
	if err != nil {
		return nil, err
	}
	f.mu.Lock()
	f.cache[iso2] = body
	f.mu.Unlock()
	return body, nil
}
