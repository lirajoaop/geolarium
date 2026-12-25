package api

import (
	"bytes"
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

const (
	// flagFresh is how long a flag is served before asking the site whether it changed.
	flagFresh = time.Hour
	// flagRetry is the wait after the site failed to say.
	flagRetry = time.Minute
	// flagPatience is how long that question may hold a player who can have the copy at hand.
	flagPatience = 2 * time.Second
	// flagMaxBytes is well above the largest flag, under 200 KB.
	flagMaxBytes = 2 << 20
)

// HTTPFlags reads the flags the site itself serves (public/flags), so the
// server needs no copy of them. Each is kept, and checked again now and then:
// a deploy of the site may bring a new drawing.
type HTTPFlags struct {
	base   string
	client *http.Client
	now    func() time.Time
	mu     sync.Mutex
	cache  map[string]flagCopy
}

type flagCopy struct {
	svg  []byte
	etag string
	// until is when to ask the site again.
	until time.Time
}

func NewHTTPFlags(baseURL string) *HTTPFlags {
	return &HTTPFlags{base: baseURL, client: &http.Client{Timeout: 5 * time.Second}, now: time.Now, cache: map[string]flagCopy{}}
}

var iso2Pattern = regexp.MustCompile(`^[a-z]{2}$`)

func (f *HTTPFlags) Flag(ctx context.Context, iso2 string) ([]byte, error) {
	if !iso2Pattern.MatchString(iso2) {
		return nil, fmt.Errorf("bad flag code %q", iso2)
	}
	f.mu.Lock()
	kept, ok := f.cache[iso2]
	f.mu.Unlock()
	if ok && f.now().Before(kept.until) {
		return kept.svg, nil
	}
	if ok {
		// The answer is for everyone: a player who leaves meanwhile does not call it off.
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(context.WithoutCancel(ctx), flagPatience)
		defer cancel()
	}
	got, err := f.fetch(ctx, iso2, kept)
	if err != nil && !ok {
		return nil, err
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	if err != nil {
		// An old drawing is better than none, unless another request brought the new one meanwhile.
		got = f.cache[iso2]
		if got.until.Equal(kept.until) {
			got.until = f.now().Add(flagRetry)
		}
	}
	f.cache[iso2] = got
	return got.svg, nil
}

// fetch asks the site for a flag, which answers with no body when `kept` is still the current one.
func (f *HTTPFlags) fetch(ctx context.Context, iso2 string, kept flagCopy) (flagCopy, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, f.base+"/"+iso2+".svg", nil)
	if err != nil {
		return flagCopy{}, err
	}
	if kept.etag != "" {
		req.Header.Set("If-None-Match", kept.etag)
	}
	resp, err := f.client.Do(req)
	if err != nil {
		return flagCopy{}, err
	}
	defer resp.Body.Close()
	until := f.now().Add(flagFresh)
	if resp.StatusCode == http.StatusNotModified && kept.etag != "" {
		return flagCopy{svg: kept.svg, etag: kept.etag, until: until}, nil
	}
	if resp.StatusCode != http.StatusOK {
		return flagCopy{}, fmt.Errorf("flag %s: status %d", iso2, resp.StatusCode)
	}
	svg, err := io.ReadAll(io.LimitReader(resp.Body, flagMaxBytes+1))
	if err != nil {
		return flagCopy{}, err
	}
	// An error page sent as a success would take the place of a good copy.
	if len(svg) > flagMaxBytes || !bytes.HasPrefix(svg, []byte("<svg")) {
		return flagCopy{}, fmt.Errorf("flag %s: the site did not answer with an SVG", iso2)
	}
	return flagCopy{svg: svg, etag: resp.Header.Get("ETag"), until: until}, nil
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
