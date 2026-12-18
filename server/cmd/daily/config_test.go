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
	r.Header.Set("X-Real-IP", "203.0.113.9, 198.51.100.4")
	if got := clientIP("")(r); got != "10.0.0.1" {
		t.Errorf("without a trusted header: %q", got)
	}
	if got := clientIP("X-Real-IP")(r); got != "198.51.100.4" {
		t.Errorf("with a trusted header: %q", got)
	}
	r.Header.Del("X-Real-IP")
	if got := clientIP("X-Real-IP")(r); got != "10.0.0.1" {
		t.Errorf("header missing: %q", got)
	}
}
