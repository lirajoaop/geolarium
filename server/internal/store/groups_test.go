package store

import (
	"context"
	"errors"
	"regexp"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/lirajoaop/geolarium/server/internal/daily"
	"github.com/lirajoaop/geolarium/server/internal/ranking"
)

// newPlayer adds an account, with a nickname unless it is empty.
func newPlayer(t *testing.T, admin *pgxpool.Pool, nickname string) string {
	t.Helper()
	ctx := context.Background()
	user := uuid.NewString()
	if _, err := admin.Exec(ctx, "insert into auth.users (id, email) values ($1, $2)", user, user+"@example.com"); err != nil {
		t.Fatal(err)
	}
	// Deleting the account empties its groups, and an empty group goes too.
	t.Cleanup(func() { admin.Exec(ctx, "delete from auth.users where id = $1", user) })
	if nickname != "" {
		if _, err := admin.Exec(ctx,
			"insert into public.player_profiles (user_id, nickname, gender) values ($1, $2, 'f')", user, nickname); err != nil {
			t.Fatal(err)
		}
	}
	return user
}

func create(t *testing.T, s *Postgres, user string) Group {
	t.Helper()
	g, err := s.Create(context.Background(), user, "Família")
	if err != nil {
		t.Fatal(err)
	}
	return g
}

func join(t *testing.T, s *Postgres, user, code string) Group {
	t.Helper()
	g, err := s.Join(context.Background(), user, code)
	if err != nil {
		t.Fatal(err)
	}
	return g
}

func wantErr(t *testing.T, what string, got, want error) {
	t.Helper()
	if !errors.Is(got, want) {
		t.Errorf("%s: got %v, want %v", what, got, want)
	}
}

// memberID finds the group's own id of a player.
func memberID(t *testing.T, admin *pgxpool.Pool, group, user string) (id string) {
	t.Helper()
	if err := admin.QueryRow(context.Background(),
		"select id from public.group_members where group_id = $1 and user_id = $2", group, user).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

func groupExists(t *testing.T, admin *pgxpool.Pool, id string) (found bool) {
	t.Helper()
	if err := admin.QueryRow(context.Background(), "select exists (select 1 from public.groups where id = $1)", id).Scan(&found); err != nil {
		t.Fatal(err)
	}
	return found
}

func TestCreateAndJoinAGroup(t *testing.T) {
	s, admin, _ := open(t)
	ctx := context.Background()
	ana, bia := newPlayer(t, admin, "Ana"), newPlayer(t, admin, "Bia")

	g := create(t, s, ana)
	if g.Name != "Família" || g.Members != 1 || !g.Owner || !regexp.MustCompile(`^[2-9A-HJKMNP-Z]{8}$`).MatchString(g.Code) {
		t.Fatalf("new group: %+v", g)
	}
	if i, err := s.Invite(ctx, bia, g.Code); err != nil || i != (Invite{Name: "Família", Members: 1}) {
		t.Errorf("invite: %+v %v", i, err)
	}
	joined := join(t, s, bia, g.Code)
	if joined.ID != g.ID || joined.Members != 2 || joined.Owner {
		t.Errorf("joined: %+v", joined)
	}
	if again := join(t, s, bia, g.Code); again != joined {
		t.Errorf("joining again changed the group: %+v", again)
	}
	if i, _ := s.Invite(ctx, bia, g.Code); !i.Joined || i.Members != 2 {
		t.Errorf("invite after joining: %+v", i)
	}
	other := create(t, s, bia)
	list, err := s.List(ctx, bia)
	if err != nil || len(list) != 2 || list[0] != joined || list[1] != other {
		t.Errorf("list: %+v %v", list, err)
	}

	_, err = s.Join(ctx, bia, "22222222")
	wantErr(t, "joining an unknown code", err, ErrNoGroup)
	_, err = s.Invite(ctx, bia, "22222222")
	wantErr(t, "an unknown invite", err, ErrNoGroup)
}

func TestAGroupNeedsANickname(t *testing.T) {
	s, admin, _ := open(t)
	ctx := context.Background()
	ana, nameless := newPlayer(t, admin, "Ana"), newPlayer(t, admin, "")
	g := create(t, s, ana)
	_, err := s.Create(ctx, nameless, "Amigos")
	wantErr(t, "creating", err, ErrNoNickname)
	_, err = s.Join(ctx, nameless, g.Code)
	wantErr(t, "joining", err, ErrNoNickname)

	// Dropping the nickname later does not put anyone out.
	admin.Exec(ctx, "update public.player_profiles set nickname = null where user_id = $1", ana)
	if again, err := s.Join(ctx, ana, g.Code); err != nil || again.ID != g.ID {
		t.Errorf("a member with no nickname joining again: %+v %v", again, err)
	}
}

func TestTheOldestMemberOwnsTheGroup(t *testing.T) {
	s, admin, _ := open(t)
	ctx := context.Background()
	ana, bia, caio := newPlayer(t, admin, "Ana"), newPlayer(t, admin, "Bia"), newPlayer(t, admin, "Caio")
	g := create(t, s, ana)
	join(t, s, bia, g.Code)
	join(t, s, caio, g.Code)

	owns := func(user string) bool {
		t.Helper()
		got, err := groupOf(ctx, s.pool, user, g.ID)
		if err != nil {
			t.Fatal(err)
		}
		return got.Owner
	}
	if !owns(ana) || owns(bia) || owns(caio) {
		t.Fatal("the one who made the group does not own it alone")
	}
	if err := s.Leave(ctx, ana, g.ID); err != nil {
		t.Fatal(err)
	}
	if !owns(bia) || owns(caio) {
		t.Error("the group did not pass to the oldest member left")
	}
	// Coming back does not take it back.
	join(t, s, ana, g.Code)
	if owns(ana) || !owns(bia) {
		t.Error("a former owner took the group back")
	}
	// Erasing the account passes it on as well.
	if _, err := admin.Exec(ctx, "delete from auth.users where id = $1", bia); err != nil {
		t.Fatal(err)
	}
	if !owns(caio) || owns(ana) {
		t.Error("the group did not pass on with the owner's account erased")
	}
}

func TestAGroupGoesWithItsLastMember(t *testing.T) {
	s, admin, _ := open(t)
	ctx := context.Background()
	ana, bia := newPlayer(t, admin, "Ana"), newPlayer(t, admin, "Bia")
	left, erased := create(t, s, ana), create(t, s, bia)
	if err := s.Leave(ctx, ana, left.ID); err != nil {
		t.Fatal(err)
	}
	wantErr(t, "leaving twice", s.Leave(ctx, ana, left.ID), ErrNoGroup)
	admin.Exec(ctx, "delete from auth.users where id = $1", bia)
	if groupExists(t, admin, left.ID) || groupExists(t, admin, erased.ID) {
		t.Error("an empty group stayed")
	}
}

func TestOnlyTheOwnerRemovesMembersAndChangesTheCode(t *testing.T) {
	s, admin, _ := open(t)
	ctx := context.Background()
	ana, bia, caio := newPlayer(t, admin, "Ana"), newPlayer(t, admin, "Bia"), newPlayer(t, admin, "Caio")
	outsider := newPlayer(t, admin, "Duda")
	g := create(t, s, ana)
	join(t, s, bia, g.Code)
	join(t, s, caio, g.Code)
	other := create(t, s, outsider)

	_, err := s.NewCode(ctx, bia, g.ID)
	wantErr(t, "a member changing the code", err, ErrNotOwner)
	_, err = s.Remove(ctx, bia, g.ID, memberID(t, admin, g.ID, caio))
	wantErr(t, "a member removing another", err, ErrNotOwner)
	_, err = s.NewCode(ctx, outsider, g.ID)
	wantErr(t, "an outsider changing the code", err, ErrNoGroup)
	_, err = s.Remove(ctx, outsider, g.ID, memberID(t, admin, g.ID, bia))
	wantErr(t, "an outsider removing a member", err, ErrNoGroup)
	_, err = s.Remove(ctx, ana, g.ID, memberID(t, admin, other.ID, outsider))
	wantErr(t, "removing a member of another group", err, ErrNoMember)
	_, err = s.Remove(ctx, ana, g.ID, memberID(t, admin, g.ID, ana))
	wantErr(t, "the owner removing themselves", err, ErrNoMember)
	_, err = s.Remove(ctx, ana, g.ID, "me")
	wantErr(t, "an id that is not one", err, ErrNoMember)
	_, err = s.NewCode(ctx, ana, "x")
	wantErr(t, "a group id that is not one", err, ErrNoGroup)
	if now, _ := groupOf(ctx, s.pool, ana, g.ID); now != (Group{ID: g.ID, Name: g.Name, Code: g.Code, Members: 3, Owner: true}) {
		t.Fatalf("a refused change touched the group: %+v", now)
	}

	fresh, err := s.NewCode(ctx, ana, g.ID)
	if err != nil || fresh.Code == g.Code || fresh.Members != 3 {
		t.Fatalf("new code: %+v %v", fresh, err)
	}
	_, err = s.Join(ctx, outsider, g.Code)
	wantErr(t, "joining with the old code", err, ErrNoGroup)

	// Whoever is removed knew the code, so it changes too.
	after, err := s.Remove(ctx, ana, g.ID, memberID(t, admin, g.ID, bia))
	if err != nil || after.Members != 2 || after.Code == fresh.Code {
		t.Fatalf("after removing: %+v %v", after, err)
	}
	_, err = s.Join(ctx, bia, fresh.Code)
	wantErr(t, "coming back with the code of before", err, ErrNoGroup)
	if list, _ := s.List(ctx, bia); len(list) != 0 {
		t.Errorf("a removed member still has %+v", list)
	}
}

func TestLimitsHoldWithEveryoneJoiningAtOnce(t *testing.T) {
	s, admin, _ := open(t)
	ctx := context.Background()
	ana := newPlayer(t, admin, "Ana")

	// One place left in the group, and four players after it.
	full := create(t, s, ana)
	if _, err := admin.Exec(ctx,
		`with u as (insert into auth.users (id, email)
		   select gen_random_uuid(), 'crowd-' || gen_random_uuid() || '@example.com' from generate_series(1, $2) returning id)
		 insert into public.group_members (group_id, user_id) select $1, id from u`, full.ID, MaxMembers-2); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { admin.Exec(ctx, "delete from auth.users where email like 'crowd-%'") })
	errs := make([]error, 4)
	var wg sync.WaitGroup
	for i := range errs {
		user := newPlayer(t, admin, "Player")
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, errs[i] = s.Join(ctx, user, full.Code)
		}()
	}
	wg.Wait()
	in := 0
	for _, err := range errs {
		if err == nil {
			in++
		} else {
			wantErr(t, "joining a full group", err, ErrGroupFull)
		}
	}
	if in != 1 {
		t.Errorf("%d players took the last place", in)
	}
	if again, err := s.Join(ctx, ana, full.Code); err != nil || again.Members != MaxMembers {
		t.Errorf("a member of a full group joining again: %+v %v", again, err)
	}

	// Ana is in one group. Twelve more at once must stop at ten.
	made := make([]error, 12)
	for i := range made {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, made[i] = s.Create(ctx, ana, "Amigos")
		}()
	}
	wg.Wait()
	refused := 0
	for _, err := range made {
		if err != nil {
			wantErr(t, "one group too many", err, ErrManyGroups)
			refused++
		}
	}
	if list, _ := s.List(ctx, ana); len(list) != MaxGroups || refused != 3 {
		t.Errorf("in %d groups, %d refused", len(list), refused)
	}
	other := create(t, s, newPlayer(t, admin, "Bia"))
	_, err := s.Join(ctx, ana, other.Code)
	wantErr(t, "joining one too many", err, ErrManyGroups)
	if _, err := s.Join(ctx, ana, full.Code); err != nil {
		t.Errorf("joining again at the limit: %v", err)
	}
}

func TestJoiningWhileTheLastMemberLeaves(t *testing.T) {
	s, admin, _ := open(t)
	ctx := context.Background()
	for range 20 {
		ana, bia := newPlayer(t, admin, "Ana"), newPlayer(t, admin, "Bia")
		g := create(t, s, ana)
		var wg sync.WaitGroup
		var leaving, joining error
		wg.Add(2)
		go func() { defer wg.Done(); leaving = s.Leave(ctx, ana, g.ID) }()
		go func() { defer wg.Done(); _, joining = s.Join(ctx, bia, g.Code) }()
		wg.Wait()
		if leaving != nil {
			t.Fatal(leaving)
		}
		// Either Bia got in and owns the group, or it was gone.
		if joining != nil {
			wantErr(t, "joining a group that went", joining, ErrNoGroup)
		}
		if exists := groupExists(t, admin, g.ID); exists != (joining == nil) {
			t.Fatalf("group there: %v, joining said %v", exists, joining)
		}
	}
}

// Whoever leaves or erases the account locks their membership and then the group. Removing them has to
// follow the same order, or each could wait for the other.
func TestRemovingAMemberWhoIsLeaving(t *testing.T) {
	s, admin, _ := open(t)
	ctx := context.Background()
	ana, bia := newPlayer(t, admin, "Ana"), newPlayer(t, admin, "Bia")
	g := create(t, s, ana)
	join(t, s, bia, g.Code)
	member := memberID(t, admin, g.ID, bia)

	leaving, err := admin.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer leaving.Rollback(ctx)
	var pid int
	if err := leaving.QueryRow(ctx, "select pg_backend_pid() from public.group_members where id = $1 for update", member).Scan(&pid); err != nil {
		t.Fatal(err)
	}
	removed := make(chan error, 1)
	go func() { _, err := s.Remove(ctx, ana, g.ID, member); removed <- err }()
	waiting := false
	for deadline := time.Now().Add(5 * time.Second); !waiting && time.Now().Before(deadline); time.Sleep(10 * time.Millisecond) {
		if err := admin.QueryRow(ctx,
			"select exists (select 1 from pg_stat_activity where $1 = any(pg_blocking_pids(pid)))", pid).Scan(&waiting); err != nil {
			t.Fatal(err)
		}
	}
	if !waiting {
		t.Fatal("the removal did not wait for the member")
	}
	if _, err := leaving.Exec(ctx, "select 1 from public.groups where id = $1 for update nowait", g.ID); err != nil {
		t.Fatalf("the removal holds the group while it waits: %v", err)
	}
	if _, err := leaving.Exec(ctx, "delete from public.group_members where id = $1", member); err != nil {
		t.Fatal(err)
	}
	if err := leaving.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	wantErr(t, "removing whoever left", <-removed, ErrNoMember)
}

// Refused before the database, which this store does not have.
func TestMalformedCodesAndIDsLeadToNoGroup(t *testing.T) {
	s, ctx, user := &Postgres{}, context.Background(), uuid.NewString()
	for _, code := range []string{"", "ABCD234", "ABCD23456", "ABCD2340", "abcd2345", "ABC\x00D234", "ABCDÉ23"} {
		_, err := s.Invite(ctx, user, code)
		wantErr(t, "the invite "+code, err, ErrNoGroup)
		_, err = s.Join(ctx, user, code)
		wantErr(t, "joining "+code, err, ErrNoGroup)
	}
	for _, id := range []string{"", "g1", "urn:uuid:" + uuid.NewString(), "{" + uuid.NewString() + "}"} {
		wantErr(t, "leaving "+id, s.Leave(ctx, user, id), ErrNoGroup)
		_, err := s.NewCode(ctx, user, id)
		wantErr(t, "a new code for "+id, err, ErrNoGroup)
		_, err = s.Remove(ctx, user, id, uuid.NewString())
		wantErr(t, "removing from "+id, err, ErrNoGroup)
		_, _, err = s.Plays(ctx, user, id, 0, 0)
		wantErr(t, "the plays of "+id, err, ErrNoGroup)
	}
}

func TestPlaysOfAGroup(t *testing.T) {
	s, admin, _ := open(t)
	ctx := context.Background()
	ana, bia, outsider := newPlayer(t, admin, "Ana"), newPlayer(t, admin, "Bia"), newPlayer(t, admin, "Duda")
	admin.Exec(ctx, "update public.player_profiles set title = 'firstColour' where user_id = $1", bia)
	g := create(t, s, ana)
	join(t, s, bia, g.Code)
	play := func(user string, day int, status daily.Status, guesses ...string) {
		t.Helper()
		if _, err := s.Update(ctx, user, daily.Flag, day, "BRA", func(p daily.Play) (daily.Play, error) {
			p.Guesses, p.Status = guesses, status
			return p, nil
		}); err != nil {
			t.Fatal(err)
		}
	}
	play(ana, 90020, daily.Won, "BRA")
	play(bia, 90021, daily.Playing, "ARG", "CHL")
	play(bia, 90019, daily.Won, "BRA")
	play(bia, 90022, daily.Won, "BRA")
	play(outsider, 90020, daily.Won, "BRA")

	members, plays, err := s.Plays(ctx, ana, g.ID, 90020, 90021)
	if err != nil {
		t.Fatal(err)
	}
	if len(members) != 2 || members[0].User != ana || members[1].User != bia || *members[0].Nickname != "Ana" {
		t.Fatalf("members: %+v", members)
	}
	if members[0].ID == ana || members[0].ID != memberID(t, admin, g.ID, ana) {
		t.Error("a member's id is not the group's own")
	}
	// The gender only serves the title.
	if members[0].Title != nil || members[0].Gender != nil || *members[1].Title != "firstColour" || *members[1].Gender != "f" {
		t.Errorf("titles: %+v", members)
	}
	if len(plays) != 2 {
		t.Fatalf("plays: %+v", plays)
	}
	for _, p := range plays {
		switch p.User {
		case ana:
			if p.Day != 90020 || p.Points == nil || *p.Points != 1000 || p.Guesses != 1 {
				t.Errorf("Ana's play: %+v", p)
			}
		case bia:
			if p.Day != 90021 || p.Points != nil || p.Guesses != 2 || p.Status != daily.Playing {
				t.Errorf("Bia's play: %+v", p)
			}
		}
	}

	// Climbs come along, with the height in place of the guesses.
	for n := 1; n <= 5; n++ {
		if _, err := climbTo(t, s, ana, 90021, []string{"PRY", "BRA", "JPN", "DZA", "HTI"}[:n]...); err != nil {
			t.Fatal(err)
		}
	}
	climbTo(t, s, bia, 90021, "PRY", "BRA")
	climbTo(t, s, bia, 90022, "PRY")
	climbTo(t, s, outsider, 90021, "PRY")
	_, plays, err = s.Plays(ctx, ana, g.ID, 90021, 90021)
	if err != nil {
		t.Fatal(err)
	}
	climbs := map[string]ranking.Play{}
	for _, p := range plays {
		if p.Mode == daily.Path {
			climbs[p.User] = p
		}
	}
	if p := climbs[ana]; len(climbs) != 2 || p.Status != daily.Won || p.Points == nil || *p.Points != 600 || *p.Height != 5309 {
		t.Errorf("Ana's climb, of %d: %+v at %v", len(climbs), p, p.Height)
	}
	if p := climbs[bia]; p.Status != daily.Playing || p.Points != nil {
		t.Errorf("Bia's climb: %+v", p)
	}

	_, _, err = s.Plays(ctx, outsider, g.ID, 90020, 90021)
	wantErr(t, "an outsider reading the table", err, ErrNoGroup)
	_, _, err = s.Plays(ctx, ana, "x", 90020, 90021)
	wantErr(t, "a group id that is not one", err, ErrNoGroup)
}
