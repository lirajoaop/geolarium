"use client";

import Link from "next/link";
import { CONTENT, ROUTES } from "@/content";
import { isUntouched, type Round } from "@/engine/round";
import type { DailyMode, Locale } from "@/engine/types";
import { isSignedIn, useAccount } from "@/lib/account";
import { rememberDestination } from "@/lib/after-sign-in";
import { GROUPS_ENABLED } from "@/lib/groups-api";
import { TEXT_LINK } from "@/ui/styles";

type Props = { locale: Locale; mode: DailyMode; round: Round; serverChecked: boolean };

/**
 * Before the first move of a daily round, whether it will count in the ranking: a round begun signed out never does.
 * A signed-in player is told so only once the server was checked for a round of theirs.
 */
export function RankedNotice({ locale, mode, round, serverChecked }: Props) {
  const account = useAccount();
  if (!GROUPS_ENABLED || !isUntouched(round)) return null;
  const t = CONTENT[locale].groups;
  const signedIn = account.status === "loading" ? isSignedIn() : account.status === "signed-in";
  return (
    // Folds away with the intro when the phone keyboard comes up.
    <p className="mb-2 text-[0.9375rem] whitespace-nowrap max-split:in-data-keyboard:hidden">
      {signedIn ? (
        <span className={serverChecked ? "text-muted" : "invisible"}>{t.counts}</span>
      ) : (
        <Link href={ROUTES[locale].signin} onClick={() => rememberDestination({ mode })} className={`${TEXT_LINK} inline-block py-1`}>
          {t.signInToCount}
        </Link>
      )}
    </p>
  );
}
