package store

import (
	"slices"
	"sync"

	"github.com/lirajoaop/geolarium/server/internal/daily"
)

// maxRemembered bounds the rounds held in memory.
const maxRemembered = 10_000

type playKey struct {
	user string
	mode daily.Mode
	day  int
}

// remembered is a round as this process last saw it. A round not stored yet
// has started false, and the play it would begin with.
type remembered struct {
	play    daily.Play
	started bool
}

// memory holds the rounds last seen of the newest day and the one before it.
// It may be out of date: only the database knows. Safe for concurrent use.
type memory struct {
	mu     sync.Mutex
	rounds map[playKey]remembered
	newest int
}

func (m *memory) get(key playKey) (remembered, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	r, ok := m.rounds[key]
	// A copy: whoever gets it may append to the guesses.
	r.play.Guesses = slices.Clone(r.play.Guesses)
	return r, ok
}

func (m *memory) put(key playKey, r remembered) {
	r.play.Guesses = slices.Clone(r.play.Guesses)
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.rounds == nil {
		m.rounds = map[playKey]remembered{}
	}
	if key.day > m.newest {
		m.newest = key.day
		for k := range m.rounds {
			if k.day < m.newest-1 {
				delete(m.rounds, k)
			}
		}
	}
	if key.day < m.newest-1 {
		return
	}
	if _, known := m.rounds[key]; !known && len(m.rounds) >= maxRemembered {
		// Any of them will do: a round forgotten only costs a round trip.
		for k := range m.rounds {
			delete(m.rounds, k)
			break
		}
	}
	m.rounds[key] = r
}

func (m *memory) forget(key playKey) {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.rounds, key)
}
