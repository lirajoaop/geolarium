"use client";

import { useState } from "react";
import { CONTENT, type Content } from "@/content";
import type { Locale } from "@/engine/types";
import { ACCOUNTS_ENABLED, deleteAccount, sendCode, signOut, useAccount, verifyCode } from "@/lib/account";
import { BUTTON_PRIMARY, BUTTON_QUIET, TEXT_LINK } from "@/ui/styles";

const FIELD =
  "min-h-12 min-w-0 flex-1 appearance-none rounded-xl border-[1.5px] border-line-strong bg-panel px-4 text-[1.0625rem] text-ink focus:border-ink";

/** Email, then the 6-digit code it receives. */
function SignInForm({ t }: { t: Content }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submitEmail(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const ok = await sendCode(email.trim());
    setBusy(false);
    if (ok) setStep("code");
    else setError(t.account.sendFailed);
  }

  async function submitCode(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const ok = await verifyCode(email.trim(), code.trim());
    setBusy(false);
    if (!ok) setError(t.account.verifyFailed);
  }

  return step === "email" ? (
    <form onSubmit={submitEmail} className="mt-3">
      <label htmlFor="account-email" className="mb-1 block font-semibold">
        {t.account.email}
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id="account-email"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={FIELD}
        />
        <button type="submit" disabled={busy} className={`${BUTTON_PRIMARY} disabled:opacity-60`}>
          {busy ? t.account.sending : t.account.sendCode}
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-[0.875rem]">
          {error}
        </p>
      )}
    </form>
  ) : (
    <form onSubmit={submitCode} className="mt-3">
      <p className="mb-2 text-[0.875rem] text-muted" aria-live="polite">
        {t.account.codeSent(email.trim())}
      </p>
      <label htmlFor="account-code" className="mb-1 block font-semibold">
        {t.account.code}
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id="account-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          maxLength={6}
          required
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          className={`${FIELD} max-w-[10rem] tracking-[0.3em] tabular-nums`}
        />
        <button type="submit" disabled={busy} className={`${BUTTON_PRIMARY} disabled:opacity-60`}>
          {busy ? t.account.verifying : t.account.verify}
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-[0.875rem]">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={() => {
          setStep("email");
          setCode("");
          setError(null);
        }}
        className={`${TEXT_LINK} mt-3 min-h-11 cursor-pointer`}
      >
        {t.account.otherEmail}
      </button>
    </form>
  );
}

/** Asks twice before erasing the account: the first button only reveals the warning. */
function DeleteAccount({ t }: { t: Content }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function confirm() {
    setBusy(true);
    setFailed(false);
    const ok = await deleteAccount();
    // On success the panel switches to the signed-out view and this unmounts.
    if (!ok) {
      setBusy(false);
      setFailed(true);
    }
  }

  if (!asking) {
    return (
      <button type="button" onClick={() => setAsking(true)} className={`${TEXT_LINK} mt-3 min-h-11 cursor-pointer`}>
        {t.account.delete}
      </button>
    );
  }

  return (
    <div role="group" aria-label={t.account.delete} className="mt-3 border-t-[1.5px] border-line pt-3">
      <p className="max-w-[44rem] text-[0.9375rem]">{t.account.deleteWarning}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => void confirm()} disabled={busy} className={`${BUTTON_PRIMARY} disabled:opacity-60`}>
          {busy ? t.account.deleting : t.account.deleteConfirm}
        </button>
        <button type="button" onClick={() => setAsking(false)} disabled={busy} className={BUTTON_QUIET}>
          {t.account.deleteCancel}
        </button>
      </div>
      {failed && (
        <p role="alert" className="mt-2 text-[0.875rem]">
          {t.account.deleteFailed}
        </p>
      )}
    </div>
  );
}

/** Optional sign-in on the profile, and how the sync is going once signed in. */
export default function AccountPanel({ locale, titleClass }: { locale: Locale; titleClass: string }) {
  const t = CONTENT[locale];
  // The shell's SyncAgent resumes the account on every page, this one included.
  const account = useAccount();

  if (!ACCOUNTS_ENABLED || account.status === "off" || account.status === "loading") return null;

  const time = (at: number) =>
    new Intl.DateTimeFormat(t.htmlLang, { hour: "2-digit", minute: "2-digit" }).format(new Date(at));

  return (
    <section aria-labelledby="account-title">
      <h2 id="account-title" className={titleClass}>
        {t.account.title}
      </h2>
      <div className="rounded-[1.25rem] border-[1.5px] border-line bg-panel p-4">
        {account.status === "signed-out" ? (
          <>
            <p className="max-w-[44rem] text-[0.9375rem]" role={account.ended ? "status" : undefined}>
              {account.ended ? t.account.ended : t.account.pitch}
            </p>
            <SignInForm t={t} />
          </>
        ) : (
          <>
            <p className="font-semibold break-all">{t.account.signedInAs(account.email)}</p>
            <p className="mt-1 text-[0.875rem] text-muted" aria-live="polite">
              {account.syncing
                ? t.account.syncing
                : account.failed
                  ? t.account[account.failed]
                  : account.lastSync
                    ? t.account.synced(time(account.lastSync))
                    : t.account.waiting}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
              <button type="button" onClick={() => void signOut()} className={BUTTON_QUIET}>
                {t.account.signOut}
              </button>
              <span className="text-[0.875rem] text-muted">{t.account.signOutHint}</span>
            </div>
            <DeleteAccount t={t} />
          </>
        )}
      </div>
    </section>
  );
}
