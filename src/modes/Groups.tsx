"use client";

import Link from "next/link";
import { use } from "react";
import { browser } from "react-dom";
import { CONTENT, ROUTES, type Content } from "@/content";
import type { Locale } from "@/engine/types";
import { useAccount } from "@/lib/account";
import { chooseGroup, useChosenGroup } from "@/lib/chosen-group";
import { groupsApi, GROUPS_ENABLED, type Group } from "@/lib/groups-api";
import { useServerData } from "@/lib/use-server-data";
import { BUTTON_PRIMARY, BUTTON_QUIET, GLASS, HEADLINE } from "@/ui/styles";
import GroupBoard from "./GroupBoard";
import { EnterForms, Failure } from "./GroupForms";

const TITLE = `${HEADLINE} text-[1.625rem] leading-[1.08] md:text-[2.25rem]`;

function MyGroups({ locale, t }: { locale: Locale; t: Content }) {
  const g = t.groups;
  const { data: groups, failure, reload } = useServerData("groups", groupsApi.list);
  const chosen = useChosenGroup();

  function entered(group: Group) {
    chooseGroup(group.id);
    reload();
  }

  if (!groups) {
    if (!failure) return <p className="text-muted">{t.loading}</p>;
    return (
      <div className={`${GLASS} p-5 md:p-7`}>
        <Failure failure={failure} t={t} />
        <button type="button" onClick={reload} className={`${BUTTON_QUIET} mt-3`}>
          {g.retry}
        </button>
      </div>
    );
  }
  if (!groups.length) {
    return (
      <section className={`${GLASS} p-5 md:p-7`}>
        <h2 className={TITLE}>{g.emptyTitle}</h2>
        <p className="mt-2 mb-5">{g.empty}</p>
        <EnterForms t={t} onDone={entered} />
      </section>
    );
  }
  const shown = groups.find(({ id }) => id === chosen) ?? groups[0];
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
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
      <GroupBoard key={shown.id} locale={locale} group={shown} onChange={reload} />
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
