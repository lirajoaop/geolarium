// Package auth checks the Supabase access tokens players send.
package auth

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rsa"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math/big"
	"net/http"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

// Verifier turns an access token into the player's user id.
type Verifier interface {
	Verify(token string) (userID string, err error)
}

// Keys checks tokens against the project's published signing keys (JWKS),
// fetched on first use, again when a token names a key it does not hold, and
// again once the copy is older than keysMaxAge, so a revoked key stops working.
// A shared secret, when given, also accepts HS256 tokens (legacy projects and
// the local stack).
type Keys struct {
	jwksURL string
	issuer  string
	secret  []byte
	client  *http.Client
	now     func() time.Time

	mu      sync.Mutex
	keys    map[string]any
	fetched time.Time // when the keys held were fetched
	tried   time.Time // when a fetch was last attempted
	failed  bool      // whether that attempt failed
}

// ErrNoKeys means the token could not be checked: the project did not hand out
// its keys. It says nothing about the token.
var ErrNoKeys = errors.New("signing keys unavailable")

// refetchAfter keeps a flood of tokens with unknown key ids from hammering the project.
const refetchAfter = time.Minute

// keysMaxAge bounds how long a key removed from the project keeps being accepted.
const keysMaxAge = time.Hour

// New builds a verifier for a Supabase project: baseURL is the project URL
// (the keys live at /auth/v1/.well-known/jwks.json) and issuer the expected `iss`.
func New(baseURL, issuer, hmacSecret string) *Keys {
	return &Keys{
		jwksURL: baseURL + "/auth/v1/.well-known/jwks.json",
		issuer:  issuer,
		secret:  []byte(hmacSecret),
		client:  &http.Client{Timeout: 5 * time.Second},
		keys:    map[string]any{},
		now:     time.Now,
	}
}

// Verify returns the `sub` of a valid token of a signed-in player, or an error
// that is ErrNoKeys when the token could not be checked.
func (k *Keys) Verify(token string) (string, error) {
	methods := []string{"ES256", "RS256"}
	if len(k.secret) > 0 {
		methods = append(methods, "HS256")
	}
	claims := jwt.MapClaims{}
	_, err := jwt.ParseWithClaims(token, claims, k.keyFor,
		jwt.WithValidMethods(methods),
		jwt.WithIssuer(k.issuer),
		jwt.WithAudience("authenticated"),
		jwt.WithExpirationRequired(),
	)
	if err != nil {
		return "", err
	}
	if role, _ := claims["role"].(string); role != "authenticated" {
		return "", errors.New("not a signed-in player")
	}
	sub, _ := claims["sub"].(string)
	if sub == "" {
		return "", errors.New("token has no subject")
	}
	return sub, nil
}

func (k *Keys) keyFor(t *jwt.Token) (any, error) {
	if _, ok := t.Method.(*jwt.SigningMethodHMAC); ok {
		return k.secret, nil
	}
	kid, _ := t.Header["kid"].(string)
	k.mu.Lock()
	defer k.mu.Unlock()
	now := k.now()
	recentlyTried := !k.tried.IsZero() && now.Sub(k.tried) < refetchAfter
	if !k.fetched.IsZero() && now.Sub(k.fetched) >= keysMaxAge && !recentlyTried {
		// A failed refresh keeps the old keys: the project being briefly
		// unreachable should not sign everyone out.
		if err := k.fetch(); err != nil {
			slog.Warn("refreshing signing keys failed; keeping the cached ones", "error", err)
		}
		recentlyTried = true
	}
	if key, ok := k.keys[kid]; ok {
		return key, nil
	}
	if recentlyTried {
		if k.failed {
			return nil, ErrNoKeys
		}
		return nil, fmt.Errorf("unknown key %q", kid)
	}
	if err := k.fetch(); err != nil {
		return nil, fmt.Errorf("%w: %w", ErrNoKeys, err)
	}
	if key, ok := k.keys[kid]; ok {
		return key, nil
	}
	return nil, fmt.Errorf("unknown key %q", kid)
}

type jwk struct {
	Kty string `json:"kty"`
	Kid string `json:"kid"`
	Crv string `json:"crv"`
	X   string `json:"x"`
	Y   string `json:"y"`
	N   string `json:"n"`
	E   string `json:"e"`
}

func (k *Keys) fetch() error {
	k.tried, k.failed = k.now(), true
	resp, err := k.client.Get(k.jwksURL)
	if err != nil {
		return fmt.Errorf("fetching keys: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("fetching keys: status %d", resp.StatusCode)
	}
	var set struct {
		Keys []jwk `json:"keys"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&set); err != nil {
		return fmt.Errorf("reading keys: %w", err)
	}
	keys := map[string]any{}
	for _, j := range set.Keys {
		if key, err := j.public(); err == nil {
			keys[j.Kid] = key
		}
	}
	k.keys, k.fetched, k.failed = keys, k.now(), false
	return nil
}

func (j jwk) public() (any, error) {
	b64 := func(s string) (*big.Int, error) {
		raw, err := base64.RawURLEncoding.DecodeString(s)
		return new(big.Int).SetBytes(raw), err
	}
	switch j.Kty {
	case "EC":
		if j.Crv != "P-256" {
			return nil, errors.New("unsupported curve")
		}
		x, errX := b64(j.X)
		y, errY := b64(j.Y)
		if errX != nil || errY != nil || !elliptic.P256().IsOnCurve(x, y) {
			return nil, errors.New("bad EC key")
		}
		return &ecdsa.PublicKey{Curve: elliptic.P256(), X: x, Y: y}, nil
	case "RSA":
		n, errN := b64(j.N)
		e, errE := b64(j.E)
		if errN != nil || errE != nil || !e.IsInt64() {
			return nil, errors.New("bad RSA key")
		}
		return &rsa.PublicKey{N: n, E: int(e.Int64())}, nil
	}
	return nil, errors.New("unsupported key type")
}
