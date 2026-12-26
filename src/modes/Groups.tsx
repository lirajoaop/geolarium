"use client";

import Link from "next/link";
import { use, useEffect, useEffectEvent, useRef } from "react";
import { browser } from "react-dom";
import { CONTENT, ROUTES, type Content } from "@/content";
import type { Locale } from "@/engine/types";
import { useAccount } from "@/lib/account";
import { chooseGroup, chosenGroup, useChosenGroup } from "@/lib/chosen-group";
import { groupsApi, GROUPS_ENABLED, type Group } from "@/lib/groups-api";
import { useFocusAfter } from "@/lib/use-focus-after";
import { useServerData } from "@/lib/use-server-data";
import { BUTTON_PRIMARY, BUTTON_QUIET, GLASS, HEADLINE } from "@/ui/styles";
import GroupBoard, { type BoardHandle } from "./GroupBoard";
import { EnterForms, Failure } from "./GroupForms";

const TITLE = `${HEADLINE} text-[1.625rem] leading-[1.08] md:text-[2.25rem]`;

function MyGroups({ locale, t }: { locale: Locale; t: Content }) {
  const g = t.groups;
  const { data, failure, reload, replace } = useServerData("groups", async () => {
    const chosenBefore = chosenGroup();
    return { groups: await groupsApi.list(), chosenBefore };
  });
  const chosen = useChosenGroup();
  const board = useRef<BoardHandle>(null);
  // Next.js keeps this page while the player follows an invite: the list from before does not have that group yet.
  const outdated = data && chosen !== data.chosenBefore && !data.groups.some(({ id }) => id === chosen);

  const emptyHeading = useRef<HTMLHeadingElement>(null);
  function land() {
    if (board.current) board.current.focus();
    else emptyHeading.current?.focus({ preventScroll: true });
  }
  const retryFocus = useFocusAfter(Boolean(data && !outdated && !failure), land);
  /** The player has just left a group, and the button they pressed went with it. */
  const left = useRef(false);
  const landAfterLeaving = useEffectEvent(land);
  useEffect(() => {
    if (!left.current) return;
    left.current = false;
    // Not if the player is already doing something else.
    if (document.activeElement === document.body) landAfterLeaving();
  }, [data]);

  const show = (groups: Group[]) => replace({ groups, chosenBefore: chosenGroup() });
  function entered(group: Group) {
    chooseGroup(group.id);
    show([...(data?.groups.filter(({ id }) => id !== group.id) ?? []), group]);
    // The group may be the one already on screen, with a board that was not read.
    board.current?.reload();
  }
  /** The list's notice speaks for the board too when both failed alike, so its button reads both. */
  function readAgain() {
    reload();
    board.current?.reload();
  }

  if (!data || (outdated && !failure)) {
    if (!failure) return <p className="text-muted">{t.loading}</p>;
    return (
      <div className={`${GLASS} p-5 md:p-7`}>
        <Failure failure={failure} t={t} />
        <button type="button" onClick={reload} {...retryFocus} className={`${BUTTON_QUIET} mt-3`}>
          {g.retry}
        </button>
      </div>
    );
  }
  const { groups } = data;
  const notRead = failure && (
    <div className={`${GLASS} px-4 pt-1 pb-4 md:px-6`}>
      <Failure failure={failure} t={t} />
      <button type="button" onClick={readAgain} {...retryFocus} className={`${BUTTON_QUIET} mt-3`}>
        {g.retry}
      </button>
    </div>
  );
  if (!groups.length) {
    if (notRead) return notRead;
    return (
      <section className={`${GLASS} p-5 md:p-7`}>
        <h2 ref={emptyHeading} tabIndex={-1} className={TITLE}>{g.emptyTitle}</h2>
        <p className="mt-2 mb-5">{g.empty}</p>
        <EnterForms t={t} onDone={entered} />
      </section>
    );
  }
  const shown = groups.find(({ id }) => id === chosen) ?? groups[0];
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      {notRead}
      {groups.length > 1 && (
        <div role="group" aria-label={g.choose} className="flex flex-wrap gap-2">
          {groups.map((group) => (
            <button
              key={group.id}
              type="button"
              aria-pressed={group === shown}
              onClick={() => chooseGroup(group.id)}
              className="min-h-11 max-w-full cursor-pointer truncate rounded-full border border-line-strong bg-panel px-4 font-semibold text-ink hover:border-ink aria-pressed:border-act aria-pressed:bg-act aria-pressed:text-on-act"
            >
              {group.name}
            </button>
          ))}
        </div>
      )}
      <GroupBoard
        key={shown.id}
        ref={board}
        locale={locale}
        group={shown}
        listFailure={failure}
        onChange={(group) => show(groups.map((one) => (one.id === group.id ? group : one)))}
        onLeave={() => {
          left.current = true;
          show(groups.filter((one) => one !== shown));
        }}
        onGone={reload}
      />
      <details className={`${GLASS} px-4 py-1 md:px-6`}>
        <summary className="flex min-h-11 w-fit cursor-pointer items-center font-semibold underline underline-offset-4">{g.another}</summary>
        <div className="pt-2 pb-4">
          <EnterForms t={t} onDone={entered} />
        </div>
      </details>
    </div>
  );
}

/** The player's groups of friends and the ranking of the daily challenge in each. */
export default function Groups({ locale }: { locale: Locale }) {
  use(browser("Whoever is signed in is known only in this browser."));
  const t = CONTENT[locale];
  const account = useAccount();
  if (!GROUPS_ENABLED || account.status === "off") return <p>{t.groups.unavailable}</p>;
  if (account.status === "loading") return <p className="text-muted">{t.loading}</p>;
  if (account.status === "signed-out") {
    return (
      <section className={`${GLASS} p-5 md:p-7`}>
        <h2 className={TITLE}>{t.groups.signedOutTitle}</h2>
        <p className="mt-2 max-w-[36rem]">{t.groups.signedOut}</p>
        <Link href={ROUTES[locale].signin} className={`${BUTTON_PRIMARY} mt-4`}>
          {t.groups.signIn}
        </Link>
      </section>
    );
  }
  return <MyGroups key={account.email} locale={locale} t={t} />;
}
