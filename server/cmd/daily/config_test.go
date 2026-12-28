package main

import (
	"net/http/httptest"
	"strings"
	"testing"
)

func env(m map[string]string) func(string) string { return func(k string) string { return m[k] } }

var valid = map[string]string{
	"DATABASE_URL":    "postgresql://daily_server:pw@db:5432/postgres",
	"DAILY_SECRET":    strings.Repeat("s", 32),
	"SUPABASE_URL":    "https://abc.supabase.co/",
	"FLAGS_BASE_URL":  "https://geolarium.vercel.app/flags/",
	"ALLOWED_ORIGINS": "https://geolarium.vercel.app, http://localhost:3000",
}

func TestLoadConfig(t *testing.T) {
	c, err := loadConfig(env(valid))
	if err != nil {
		t.Fatal(err)
	}
	if c.issuer != "https://abc.supabase.co/auth/v1" || c.flagsURL != "https://geolarium.vercel.app/flags" || c.port != "8080" {
		t.Errorf("%+v", c)
	}
	if len(c.origins) != 2 || c.origins[1] != "http://localhost:3000" {
		t.Errorf("origins %v", c.origins)
	}
}

func TestLoadConfigRefusesWhatWouldBeUnsafe(t *testing.T) {
	for _, drop := range []string{"DATABASE_URL", "DAILY_SECRET", "SUPABASE_URL", "FLAGS_BASE_URL", "ALLOWED_ORIGINS"} {
		m := map[string]string{}
		for k, v := range valid {
			if k != drop {
				m[k] = v
			}
		}
		if _, err := loadConfig(env(m)); err == nil {
			t.Errorf("started without %s", drop)
		}
	}
	short := map[string]string{}
	for k, v := range valid {
		short[k] = v
	}
	short["DAILY_SECRET"] = "too short"
	if _, err := loadConfig(env(short)); err == nil {
		t.Error("accepted a short secret")
	}
	wild := map[string]string{}
	for k, v := range valid {
		wild[k] = v
	}
	wild["ALLOWED_ORIGINS"] = "*"
	if _, err := loadConfig(env(wild)); err == nil {
		t.Error("accepted a wildcard origin")
	}
}

func TestClientIPFromTheProxyHeader(t *testing.T) {
	r := httptest.NewRequest("GET", "/", nil)
	r.RemoteAddr = "10.0.0.1:5555"
	// The caller sent 203.0.113.9 itself; the first proxy added 198.51.100.4, the second 192.0.2.7.
	r.Header.Set("X-Forwarded-For", "203.0.113.9, 198.51.100.4, 192.0.2.7")
	if got := clientIP("", 1)(r); got != "10.0.0.1" {
		t.Errorf("without a trusted header: %q", got)
	}
	if got := clientIP("X-Forwarded-For", 1)(r); got != "192.0.2.7" {
		t.Errorf("one proxy: %q", got)
	}
	if got := clientIP("X-Forwarded-For", 2)(r); got != "198.51.100.4" {
		t.Errorf("two proxies: %q", got)
	}
	if got := clientIP("X-Forwarded-For", 9)(r); got != "203.0.113.9" {
		t.Errorf("more proxies than entries: %q", got)
	}
	r.Header.Del("X-Forwarded-For")
	if got := clientIP("X-Forwarded-For", 1)(r); got != "10.0.0.1" {
		t.Errorf("header missing: %q", got)
	}
}

func TestClientIPCountsAnIPv6HomeAsOneCaller(t *testing.T) {
	for address, want := range map[string]string{
		"2001:db8:1:2::7":         "2001:db8:1:2::/64",
		"2001:db8:1:2:ffff:1:2:3": "2001:db8:1:2::/64",
		"2001:db8:1:3::7":         "2001:db8:1:3::/64",
		"fe80::1%eth0":            "fe80::/64",
		"198.51.100.4":            "198.51.100.4",
		"::ffff:198.51.100.4":     "198.51.100.4",
		"not an address":          "not an address",
	} {
		r := httptest.NewRequest("GET", "/", nil)
		r.Header.Set("X-Real-IP", address)
		if got := clientIP("X-Real-IP", 1)(r); got != want {
			t.Errorf("%s from the header: %q, want %q", address, got, want)
		}
	}
	r := httptest.NewRequest("GET", "/", nil)
	r.RemoteAddr = "[2001:db8:1:2::7]:5555"
	if got := clientIP("", 1)(r); got != "2001:db8:1:2::/64" {
		t.Errorf("from the connection: %q", got)
	}
}

func TestTrustedProxies(t *testing.T) {
	c, _ := loadConfig(env(valid))
	if c.ipHops != 1 {
		t.Errorf("default hops %d", c.ipHops)
	}
	for value, ok := range map[string]bool{"2": true, "0": false, "-1": false, "two": false} {
		m := map[string]string{"TRUSTED_PROXIES": value}
		for k, v := range valid {
			m[k] = v
		}
		c, err := loadConfig(env(m))
		if (err == nil) != ok {
			t.Errorf("TRUSTED_PROXIES=%s: err %v", value, err)
		}
		if ok && c.ipHops != 2 {
			t.Errorf("TRUSTED_PROXIES=%s: hops %d", value, c.ipHops)
		}
	}
}

func TestRateLimitBurst(t *testing.T) {
	if c, _ := loadConfig(env(valid)); c.burst != 60 {
		t.Errorf("default burst %d", c.burst)
	}
	for value, ok := range map[string]bool{"500": true, "0": false, "-1": false, "many": false} {
		m := map[string]string{"RATE_LIMIT_BURST": value}
		for k, v := range valid {
			m[k] = v
		}
		c, err := loadConfig(env(m))
		if (err == nil) != ok {
			t.Errorf("RATE_LIMIT_BURST=%s: err %v", value, err)
		}
		if ok && c.burst != 500 {
			t.Errorf("RATE_LIMIT_BURST=%s: burst %d", value, c.burst)
		}
	}
}
