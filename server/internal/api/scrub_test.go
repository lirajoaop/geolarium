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

// Every flag the site serves, when they are on disk (`npm run flags`): none keeps its code.
func TestScrubOnEveryFlag(t *testing.T) {
	files, _ := filepath.Glob("../../../public/flags/*.svg")
	if len(files) == 0 {
		t.Skip("public/flags is not there; run npm run flags")
	}
	for _, f := range files {
		iso2 := strings.TrimSuffix(filepath.Base(f), ".svg")
		raw, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		out := scrub(raw, iso2)
		trace := regexp.MustCompile(`flag-icons|[-"#.\s(]` + iso2 + `-[a-z]`)
		if loc := trace.FindIndex(out); loc != nil {
			t.Errorf("%s: %q", iso2, out[max(0, loc[0]-20):min(len(out), loc[1]+20)])
		}
	}
}
