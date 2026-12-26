"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useEffect, useRef } from "react";
import { browser } from "react-dom";
import { CONTENT, ROUTES, type Content } from "@/content";
import type { Locale } from "@/engine/types";
import { useAccount } from "@/lib/account";
import { reachDestination, rememberDestination } from "@/lib/after-sign-in";
import { chooseGroup } from "@/lib/chosen-group";
import { codeIn, groupsApi, GROUPS_ENABLED } from "@/lib/groups-api";
import { useFocusAfter } from "@/lib/use-focus-after";
import { useServerData } from "@/lib/use-server-data";
import { BUTTON_PRIMARY, BUTTON_QUIET, HEADLINE } from "@/ui/styles";
import { Failure, useRequest, WithNickname } from "./GroupForms";

const TITLE = `${HEADLINE} mt-1 text-[1.8125rem] leading-[1.06] break-words md:text-[2.25rem]`;

/** The group behind the code, for a signed-in player to join. */
function Invitation({ locale, code, t }: { locale: Locale; code: string; t: Content }) {
  const g = t.groups;
  const router = useRouter();
  const { data: invite, failure, reload } = useServerData(`invite:${code}`, () => groupsApi.invite(code), { final: "no_group" });
  const joining = useRequest();
  const heading = useRef<HTMLHeadingElement>(null);
  const retryFocus = useFocusAfter(Boolean(invite) || failure === "no_group", () => heading.current?.focus({ preventScroll: true }));
  // It has been followed: signing in again later does not bring the player back here.
  useEffect(() => reachDestination("invite"), []);

  /** Joining again only brings the group back, so this also opens one the player is already in. */
  const enter = () =>
    void joining.run(
      () => groupsApi.join(code),
      ({ id }) => {
        chooseGroup(id);
        router.push(ROUTES[locale].groups);
      },
    );

  if (failure === "no_group") {
    return (
      <>
        <h1 ref={heading} tabIndex={-1} className={TITLE}>{g.inviteGone}</h1>
        <p className="mt-2 mb-4">{g.inviteGoneText}</p>
        <Link href={ROUTES[locale].groups} className={BUTTON_QUIET}>
          {g.toGroups}
        </Link>
      </>
    );
  }
  if (!invite) {
    return (
      <>
        <h1 className={TITLE}>{g.inviteSignedOutTitle}</h1>
        {failure ? (
          <>
            <Failure failure={failure} t={t} />
            <button type="button" onClick={reload} {...retryFocus} className={`${BUTTON_QUIET} mt-3`}>
              {g.retry}
            </button>
          </>
        ) : (
          <p className="mt-2 text-muted">{t.loading}</p>
        )}
      </>
    );
  }
  return (
    <>
      <h1 ref={heading} tabIndex={-1} className={TITLE}>{invite.name}</h1>
      <p className="mt-1 text-muted">{g.members(invite.members)}</p>
      {invite.joined ? (
        <>
          <p className="mt-3 mb-4">{g.inviteMember}</p>
          <button type="button" disabled={joining.busy} onClick={enter} className={`${BUTTON_PRIMARY} disabled:opacity-60`}>
            {g.toBoard}
          </button>
          <Failure failure={joining.failure} t={t} />
        </>
      ) : (
        <div className="mt-4">
          <WithNickname t={t}>
            <button type="button" disabled={joining.busy} onClick={enter} className={`${BUTTON_PRIMARY} disabled:opacity-60`}>
              {joining.busy ? g.joining : g.join}
            </button>
            <Failure failure={joining.failure} t={t} />
          </WithNickname>
          <p className="mt-3 text-[0.875rem] text-muted">{g.seen}</p>
        </div>
      )}
    </>
  );
}

/** The invite before signing in, remembered however the player gets to the sign-in. */
function SignedOutInvite({ locale, code, t }: { locale: Locale; code: string; t: Content }) {
  useEffect(() => rememberDestination({ invite: code }), [code]);
  return (
    <>
      <h1 className={TITLE}>{t.groups.inviteSignedOutTitle}</h1>
      <p className="mt-2 mb-4">{t.groups.inviteSignedOut}</p>
      <Link href={ROUTES[locale].signin} className={BUTTON_PRIMARY}>
        {t.groups.signIn}
      </Link>
    </>
  );
}

/** What an invite link opens: the group to join, after signing in. `param` is the code as the address has it. */
export default function GroupInvite({ locale, param }: { locale: Locale; param: string }) {
  use(browser("Whoever is signed in is known only in this browser."));
  const t = CONTENT[locale];
  const code = codeIn(param);
  const account = useAccount();
  if (!GROUPS_ENABLED || account.status === "off") {
    return (
      <>
        <h1 className={TITLE}>{t.groups.name}</h1>
        <p className="mt-2">{t.groups.unavailable}</p>
      </>
    );
  }
  if (account.status === "loading") return <p className="text-muted">{t.loading}</p>;
  if (account.status === "signed-out") return <SignedOutInvite locale={locale} code={code} t={t} />;
  return <Invitation key={`${account.email}:${code}`} locale={locale} code={code} t={t} />;
}
