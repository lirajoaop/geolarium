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
	_, ok := l.Take(client)
	return ok
}

// Take is Allow that also says how long until there is a token, when there is none.
func (l *Limiter) Take(client string) (wait time.Duration, ok bool) {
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
		return time.Duration((1 - b.tokens) / l.rate * float64(time.Second)), false
	}
	b.tokens--
	return 0, true
}

// GiveBack returns a token that was spent. A bucket forgotten meanwhile is full already.
func (l *Limiter) GiveBack(client string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if b, ok := l.buckets[client]; ok {
		b.tokens = min(l.burst, b.tokens+1)
	}
}

// sweep forgets clients whose bucket is full again, so the map cannot grow forever.
func (l *Limiter) sweep(now time.Time) {
	if now.Sub(l.lastSweep) < time.Minute {
		return
	}
	l.lastSweep = now
	for client, b := range l.buckets {
		if b.tokens+now.Sub(b.at).Seconds()*l.rate >= l.burst {
			delete(l.buckets, client)
		}
	}
}
