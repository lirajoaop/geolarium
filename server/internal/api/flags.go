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

var (
	rootID      = regexp.MustCompile(`\s+id="flag-icons-[a-z]{2}"`)
	drawingAttr = regexp.MustCompile(`\s(?:d|points|transform)="[^"]*"`)
	ariaLabel   = regexp.MustCompile(`\s+aria-label="[^"]*"`)
)

// scrub takes the country code out of a flag: the root id and the prefix of
// inner ids, references and classes (`br-a`, `url(#br-a)`, `.br-fil1`,
// `ni-A`). Drawing attributes (path data, points, transforms) are copied as
// they are, since there "zm-1" is a command, not a name. Text labels go too:
// San Marino's motto is spelled out letter by letter in `aria-label`s.
func scrub(svg []byte, iso2 string) []byte {
	svg = rootID.ReplaceAll(svg, nil)
	svg = ariaLabel.ReplaceAll(svg, nil)
	prefix := regexp.MustCompile(`([-"#.\s(])` + regexp.QuoteMeta(iso2) + `-([A-Za-z0-9])`)
	var out []byte
	last := 0
	for _, m := range drawingAttr.FindAllIndex(svg, -1) {
		out = append(out, prefix.ReplaceAll(svg[last:m[0]], []byte("${1}f-${2}"))...)
		out = append(out, svg[m[0]:m[1]]...)
		last = m[1]
	}
	return append(out, prefix.ReplaceAll(svg[last:], []byte("${1}f-${2}"))...)
}
