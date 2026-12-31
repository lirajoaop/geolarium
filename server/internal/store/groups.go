package store

import (
	"context"
	"crypto/rand"
	"errors"
	"math/big"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/lirajoaop/geolarium/server/internal/daily"
	"github.com/lirajoaop/geolarium/server/internal/ranking"
)

const (
	// MaxMembers is how many players fit in a group.
	MaxMembers = 50
	// MaxGroups is how many groups a player may be in.
	MaxGroups = 10
)

var (
	// ErrNoGroup covers a group that does not exist and one the player is not in: the two look the same from outside.
	ErrNoGroup    = errors.New("no such group")
	ErrNoMember   = errors.New("no such member")
	ErrNotOwner   = errors.New("only the group's owner may do this")
	ErrNoNickname = errors.New("the player has no nickname")
	ErrGroupFull  = errors.New("the group is full")
	ErrManyGroups = errors.New("the player is in too many groups")
)

// Group is a group as one of its members sees it.
type Group struct {
	ID, Name, Code string
	Members        int
	Owner          bool
}

// Invite is what an invite code shows before the player joins.
type Invite struct {
	Name    string
	Members int
	// Joined reports whether the player is already in the group.
	Joined bool
}

// Groups is what the API needs to keep groups. The owner of a group is its
// oldest member, so ownership passes on by itself when they leave.
type Groups interface {
	// Create makes a group with the player in it. Like Join, it needs the player to have a nickname.
	Create(ctx context.Context, user, name string) (Group, error)
	List(ctx context.Context, user string) ([]Group, error)
	Invite(ctx context.Context, user, code string) (Invite, error)
	// Join adds the player to the group of a code. Joining again changes nothing.
	Join(ctx context.Context, user, code string) (Group, error)
	// Leave takes the player out. The group goes with its last member.
	Leave(ctx context.Context, user, group string) error
	// Remove takes another member out and changes the code, which that member knows. Owner only.
	Remove(ctx context.Context, user, group, member string) (Group, error)
	// NewCode replaces the code, so older invites stop working. Owner only.
	NewCode(ctx context.Context, user, group string) (Group, error)
	// Plays returns the members, in order of arrival, and their plays from one day to another.
	Plays(ctx context.Context, user, group string, first, last int) ([]ranking.Member, []ranking.Play, error)
}

// codeAlphabet has no letters or digits that look alike (0 and O, 1, I and L).
const (
	codeAlphabet = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
	codeLength   = 8
)

// validCode reports whether a code could be of a group.
func validCode(code string) bool {
	return len(code) == codeLength && strings.Trim(code, codeAlphabet) == ""
}

func newCode() (string, error) {
	var b strings.Builder
	for range codeLength {
		n, err := rand.Int(rand.Reader, big.NewInt(int64(len(codeAlphabet))))
		if err != nil {
			return "", err
		}
		b.WriteByte(codeAlphabet[n.Int64()])
	}
	return b.String(), nil
}

const uniqueViolation = "23505"

// withNewCode runs a write with a fresh code, and again with another if some group already has it.
func withNewCode(ctx context.Context, tx pgx.Tx, write func(tx pgx.Tx, code string) error) error {
	for attempt := 1; ; attempt++ {
		code, err := newCode()
		if err != nil {
			return err
		}
		err = pgx.BeginFunc(ctx, tx, func(sp pgx.Tx) error { return write(sp, code) })
		var pgErr *pgconn.PgError
		if attempt < 5 && errors.As(err, &pgErr) && pgErr.Code == uniqueViolation && pgErr.ConstraintName == "groups_code_key" {
			continue
		}
		return err
	}
}

const groupColumns = `g.id, g.name, g.code,
	(select count(*) from public.group_members c where c.group_id = g.id),
	m.position = (select min(o.position) from public.group_members o where o.group_id = g.id)`

func scanGroup(row pgx.CollectableRow) (Group, error) {
	var g Group
	err := row.Scan(&g.ID, &g.Name, &g.Code, &g.Members, &g.Owner)
	return g, err
}

// validID reports whether an id has the one form the service gives out. uuid.Validate
// also takes others, and Postgres fails on some of them.
func validID(id string) bool { return len(id) == 36 && uuid.Validate(id) == nil }

type querier interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
}

// groupOf reads a group the player is in.
func groupOf(ctx context.Context, q querier, user, group string) (Group, error) {
	rows, _ := q.Query(ctx,
		`select `+groupColumns+` from public.groups g
		 join public.group_members m on m.group_id = g.id and m.user_id = $1
		 where g.id = $2`, user, group)
	g, err := pgx.CollectExactlyOneRow(rows, scanGroup)
	if errors.Is(err, pgx.ErrNoRows) {
		return Group{}, ErrNoGroup
	}
	return g, err
}

// mayEnter checks what a player needs to be in one more group. The lock lasts
// until the transaction ends, so two requests at once cannot both take the
// last place the player has.
func mayEnter(ctx context.Context, tx pgx.Tx, user string) error {
	if _, err := tx.Exec(ctx, `select pg_advisory_xact_lock(hashtextextended('groups:' || $1::text, 0))`, user); err != nil {
		return err
	}
	var named bool
	var groups int
	if err := tx.QueryRow(ctx,
		`select exists (select 1 from public.player_profiles where user_id = $1 and nickname is not null),
		        (select count(*) from public.group_members where user_id = $1)`, user).Scan(&named, &groups); err != nil {
		return err
	}
	switch {
	case !named:
		return ErrNoNickname
	case groups >= MaxGroups:
		return ErrManyGroups
	}
	return nil
}

func addMember(ctx context.Context, tx pgx.Tx, user, group string) error {
	_, err := tx.Exec(ctx, `insert into public.group_members (group_id, user_id) values ($1, $2)`, group, user)
	return err
}

func (s *Postgres) Create(ctx context.Context, user, name string) (g Group, err error) {
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if err := mayEnter(ctx, tx, user); err != nil {
			return err
		}
		var id string
		if err := withNewCode(ctx, tx, func(tx pgx.Tx, code string) error {
			return tx.QueryRow(ctx, `insert into public.groups (name, code) values ($1, $2) returning id`, name, code).Scan(&id)
		}); err != nil {
			return err
		}
		if err := addMember(ctx, tx, user, id); err != nil {
			return err
		}
		g, err = groupOf(ctx, tx, user, id)
		return err
	})
	return g, err
}

func (s *Postgres) List(ctx context.Context, user string) ([]Group, error) {
	rows, _ := s.pool.Query(ctx,
		`select `+groupColumns+` from public.groups g
		 join public.group_members m on m.group_id = g.id and m.user_id = $1
		 order by m.position`, user)
	return pgx.CollectRows(rows, scanGroup)
}

func (s *Postgres) Invite(ctx context.Context, user, code string) (Invite, error) {
	var i Invite
	if !validCode(code) {
		return i, ErrNoGroup
	}
	err := s.pool.QueryRow(ctx,
		`select g.name, count(*), bool_or(m.user_id = $1)
		 from public.groups g join public.group_members m on m.group_id = g.id
		 where g.code = $2 group by g.id`, user, code).Scan(&i.Name, &i.Members, &i.Joined)
	if errors.Is(err, pgx.ErrNoRows) {
		return Invite{}, ErrNoGroup
	}
	return i, err
}

func (s *Postgres) Join(ctx context.Context, user, code string) (g Group, err error) {
	if !validCode(code) {
		return Group{}, ErrNoGroup
	}
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		refused := mayEnter(ctx, tx, user)
		if refused != nil && !errors.Is(refused, ErrNoNickname) && !errors.Is(refused, ErrManyGroups) {
			return refused
		}
		// Held until the end: whoever joins next counts this member, and the group cannot be emptied meanwhile.
		var id string
		err := tx.QueryRow(ctx, `select id from public.groups where code = $1 for update`, code).Scan(&id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNoGroup
		}
		if err != nil {
			return err
		}
		// Already in: nothing to check.
		if g, err = groupOf(ctx, tx, user, id); !errors.Is(err, ErrNoGroup) {
			return err
		}
		if refused != nil {
			return refused
		}
		var members int
		if err := tx.QueryRow(ctx, `select count(*) from public.group_members where group_id = $1`, id).Scan(&members); err != nil {
			return err
		}
		if members >= MaxMembers {
			return ErrGroupFull
		}
		if err := addMember(ctx, tx, user, id); err != nil {
			return err
		}
		g, err = groupOf(ctx, tx, user, id)
		return err
	})
	return g, err
}

func (s *Postgres) Leave(ctx context.Context, user, group string) error {
	if !validID(group) {
		return ErrNoGroup
	}
	tag, err := s.pool.Exec(ctx, `delete from public.group_members where group_id = $1 and user_id = $2`, group, user)
	if err == nil && tag.RowsAffected() == 0 {
		return ErrNoGroup
	}
	return err
}

// ownGroup reads a group for its owner; anyone else is refused.
func ownGroup(ctx context.Context, tx pgx.Tx, user, group string) (Group, error) {
	g, err := groupOf(ctx, tx, user, group)
	if err == nil && !g.Owner {
		return Group{}, ErrNotOwner
	}
	return g, err
}

func changeCode(ctx context.Context, tx pgx.Tx, group string) error {
	return withNewCode(ctx, tx, func(tx pgx.Tx, code string) error {
		_, err := tx.Exec(ctx, `update public.groups set code = $2 where id = $1`, group, code)
		return err
	})
}

func (s *Postgres) Remove(ctx context.Context, user, group, member string) (g Group, err error) {
	if !validID(group) {
		return Group{}, ErrNoGroup
	}
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		// Before the member goes: removing the owner would hand the group to the next one.
		if _, err := ownGroup(ctx, tx, user, group); err != nil {
			return err
		}
		if !validID(member) {
			return ErrNoMember
		}
		// The member first and then the group, which the trigger locks: the order of leaving and of
		// erasing an account, so neither can deadlock with this. The owner leaves through Leave.
		tag, err := tx.Exec(ctx,
			`delete from public.group_members where id = $1 and group_id = $2 and user_id <> $3`, member, group, user)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNoMember
		}
		if err := changeCode(ctx, tx, group); err != nil {
			return err
		}
		g, err = ownGroup(ctx, tx, user, group)
		return err
	})
	return g, err
}

func (s *Postgres) NewCode(ctx context.Context, user, group string) (g Group, err error) {
	if !validID(group) {
		return Group{}, ErrNoGroup
	}
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `select 1 from public.groups where id = $1 for update`, group); err != nil {
			return err
		}
		if _, err := ownGroup(ctx, tx, user, group); err != nil {
			return err
		}
		if err := changeCode(ctx, tx, group); err != nil {
			return err
		}
		g, err = groupOf(ctx, tx, user, group)
		return err
	})
	return g, err
}

func (s *Postgres) Plays(ctx context.Context, user, group string, first, last int) ([]ranking.Member, []ranking.Play, error) {
	if !validID(group) {
		return nil, nil, ErrNoGroup
	}
	rows, _ := s.pool.Query(ctx,
		`select m.id, m.user_id, p.nickname, p.title, case when p.title is not null then p.gender end
		 from public.group_members m left join public.player_profiles p on p.user_id = m.user_id
		 where m.group_id = $1 order by m.position`, group)
	users, inGroup := []string{}, false
	members, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (ranking.Member, error) {
		var m ranking.Member
		err := row.Scan(&m.ID, &m.User, &m.Nickname, &m.Title, &m.Gender)
		users, inGroup = append(users, m.User), inGroup || m.User == user
		return m, err
	})
	if err != nil {
		return nil, nil, err
	}
	if !inGroup {
		return nil, nil, ErrNoGroup
	}
	rows, _ = s.pool.Query(ctx,
		`select user_id, mode, day, status, cardinality(guesses), points, null from public.daily_plays
		 where user_id = any($1::uuid[]) and day between $2 and $3
		 union all
		 -- A climb has no defeat: ended, it is won.
		 select user_id, 'path', day, case when finished_at is null then 'playing' else 'won' end, 0, points, bands
		 from public.daily_climbs
		 where user_id = any($1::uuid[]) and day between $2 and $3`, users, first, last)
	plays, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (ranking.Play, error) {
		var p ranking.Play
		var bands []int
		err := row.Scan(&p.User, &p.Mode, &p.Day, &p.Status, &p.Guesses, &p.Points, &bands)
		if p.Mode == daily.Path {
			height := daily.Climb{Bands: bands}.Height()
			p.Height = &height
		}
		return p, err
	})
	return members, plays, err
}
