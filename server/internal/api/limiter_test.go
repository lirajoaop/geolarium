package api

import (
	"testing"
	"time"
)

func TestForgettingABucketGivesNoTokenEarly(t *testing.T) {
	for idle := time.Duration(0); idle <= 12*time.Minute; idle += 15 * time.Second {
		clock := now
		l := newWrongCodes()
		l.now = func() time.Time { return clock }
		for range 10 {
			l.Allow("ana")
		}
		clock = clock.Add(idle)
		l.Allow("bia") // sweeps
		if _, kept := l.buckets["ana"]; kept != (idle <= 10*time.Minute) {
			t.Errorf("after %v: kept %v", idle, kept)
		}
		got := 0
		for l.Allow("ana") {
			got++
		}
		if want := min(10, int(idle/time.Minute)); got != want {
			t.Errorf("after %v: %d tokens, want %d", idle, got, want)
		}
	}
}

func TestATokenGivenBackNeverOverfillsTheBucket(t *testing.T) {
	clock := now
	l := NewLimiter(2, 1)
	l.now = func() time.Time { return clock }
	l.GiveBack("ana") // nothing spent yet
	l.Allow("ana")
	clock = clock.Add(time.Minute)
	l.GiveBack("ana")
	l.GiveBack("ana")
	if !l.Allow("ana") || !l.Allow("ana") || l.Allow("ana") {
		t.Error("the bucket does not hold its burst")
	}
}
