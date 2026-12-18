package api

import (
	"sync"
	"time"
)

// Limiter is a token bucket per client: `burst` requests at once, then `rate`
// more each second. It lives in memory, so it holds for one instance only.
type Limiter struct {
	rate, burst float64
	mu          sync.Mutex
	buckets     map[string]*bucket
	lastSweep   time.Time
	now         func() time.Time
}

type bucket struct {
	tokens float64
	at     time.Time
}

func NewLimiter(burst, ratePerSecond float64) *Limiter {
	return &Limiter{rate: ratePerSecond, burst: burst, buckets: map[string]*bucket{}, now: time.Now}
}

// Allow spends a token of the client's bucket, if it has one.
func (l *Limiter) Allow(client string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	l.sweep(now)
	b, ok := l.buckets[client]
	if !ok {
		b = &bucket{tokens: l.burst, at: now}
		l.buckets[client] = b
	}
	b.tokens = min(l.burst, b.tokens+now.Sub(b.at).Seconds()*l.rate)
	b.at = now
	if b.tokens < 1 {
		return false
	}
	b.tokens--
	return true
}

// sweep forgets clients whose bucket has been full for a while, so the map cannot grow forever.
func (l *Limiter) sweep(now time.Time) {
	if now.Sub(l.lastSweep) < time.Minute {
		return
	}
	l.lastSweep = now
	for client, b := range l.buckets {
		if now.Sub(b.at) > 10*time.Minute {
			delete(l.buckets, client)
		}
	}
}
