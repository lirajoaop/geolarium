package api

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

func TestScrubRemovesEveryTraceOfTheCountryCode(t *testing.T) {
	in := `<svg xmlns="http://www.w3.org/2000/svg" id="flag-icons-br" viewBox="0 0 640 480">` +
		`<defs><clipPath id="br-a"><path d="M0 0h640v480H0z"/></clipPath></defs>` +
		`<g clip-path="url(#br-a)"><use xlink:href="#br-b"/><path class="br-fil1 br-str2" d="m1 2 1zm-9"/></g>` +
		`<style>.br-fil1{fill:red}</style></svg>`
	out := string(scrub([]byte(in), "br"))
	if strings.Contains(out, "br") {
		t.Errorf("the code survived: %s", out)
	}
	for _, kept := range []string{`id="f-a"`, `url(#f-a)`, `xlink:href="#f-b"`, `class="f-fil1 f-str2"`, `.f-fil1{`, `viewBox="0 0 640 480"`} {
		if !strings.Contains(out, kept) {
			t.Errorf("missing %q in %s", kept, out)
		}
	}
}

// Path data such as "1zm-9" is drawing, not a name: it must be left alone.
func TestScrubLeavesPathDataAlone(t *testing.T) {
	in := `<svg id="flag-icons-zm"><path d="M2 2.8 1zm-9 0 zm-1.5"/><g id="zm-a"/></svg>`
	out := string(scrub([]byte(in), "zm"))
	if !strings.Contains(out, `d="M2 2.8 1zm-9 0 zm-1.5"`) || strings.Contains(out, `id="zm-a"`) || strings.Contains(out, "flag-icons") {
		t.Errorf("got %s", out)
	}
}

var (
	drawing   = regexp.MustCompile(`\s(?:d|points|transform)="[^"]*"`)
	attrValue = regexp.MustCompile(`="([^"]*)"`)
	text      = regexp.MustCompile(`>([^<]+)<`)
)

// trace finds the country code as a token, in any case, in what a flag says
// about itself: attribute values and text, but not the drawing (path data,
// points, transforms), where letters are commands. It shares nothing with scrub.
func trace(svg []byte, iso2 string) string {
	body := drawing.ReplaceAll(svg, nil)
	token := regexp.MustCompile(`(?i)(?:^|[^a-z0-9])` + iso2 + `(?:[^a-z0-9]|$)`)
	var said []string
	for _, m := range attrValue.FindAllSubmatch(body, -1) {
		said = append(said, string(m[1]))
	}
	for _, m := range text.FindAllSubmatch(body, -1) {
		said = append(said, string(m[1]))
	}
	for _, s := range said {
		if token.MatchString(s) {
			return s
		}
	}
	return ""
}

func TestScrubHandlesCapitalisedIds(t *testing.T) {
	in := `<svg id="flag-icons-ni"><linearGradient id="ni-A"/><path fill="url(#ni-A)" d="M0 0h1"/><use href="#ni-a"/></svg>`
	if got := trace(scrub([]byte(in), "ni"), "ni"); got != "" {
		t.Errorf("the code survived in %q", got)
	}
}

func TestScrubDropsTextLabels(t *testing.T) {
	in := `<svg><path d="M0 0h1" aria-label="L"/><path d="M1 1h1" aria-label="I"/></svg>`
	if got := string(scrub([]byte(in), "sm")); strings.Contains(got, "aria-label") {
		t.Errorf("labels survived: %s", got)
	}
}

// Every flag the site serves (from `npm run flags`): none keeps its code.
func TestScrubOnEveryFlag(t *testing.T) {
	files, _ := filepath.Glob("../../../public/flags/*.svg")
	if len(files) == 0 {
		if os.Getenv("CI") != "" {
			t.Fatal("public/flags is missing: in CI this test must run, not be skipped")
		}
		t.Skip("public/flags is not there; run npm run flags")
	}
	if len(files) != 197 {
		t.Errorf("%d flags, want 197", len(files))
	}
	for _, f := range files {
		iso2 := strings.TrimSuffix(filepath.Base(f), ".svg")
		raw, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		if trace(raw, iso2) == "" {
			t.Errorf("%s: the oracle does not see the code in the original file", iso2)
		}
		out := scrub(raw, iso2)
		if got := trace(out, iso2); got != "" {
			t.Errorf("%s: the code survived in %q", iso2, got)
		}
		if strings.Contains(string(out), "aria-label") {
			t.Errorf("%s: a text label survived", iso2)
		}
	}
}
