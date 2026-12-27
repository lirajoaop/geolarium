"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CONTENT, ROUTES, type Content } from "@/content";
import type { Locale } from "@/engine/types";
import { ACCOUNTS_ENABLED, deleteAccount, signOut, useAccount, type Account, type Erasure } from "@/lib/account";
import { useProgress } from "@/lib/store";
import { useQuestionFocus } from "@/lib/use-question-focus";
import { Balloon } from "@/ui/Balloon";
import { BUTTON_DANGER, BUTTON_DANGER_QUIET, BUTTON_PRIMARY, BUTTON_QUIET, GLASS, HEADLINE } from "@/ui/styles";

/** How the atlas is doing on its way to the cloud. */
type Trip = "local" | "ended" | "waiting" | "syncing" | "synced" | "offline" | "refused";

/** Where the balloon is on each trip, in the scene's units. */
const BALLOON_AT: Record<Trip, [x: number, y: number]> = {
  local: [40, 34],
  ended: [40, 34],
  waiting: [58, 26],
  syncing: [128, 8],
  offline: [104, 22],
  refused: [160, 24],
  synced: [203, 6],
};

/** `copied`: an account still holds a copy of this browser's progress. */
function tripOf(account: Extract<Account, { status: "signed-out" | "signed-in" }>, copied: boolean): Trip {
  if (account.status === "signed-out") return account.ended || copied ? "ended" : "local";
  if (account.failed) return account.failed;
  // Later syncs are routine: the balloon stays in the cloud.
  if (account.lastSync) return "synced";
  return account.syncing ? "syncing" : "waiting";
}

/** The balloon carries the atlas from the globe to the cloud: its place tells how the sync is going. */
function TripScene({ trip }: { trip: Trip }) {
  const [x, y] = BALLOON_AT[trip];
  const grounded = trip === "local" || trip === "ended";
  const alert = trip === "offline" || trip === "refused";
  return (
    <svg
      viewBox="0 0 320 160"
      preserveAspectRatio="xMidYMax meet"
      aria-hidden="true"
      className="block h-28 w-full bg-linear-to-b from-(--sky-top) to-(--sky-bottom) sm:h-40 md:h-full md:min-h-64"
    >
      <circle cx="62" cy="262" r="146" fill="var(--orb-sea)" />
      <path
        d="M-10 142c18-14 34-20 52-22 8 8 0 16 12 22s22-2 26 8-16 14-10 22H-10zM104 126c14 4 30 12 44 24l8 20h-30c-6-14-26-24-22-44z"
        fill="var(--orb-known)"
      />
      <path
        d="M66 112C92 30 170 14 222 66"
        fill="none"
        stroke="var(--ink)"
        strokeOpacity={grounded ? 0.35 : 0.8}
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeDasharray="1 9"
        className={trip === "syncing" ? "animate-route motion-reduce:animate-none" : undefined}
      />
      <path
        d="M188 128a24 24 0 0 1-3-47.800 34 34 0 0 1 62-14 27 27 0 0 1 38 20 21 21 0 0 1-3 41.800z"
        fill={grounded ? "none" : "var(--trip-cloud)"}
        stroke={grounded ? "var(--ink)" : "none"}
        strokeWidth="2"
        strokeDasharray="6 6"
      />
      {trip === "synced" && <path d="M262 104l8 8 15-17" fill="none" stroke="#08674a" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />}
      {alert && <path d="M250 88v14M250 112v.5" stroke="#a81833" strokeWidth="6" strokeLinecap="round" />}
      <g className="transition-transform duration-1000 ease-out motion-reduce:transition-none" style={{ transform: `translate(${x}px, ${y}px)` }}>
        <Balloon width={52} height={75} />
      </g>
    </svg>
  );
}

/** Asks twice before erasing the account: the first button only reveals the warning. */
function DeleteAccount({ t, onLeaving }: { t: Content; onLeaving: (leaving: boolean) => void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Erasure | null>(null);
  const { opener, question } = useQuestionFocus(asking);

  async function confirm() {
    if (busy) return;
    onLeaving(true);
    setBusy(true);
    setOutcome(null);
    const result = await deleteAccount();
    // Once erased, even after an "unconfirmed", the panel switches to the signed-out view and this unmounts.
    if (result !== "erased") {
      setBusy(false);
      setOutcome(result);
      // An "unconfirmed" may still go through.
      if (result === "failed") onLeaving(false);
    }
  }

  if (!asking) {
    return (
      <button ref={opener} type="button" onClick={() => setAsking(true)} className={BUTTON_DANGER_QUIET}>
        {t.account.delete}
      </button>
    );
  }

  return (
    <div ref={question} tabIndex={-1} role="group" aria-label={t.account.delete} className="w-full border-t-[1.5px] border-line-strong pt-3">
      <p className="text-[0.9375rem]">{t.account.deleteWarning}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {/* Not `disabled`, which would drop the focus and leave the keyboard nowhere if the request fails. */}
        <button type="button" onClick={() => void confirm()} aria-disabled={busy || undefined} className={`${BUTTON_DANGER} aria-disabled:opacity-60`}>
          {busy ? t.account.deleting : t.account.deleteConfirm}
        </button>
        <button type="button" onClick={() => !busy && setAsking(false)} aria-disabled={busy || undefined} className={BUTTON_QUIET}>
          {t.account.deleteCancel}
        </button>
      </div>
      {outcome && (
        <p role="alert" className="mt-2 text-[0.875rem] font-semibold text-error">
          {outcome === "unconfirmed" ? t.account.deleteUnconfirmed : t.account.deleteFailed}
        </p>
      )}
    </div>
  );
}

/** Where the atlas is kept: only in this browser, with a way to sign in, or in the cloud, and how the sync is going. */
export default function AccountPanel({ locale }: { locale: Locale }) {
  const t = CONTENT[locale];
  // The shell's SyncAgent resumes the account on every page, this one included.
  const account = useAccount();
  const copied = Boolean(useProgress()?.sync);
  const title = useRef<HTMLHeadingElement>(null);
  /** The player asked to sign out or erase the account: the buttons go, and the focus with them. */
  const leaving = useRef(false);
  useEffect(() => {
    if (account.status !== "signed-out" || !leaving.current) return;
    leaving.current = false;
    if (document.activeElement === document.body) title.current?.focus({ preventScroll: true });
  }, [account.status]);
  const setLeaving = (now: boolean) => {
    leaving.current = now;
  };

  if (!ACCOUNTS_ENABLED || account.status === "off" || account.status === "loading") return null;

  const time = (at: number) =>
    new Intl.DateTimeFormat(t.htmlLang, { hour: "2-digit", minute: "2-digit" }).format(new Date(at));
  const trip = tripOf(account, copied);

  return (
    <section aria-labelledby="account-title" className={`${GLASS} grid overflow-hidden md:grid-cols-[1.1fr_1fr]`}>
      <TripScene trip={trip} />
      <div className="p-5 md:self-center md:p-8">
        <h2 ref={title} tabIndex={-1} id="account-title" className={`${HEADLINE} text-[1.625rem] leading-[1.08] md:text-[2.25rem]`}>
          {t.account.trips[trip]}
        </h2>
        {account.status === "signed-out" ? (
          <>
            <p className="mt-2" role={account.ended ? "status" : undefined}>
              {account.ended ? t.account.ended : t.account.pitch}
            </p>
            <Link href={ROUTES[locale].signin} className={`${BUTTON_PRIMARY} mt-4`}>
              {t.account.name}
            </Link>
          </>
        ) : (
          <>
            <p className="mt-2" aria-live="polite">
              {account.syncing
                ? t.account.syncing
                : account.failed
                  ? t.account[account.failed]
                  : account.lastSync
                    ? t.account.synced(time(account.lastSync))
                    : t.account.waiting}
            </p>
            <p className="mt-1 text-[0.9375rem] break-words text-muted">{t.account.signedInAs(account.email)}</p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => {
                  setLeaving(true);
                  void signOut();
                }} className={BUTTON_QUIET}>
                {t.account.signOut}
              </button>
              {/* Next.js keeps this page while the player visits others: each sign-in starts over. */}
              <DeleteAccount key={account.signIn} t={t} onLeaving={setLeaving} />
            </div>
            <p className="mt-2 text-[0.875rem] text-muted">{t.account.signOutHint}</p>
          </>
        )}
      </div>
    </section>
  );
}
