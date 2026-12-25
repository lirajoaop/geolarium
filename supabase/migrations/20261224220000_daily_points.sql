-- What each finished round is worth, for the ranking. The Go service scores the
-- round as it ends and the number stays: changing the curve later does not
-- rewrite past days. Null while the round is in play, and for an unranked
-- round, which the server saw only part of.
alter table public.daily_plays
  add column points integer check (points between 0 and 1000),
  add constraint daily_plays_points_when_ranked check (points is null or (status <> 'playing' and not unranked));
