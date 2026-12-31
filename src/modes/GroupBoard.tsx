"use client";

import Link from "next/link";
import { useEffect, useEffectEvent, useImperativeHandle, useRef, useState, type Ref } from "react";
import { CONTENT, INVITE_ROUTE, ROUTES, type Content } from "@/content";
import { DAILIES, type Daily } from "@/engine/dailies";
import { isDayOver, type PathDays } from "@/engine/path-days";
import { TITLES } from "@/engine/titles";
import type { Progress } from "@/engine/progress";
import type { Locale } from "@/engine/types";
import { boardNotice } from "@/lib/board-notice";
import type { ApiFailure } from "@/lib/daily-api";
import { groupsApi, type Board, type BoardRow, type Group, type Period } from "@/lib/groups-api";
import { heightText } from "@/lib/metres";
import { readPathDays, usePathDays } from "@/lib/path-store";
import { titleName } from "@/lib/standing";
import { readProgress, useProgress } from "@/lib/store";
import { useFocusAfter } from "@/lib/use-focus-after";
import { useServerData } from "@/lib/use-server-data";
import { ShareButton } from "@/ui/ShareButton";
import { BUTTON_QUIET, GLASS, HEADLINE, TEXT_LINK } from "@/ui/styles";
import { Confirm, Failure } from "./GroupForms";

const PERIODS: Period[] = ["day", "week"];

const nameOfMode = (mode: Daily, t: Content) => (mode === "path" ? t.path.name : t.modes[mode].name);

const nameOf = (row: BoardRow, t: Content) => row.nickname ?? t.groups.noNickname;

/**
 * Why the server lacks a challenge of today that the player finished here: it was played signed out, or is a climb
 * whose answers did not all get there.
 */
type Missing = "elsewhere" | "unsent";

/** A board, with what the player had finished here before asking for it and the server does not know. */
type ReadBoard = Board & { missing: Partial<Record<Daily, Missing>> };

/** What was played on this device. */
type Played = { progress: Progress | null; climbs: PathDays | null };

function finishedHere({ progress, climbs }: Played, mode: Daily, day: number): boolean {
  if (mode === "path") {
    const climb = climbs?.days[day];
    return climb !== undefined && isDayOver(climb);
  }
  const round = progress?.daily[mode][day];
  return round !== undefined && round.status !== "playing";
}

/** The challenges in a board; a service from before the climb leaves it out. */
const modesOf = (board: Board) => DAILIES.filter((mode) => board.open[mode] !== undefined);

async function readBoard(group: string, period: Period): Promise<ReadBoard> {
  const before = { progress: readProgress(), climbs: readPathDays() };
  const board = await groupsApi.board(group, period);
  const missing = modesOf(board)
    .filter((mode) => !board.open[mode] && finishedHere(before, mode, board.today))
    .map((mode) => [mode, mode === "path" && !before.climbs.days[board.today].signedOut ? "unsent" : "elsewhere"] as const);
  return { ...board, missing: Object.fromEntries(missing) };
}

/** How a member did in today's challenge of a mode, as far as the player may know. */
function resultText(row: BoardRow, mode: Daily, board: ReadBoard, locale: Locale): string {
  const t = CONTENT[locale];
  const s = t.groups.today;
  const round = row.rounds?.[mode];
  if (!round) return s[(row.you && board.missing[mode]) || "waiting"];
  if (!board.open[mode]) return s.played;
  if (round.points === null) return s.unranked;
  if (mode === "path") return s.climbed(heightText(round.height ?? 0, locale), round.points);
  // Every win is worth something.
  return round.points > 0 ? s.won(round.guesses ?? 0, round.points) : s.lost;
}

function Row({ row, board, ranked, locale }: { row: BoardRow; board: ReadBoard; ranked: boolean; locale: Locale }) {
  const t = CONTENT[locale];
  const title = TITLES.find(({ id }) => id === row.title);
  return (
    <li className={`flex gap-3 px-4 py-3 md:px-6 ${row.you ? "bg-paper-deep/60" : ""}`}>
      {ranked && <span className="w-7 flex-none text-center font-display text-[1.375rem] leading-[1.3] font-semibold tabular-nums">{row.position}</span>}
      <div className="min-w-0 flex-1">
        <p className="font-bold break-words">
          {nameOf(row, t)}
          {row.you && <span className="font-normal text-muted"> ({t.groups.you})</span>}
        </p>
        {title && <p className="text-[0.875rem] font-semibold text-verdete">{titleName(t, title, row.gender ?? "neutral")}</p>}
        {board.period === "day" && (
          <ul className="text-[0.875rem] text-muted md:flex md:flex-wrap md:gap-x-5">
            {modesOf(board).map((mode) => (
              <li key={mode}>
                {nameOfMode(mode, t)}: {resultText(row, mode, board, locale)}
              </li>
            ))}
          </ul>
        )}
      </div>
      {ranked && (
        <p className="flex-none text-right">
          <span className="block font-display text-[1.375rem] leading-[1.3] font-semibold tabular-nums">{row.points}</span>
          <span className="block text-[0.8125rem] text-muted">{t.groups.points(row.points)}</span>
        </p>
      )}
    </li>
  );
}

/** Why today's points of a mode are not on the board, and the way to open them. */
function ClosedModes({ board, locale, t }: { board: ReadBoard; locale: Locale; t: Content }) {
  const played = { progress: useProgress(), climbs: usePathDays() };
  // Finished here since the board was read: the next one, on its way, has the points.
  const closed = modesOf(board).filter((mode) => !board.open[mode] && (board.missing[mode] || !finishedHere(played, mode, board.today)));
  if (!closed.length) return null;
  return (
    <ul className="grid gap-2 px-4 pb-4 text-[0.9375rem] md:px-6">
      {closed.map((mode) => {
        const name = nameOfMode(mode, t);
        const climb = mode === "path";
        const missing = board.missing[mode];
        if (missing === "unsent") return <li key={mode}>{t.groups.climbUnsent}</li>;
        if (missing) return <li key={mode}>{climb ? t.groups.climbElsewhere : t.groups.closedElsewhere(name)}</li>;
        return (
          <li key={mode}>
            {climb ? t.groups.climbClosed : t.groups.closed(name)}{" "}
            <Link href={ROUTES[locale][mode]} className={`${TEXT_LINK} whitespace-nowrap`}>
              {t.groups.play(name)}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function Manage({ group, rows, t, onChange, onRemove, onLeave }: { group: Group; rows: BoardRow[]; t: Content; onChange: (group: Group) => void; onRemove: (group: Group, focused: boolean) => void; onLeave: () => void }) {
  const g = t.groups;
  const last = rows.length === 1;
  return (
    <details className="border-t border-line px-4 py-1 md:px-6">
      <summary className="flex min-h-11 w-fit cursor-pointer items-center font-semibold underline underline-offset-4">{g.manage}</summary>
      <ul className="grid justify-items-start gap-2 pt-1 pb-3">
        {group.owner && (
          <>
            <li>
              <Confirm label={g.changeCode} warning={g.changeCodeWarning} confirm={g.changeCodeConfirm} action={() => groupsApi.changeCode(group.id)} onDone={onChange} t={t} />
            </li>
            {rows
              .filter((row) => !row.you)
              .map((row) => (
                <li key={row.id}>
                  <Confirm
                    label={g.remove(nameOf(row, t))}
                    warning={g.removeWarning(nameOf(row, t))}
                    confirm={g.removeConfirm}
                    action={() => groupsApi.remove(group.id, row.id)}
                    onDone={onRemove}
                    t={t}
                  />
                </li>
              ))}
          </>
        )}
        <li>
          <Confirm
            label={g.leave}
            warning={last ? g.leaveLast : group.owner ? `${g.leaveWarning} ${g.leaveOwner}` : g.leaveWarning}
            confirm={g.leaveConfirm}
            action={() => groupsApi.leave(group.id)}
            onDone={onLeave}
            t={t}
          />
        </li>
      </ul>
    </details>
  );
}

export type BoardHandle = {
  reload: () => void;
  /** Takes the focus to the group's name. */
  focus: () => void;
};

/** A group's ranking for today or for the week, its invite and what the player can change. */
export default function GroupBoard({
  locale,
  group,
  listFailure,
  onChange,
  onLeave,
  onGone,
  ref,
}: {
  locale: Locale;
  group: Group;
  /** Why the page's list of groups was not read, which the page says itself. */
  listFailure: ApiFailure | undefined;
  ref: Ref<BoardHandle>;
  onChange: (group: Group) => void;
  onLeave: () => void;
  /** The server no longer has this player in the group. */
  onGone: () => void;
}) {
  const t = CONTENT[locale];
  const g = t.groups;
  const [period, setPeriod] = useState<Period>("day");
  const { answer, data: board, failure, rereading, reload } = useServerData(`${group.id}:${period}`, () => readBoard(group.id, period), { live: true });
  const gone = useEffectEvent(onGone);
  useEffect(() => {
    if (failure === "no_group") gone();
  }, [failure]);
  const heading = useRef<HTMLHeadingElement>(null);
  const focus = () => heading.current?.focus({ preventScroll: true });
  useImperativeHandle(ref, () => ({ reload, focus }));
  const [covered, setCovered] = useState<typeof answer>(null);
  const notice = boardNotice(answer, listFailure, covered, rereading);
  if (notice.covered !== covered) setCovered(notice.covered);
  const retryFocus = useFocusAfter(!notice.failure, focus);
  const { name, code } = group;
  const rows = board?.members;
  const changed = (group: Group) => {
    reload();
    onChange(group);
  };
  /** The buttons of who left go with them. */
  const removed = (group: Group, focused: boolean) => {
    if (focused) focus();
    changed(group);
  };

  return (
    <section aria-labelledby="group-name" className={`${GLASS} overflow-hidden`}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 p-4 md:px-6 md:pt-5">
        <div className="min-w-0">
          <h2 ref={heading} tabIndex={-1} id="group-name" className={`${HEADLINE} text-[1.625rem] leading-[1.08] break-words md:text-[2rem]`}>
            {name}
          </h2>
          <p className="text-[0.9375rem] text-muted">{g.members(rows?.length ?? group.members)}</p>
        </div>
        <div role="group" aria-label={g.period} className="flex rounded-full border border-line-strong p-1">
          {PERIODS.map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={p === period}
              onClick={() => setPeriod(p)}
              className="min-h-11 cursor-pointer rounded-full px-4 font-semibold text-ink hover:bg-ink/10 aria-pressed:bg-act aria-pressed:text-on-act"
            >
              {g.periods[p]}
            </button>
          ))}
        </div>
      </div>

      {notice.failure && (
        <div className="px-4 pb-4 md:px-6">
          <Failure failure={notice.failure} t={t} />
          <button type="button" onClick={reload} {...retryFocus} className={`${BUTTON_QUIET} mt-3`}>
            {g.retry}
          </button>
        </div>
      )}
      {!board && !notice.failure && (!failure || rereading) && <p className="px-4 pb-4 text-muted md:px-6">{t.loading}</p>}
      {board && (
        <>
          {period === "week" && <p className="px-4 pb-3 text-[0.9375rem] text-muted md:px-6">{g.weekNote}</p>}
          <ClosedModes board={board} locale={locale} t={t} />
          <ol aria-label={g.boardLabel(name, g.periods[period])} className="divide-y divide-line border-t border-line">
            {board.members.map((row) => (
              <Row key={row.id} row={row} board={board} ranked={board.members.some(({ points }) => points > 0)} locale={locale} />
            ))}
          </ol>
        </>
      )}

      <div className="border-t border-line p-4 md:px-6">
        {rows?.length === 1 && <p className="mb-3">{g.alone}</p>}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <ShareButton text={g.inviteText(name, `${window.location.origin}${INVITE_ROUTE[locale]}/${code}`)} label={g.invite} copied={g.inviteCopied} />
          <p>
            {g.inviteCode}: <span className="font-bold tracking-wider whitespace-nowrap select-all">{code}</span>
          </p>
        </div>
      </div>
      {rows && <Manage group={group} rows={rows} t={t} onChange={changed} onRemove={removed} onLeave={onLeave} />}
    </section>
  );
}
