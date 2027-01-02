// Command daily serves the daily challenge: it keeps today's answer, answers
// guesses with clues and validates the rounds of signed-in players.
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"net/netip"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/lirajoaop/geolarium/server/internal/api"
	"github.com/lirajoaop/geolarium/server/internal/auth"
	"github.com/lirajoaop/geolarium/server/internal/geo"
	"github.com/lirajoaop/geolarium/server/internal/store"
)

type config struct {
	databaseURL string
	secret      []byte
	supabaseURL string
	issuer      string
	jwtSecret   string
	flagsURL    string
	origins     []string
	port        string
	ipHeader    string
	ipHops      int
	// burst is how many requests a caller may make at once.
	burst int
}

// loadConfig reads the environment and refuses to start on anything unsafe.
func loadConfig(getenv func(string) string) (config, error) {
	c := config{
		databaseURL: getenv("DATABASE_URL"),
		secret:      []byte(getenv("DAILY_SECRET")),
		supabaseURL: strings.TrimRight(getenv("SUPABASE_URL"), "/"),
		jwtSecret:   getenv("SUPABASE_JWT_SECRET"),
		flagsURL:    strings.TrimRight(getenv("FLAGS_BASE_URL"), "/"),
		port:        getenv("PORT"),
		ipHeader:    getenv("CLIENT_IP_HEADER"),
	}
	for name, value := range map[string]string{
		"DATABASE_URL": c.databaseURL, "SUPABASE_URL": c.supabaseURL, "FLAGS_BASE_URL": c.flagsURL,
	} {
		if value == "" {
			return c, fmt.Errorf("%s is not set", name)
		}
	}
	if len(c.secret) < 32 {
		return c, errors.New("DAILY_SECRET must be at least 32 characters")
	}
	for _, o := range strings.Split(getenv("ALLOWED_ORIGINS"), ",") {
		if o = strings.TrimSpace(o); o != "" {
			c.origins = append(c.origins, o)
		}
	}
	if len(c.origins) == 0 {
		return c, errors.New("ALLOWED_ORIGINS is not set")
	}
	if slicesContain(c.origins, "*") {
		return c, errors.New("ALLOWED_ORIGINS must list origins, not *")
	}
	c.burst = 60
	if v := getenv("RATE_LIMIT_BURST"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 {
			return c, errors.New("RATE_LIMIT_BURST must be a whole number of 1 or more")
		}
		c.burst = n
	}
	c.ipHops = 1
	if v := getenv("TRUSTED_PROXIES"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 {
			return c, errors.New("TRUSTED_PROXIES must be a whole number of 1 or more")
		}
		c.ipHops = n
	}
	c.issuer = c.supabaseURL + "/auth/v1"
	if c.port == "" {
		c.port = "8080"
	}
	return c, nil
}

func slicesContain(list []string, s string) bool {
	for _, v := range list {
		if v == s {
			return true
		}
	}
	return false
}

// clientIP names the caller for rate limiting. Behind proxies, `header` is
// the list they append to and `hops` how many of them there are: each adds one
// address at the end, so the caller is `hops` entries from the end. Anything
// before it was sent by the caller and is not trusted. An IPv6 caller is named
// by its /64: a home has all of it, and could take another address each time.
func clientIP(header string, hops int) func(*http.Request) string {
	return func(r *http.Request) string {
		if header != "" {
			if v := r.Header.Get(header); v != "" {
				parts := strings.Split(v, ",")
				i := max(len(parts)-hops, 0)
				return network(strings.TrimSpace(parts[i]))
			}
		}
		host, _, err := net.SplitHostPort(r.RemoteAddr)
		if err != nil {
			return r.RemoteAddr
		}
		return network(host)
	}
}

// network is the address itself for IPv4 and its /64 for IPv6. What is not an
// address is left as it came.
func network(address string) string {
	ip, err := netip.ParseAddr(address)
	if err != nil {
		return address
	}
	ip = ip.Unmap()
	if ip.Is4() {
		return ip.String()
	}
	prefix, err := ip.Prefix(64)
	if err != nil {
		return address
	}
	return prefix.String()
}

func main() {
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stdout, nil)))
	if err := run(); err != nil {
		slog.Error("daily server stopped", "error", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := loadConfig(os.Getenv)
	if err != nil {
		return err
	}
	if cfg.ipHeader == "" {
		slog.Warn("CLIENT_IP_HEADER is not set: behind a proxy every caller shares one rate limit")
	}
	g, err := geo.Load()
	if err != nil {
		return err
	}
	questions, err := geo.LoadQuestions()
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	// A second signal ends the process at once.
	context.AfterFunc(ctx, stop)

	poolConfig, err := pgxpool.ParseConfig(cfg.databaseURL)
	if err != nil {
		return err
	}
	store.Configure(poolConfig)
	pool, err := pgxpool.NewWithConfig(ctx, poolConfig)
	if err != nil {
		return err
	}
	defer pool.Close()
	if err := pool.Ping(ctx); err != nil {
		return fmt.Errorf("database: %w", err)
	}

	db := store.NewPostgres(pool)
	handler := api.New(api.Config{
		Geo:            g,
		Store:          db,
		Groups:         db,
		Climbs:         db,
		Questions:      questions,
		Auth:           auth.New(cfg.supabaseURL, cfg.issuer, cfg.jwtSecret),
		Flags:          api.NewHTTPFlags(cfg.flagsURL),
		Secret:         cfg.secret,
		Now:            time.Now,
		AllowedOrigins: cfg.origins,
		// 60 requests at once by default, then one every two seconds: far above a day's play.
		Limiter:  api.NewLimiter(float64(cfg.burst), 0.5),
		ClientIP: clientIP(cfg.ipHeader, cfg.ipHops),
	})
	srv := &http.Server{
		Addr:              ":" + cfg.port,
		Handler:           handler,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	listener, err := net.Listen("tcp", srv.Addr)
	if err != nil {
		return err
	}
	slog.Info("daily server listening", "addr", srv.Addr)
	return serve(ctx, srv, listener, srv.WriteTimeout)
}

// serve answers requests until ctx is done, then takes no more and gives the
// ones in flight up to patience to end. Those left after that are cut off.
func serve(ctx context.Context, srv *http.Server, listener net.Listener, patience time.Duration) error {
	failed := make(chan error, 1)
	go func() { failed <- srv.Serve(listener) }()
	select {
	case err := <-failed:
		return err
	case <-ctx.Done():
	}
	shutdown, cancel := context.WithTimeout(context.Background(), patience)
	defer cancel()
	if err := srv.Shutdown(shutdown); err != nil {
		srv.Close()
		return fmt.Errorf("requests cut off: %w", err)
	}
	return nil
}
