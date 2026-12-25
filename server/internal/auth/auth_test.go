package auth

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"math/big"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

const issuer = "http://project.test/auth/v1"

type fixture struct {
	key    *ecdsa.PrivateKey
	server *httptest.Server
	hits   int
	// down makes the key endpoint fail; revoked makes it publish no keys; garbled makes it answer something else.
	down, revoked bool
	garbled       string
	// asked, when set, gets a value as each request arrives, which then waits for answer.
	asked, answer chan struct{}
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	f := &fixture{key: key}
	f.server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		f.hits++
		if f.asked != nil {
			f.asked <- struct{}{}
			<-f.answer
		}
		if f.down {
			http.Error(w, "down", http.StatusServiceUnavailable)
			return
		}
		if f.garbled != "" {
			w.Write([]byte(f.garbled))
			return
		}
		if f.revoked {
			json.NewEncoder(w).Encode(map[string]any{"keys": []any{}})
			return
		}
		pad := func(n *big.Int) string { return base64.RawURLEncoding.EncodeToString(n.FillBytes(make([]byte, 32))) }
		json.NewEncoder(w).Encode(map[string]any{"keys": []map[string]string{{
			"kty": "EC", "crv": "P-256", "alg": "ES256", "use": "sig", "kid": "k1",
			"x": pad(key.X), "y": pad(key.Y),
		}}})
	}))
	t.Cleanup(f.server.Close)
	return f
}

func (f *fixture) token(t *testing.T, mutate func(*jwt.RegisteredClaims, jwt.MapClaims)) string {
	t.Helper()
	reg := jwt.RegisteredClaims{
		Subject:   "11111111-1111-1111-1111-111111111111",
		Issuer:    issuer,
		Audience:  jwt.ClaimStrings{"authenticated"},
		ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
	}
	claims := jwt.MapClaims{"role": "authenticated"}
	if mutate != nil {
		mutate(&reg, claims)
	}
	claims["sub"], claims["iss"], claims["aud"], claims["exp"] = reg.Subject, reg.Issuer, reg.Audience, reg.ExpiresAt
	if reg.Subject == "" {
		delete(claims, "sub")
	}
	tok := jwt.NewWithClaims(jwt.SigningMethodES256, claims)
	tok.Header["kid"] = "k1"
	s, err := tok.SignedString(f.key)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func TestVerifyAcceptsAValidToken(t *testing.T) {
	f := newFixture(t)
	v := New(f.server.URL, issuer, "")
	sub, err := v.Verify(f.token(t, nil))
	if err != nil || sub != "11111111-1111-1111-1111-111111111111" {
		t.Fatalf("got %q, %v", sub, err)
	}
}

func TestVerifyRejects(t *testing.T) {
	f := newFixture(t)
	v := New(f.server.URL, issuer, "")
	other, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	forged := jwt.NewWithClaims(jwt.SigningMethodES256, jwt.MapClaims{
		"sub": "x", "iss": issuer, "aud": "authenticated", "role": "authenticated",
		"exp": time.Now().Add(time.Hour).Unix(),
	})
	forged.Header["kid"] = "k1"
	forgedToken, _ := forged.SignedString(other)

	cases := map[string]string{
		"signed by another key": forgedToken,
		"expired": f.token(t, func(r *jwt.RegisteredClaims, _ jwt.MapClaims) {
			r.ExpiresAt = jwt.NewNumericDate(time.Now().Add(-time.Minute))
		}),
		"wrong issuer":   f.token(t, func(r *jwt.RegisteredClaims, _ jwt.MapClaims) { r.Issuer = "http://evil.test" }),
		"wrong audience": f.token(t, func(r *jwt.RegisteredClaims, _ jwt.MapClaims) { r.Audience = jwt.ClaimStrings{"other"} }),
		"anon role":      f.token(t, func(_ *jwt.RegisteredClaims, c jwt.MapClaims) { c["role"] = "anon" }),
		"no subject":     f.token(t, func(r *jwt.RegisteredClaims, _ jwt.MapClaims) { r.Subject = "" }),
		"garbage":        "not.a.jwt",
	}
	for name, token := range cases {
		if sub, err := v.Verify(token); err == nil {
			t.Errorf("%s: accepted, sub %q", name, sub)
		}
	}
}

func TestVerifyRejectsNoneAlgorithm(t *testing.T) {
	f := newFixture(t)
	v := New(f.server.URL, issuer, "")
	tok := jwt.NewWithClaims(jwt.SigningMethodNone, jwt.MapClaims{
		"sub": "x", "iss": issuer, "aud": "authenticated", "role": "authenticated",
		"exp": time.Now().Add(time.Hour).Unix(),
	})
	tok.Header["kid"] = "k1"
	s, _ := tok.SignedString(jwt.UnsafeAllowNoneSignatureType)
	if _, err := v.Verify(s); err == nil {
		t.Error("accepted an unsigned token")
	}
}

func TestVerifyCachesTheKeys(t *testing.T) {
	f := newFixture(t)
	v := New(f.server.URL, issuer, "")
	for i := 0; i < 3; i++ {
		if _, err := v.Verify(f.token(t, nil)); err != nil {
			t.Fatal(err)
		}
	}
	if f.hits != 1 {
		t.Errorf("fetched the keys %d times, want 1", f.hits)
	}
}

func TestARevokedKeyStopsWorkingOnceTheCacheAges(t *testing.T) {
	f := newFixture(t)
	v := New(f.server.URL, issuer, "")
	clock := time.Now()
	v.now = func() time.Time { return clock }
	if _, err := v.Verify(f.token(t, nil)); err != nil {
		t.Fatal(err)
	}
	f.revoked = true
	clock = clock.Add(keysMaxAge - time.Second)
	if _, err := v.Verify(f.token(t, nil)); err != nil {
		t.Errorf("a fresh cache is trusted: %v", err)
	}
	clock = clock.Add(2 * time.Second)
	if _, err := v.Verify(f.token(t, nil)); err == nil {
		t.Error("a key the project removed was still accepted after the cache aged")
	}
}

func TestAFailedRefreshKeepsTheKeysAndIsNotRetriedAtOnce(t *testing.T) {
	f := newFixture(t)
	v := New(f.server.URL, issuer, "")
	clock := time.Now()
	v.now = func() time.Time { return clock }
	if _, err := v.Verify(f.token(t, nil)); err != nil {
		t.Fatal(err)
	}
	f.down = true
	clock = clock.Add(keysMaxAge)
	for i := 0; i < 3; i++ {
		if _, err := v.Verify(f.token(t, nil)); err != nil {
			t.Fatalf("the project being down signed the player out: %v", err)
		}
	}
	if f.hits != 2 {
		t.Errorf("fetched the keys %d times, want 2 (one refresh attempt)", f.hits)
	}
	clock = clock.Add(refetchAfter)
	v.Verify(f.token(t, nil))
	if f.hits != 3 {
		t.Errorf("fetched the keys %d times, want 3 (retried after refetchAfter)", f.hits)
	}
}

// A project that is down says nothing about the token: only once it answers is a token refused.
func TestWithoutTheKeysATokenIsNotRefused(t *testing.T) {
	f := newFixture(t)
	v := New(f.server.URL, issuer, "")
	clock := time.Now()
	v.now = func() time.Time { return clock }
	f.down = true
	for range 2 { // the second without asking the project again
		if _, err := v.Verify(f.token(t, nil)); !errors.Is(err, ErrNoKeys) {
			t.Errorf("with the project down: %v, want ErrNoKeys", err)
		}
	}
	if f.hits != 1 {
		t.Errorf("fetched the keys %d times, want 1", f.hits)
	}
	f.down, f.revoked = false, true
	clock = clock.Add(refetchAfter)
	for range 2 {
		if _, err := v.Verify(f.token(t, nil)); err == nil || errors.Is(err, ErrNoKeys) {
			t.Errorf("with a key the project does not have: %v, want a refusal", err)
		}
	}
}

func TestAnAnswerWithoutTheKeysKeepsTheOnesHeld(t *testing.T) {
	f := newFixture(t)
	v := New(f.server.URL, issuer, "")
	clock := time.Now()
	v.now = func() time.Time { return clock }
	if _, err := v.Verify(f.token(t, nil)); err != nil {
		t.Fatal(err)
	}
	for _, answer := range []string{"{}", `{"keys":[{}]}`} {
		f.garbled = answer
		clock = clock.Add(keysMaxAge)
		if _, err := v.Verify(f.token(t, nil)); err != nil {
			t.Errorf("%s signed the player out: %v", answer, err)
		}
	}
}

func TestAnAgedKeyIsNotTrustedWhileTheKeysAreFetched(t *testing.T) {
	f := newFixture(t)
	v := New(f.server.URL, issuer, "")
	good := f.token(t, nil)
	clock := time.Now()
	v.now = func() time.Time { return clock }
	if _, err := v.Verify(good); err != nil {
		t.Fatal(err)
	}
	clock = clock.Add(keysMaxAge)
	f.revoked, f.asked, f.answer = true, make(chan struct{}), make(chan struct{})
	results := make(chan error, 2)
	verify := func() {
		_, err := v.Verify(good)
		results <- err
	}
	go verify()
	<-f.asked // the refresh is under way
	go verify()
	select {
	case err := <-results:
		t.Errorf("answered before the refresh ended: %v", err)
		results <- err
	case <-time.After(100 * time.Millisecond):
	}
	close(f.answer)
	for range 2 {
		if err := <-results; err == nil {
			t.Error("a revoked key was accepted")
		}
	}
}

func TestATokenWhoseKeyIsHeldDoesNotWaitForAFetch(t *testing.T) {
	f := newFixture(t)
	v := New(f.server.URL, issuer, "")
	good := f.token(t, nil)
	clock := time.Now()
	v.now = func() time.Time { return clock }
	if _, err := v.Verify(good); err != nil {
		t.Fatal(err)
	}
	clock = clock.Add(refetchAfter)
	f.asked, f.answer = make(chan struct{}), make(chan struct{})
	unknown := jwt.NewWithClaims(jwt.SigningMethodES256, jwt.MapClaims{})
	unknown.Header["kid"] = "k2"
	forged, err := unknown.SignedString(f.key)
	if err != nil {
		t.Fatal(err)
	}
	refused := make(chan error, 1)
	go func() {
		_, err := v.Verify(forged)
		refused <- err
	}()
	<-f.asked // the fetch is under way
	checked := make(chan error, 1)
	go func() {
		_, err := v.Verify(good)
		checked <- err
	}()
	select {
	case err := <-checked:
		if err != nil {
			t.Error(err)
		}
	case <-time.After(2 * time.Second):
		t.Error("a token whose key is held waited for the fetch")
	}
	close(f.answer)
	if err := <-refused; err == nil || errors.Is(err, ErrNoKeys) {
		t.Errorf("a key the project does not have: %v, want a refusal", err)
	}
}

func TestTokensArrivingBeforeTheKeysShareOneFetch(t *testing.T) {
	f := newFixture(t)
	f.asked, f.answer = make(chan struct{}, 5), make(chan struct{})
	v := New(f.server.URL, issuer, "")
	good := f.token(t, nil)
	results := make(chan error, 5)
	for range 5 {
		go func() {
			_, err := v.Verify(good)
			results <- err
		}()
	}
	<-f.asked
	close(f.answer)
	for range 5 {
		if err := <-results; err != nil {
			t.Error(err)
		}
	}
	if f.hits != 1 {
		t.Errorf("fetched the keys %d times, want 1", f.hits)
	}
}

func TestVerifyHS256WithTheSharedSecret(t *testing.T) {
	secret := "super-secret-jwt-token-with-at-least-32-characters-long"
	v := New("http://unused.invalid", issuer, secret)
	mk := func(key string) string {
		tok := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
			"sub": "u1", "iss": issuer, "aud": "authenticated", "role": "authenticated",
			"exp": time.Now().Add(time.Hour).Unix(),
		})
		s, _ := tok.SignedString([]byte(key))
		return s
	}
	if sub, err := v.Verify(mk(secret)); err != nil || sub != "u1" {
		t.Errorf("valid HS256: %q, %v", sub, err)
	}
	if _, err := v.Verify(mk("another secret that is long enough 123")); err == nil {
		t.Error("accepted HS256 signed with the wrong secret")
	}
	// Without the secret configured, HS256 is never accepted.
	if _, err := New("http://unused.invalid", issuer, "").Verify(mk(secret)); err == nil {
		t.Error("accepted HS256 with no secret configured")
	}
}
