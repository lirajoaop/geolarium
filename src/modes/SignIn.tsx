"use client";

import Link from "next/link";
import { useRef, useState, type RefObject } from "react";
import { CONTENT, INVITE_ROUTE, ROUTES, type Content } from "@/content";
import type { Locale } from "@/engine/types";
import { Orb } from "@/globe/Orb";
import { currentAccount, sendCode, useAccount, verifyCode, type CodeRequest } from "@/lib/account";
import { rememberedDestination } from "@/lib/after-sign-in";
import { GROUPS_ENABLED } from "@/lib/groups-api";
import { CHALLENGE_ENABLED, prepareChallenge, solveChallenge } from "@/lib/turnstile";
import { Balloon } from "@/ui/Balloon";
import { Stamp } from "@/ui/Stamp";
import { BUTTON_PRIMARY, FIELD, GLASS, HEADLINE, TEXT_LINK } from "@/ui/styles";

const CODE_LENGTH = 6;
const LABEL = "mb-1.5 block font-semibold";
const ALERT = "mt-3 text-[0.9375rem] font-semibold text-error";
const SUBMIT = `${BUTTON_PRIMARY} w-full disabled:opacity-60`;

/** Where the player is in the sign-in; the scene behind the panel follows it. */
type Step = "email" | "challenge" | "code" | "refused" | "signedIn";

/** Where the balloon floats at each step. */
const FLIGHT: Record<Step, string> = {
  email: "left-[56%] top-[13%] w-24 md:left-[22%] md:top-[18%] md:w-36",
  challenge: "left-[28%] top-[8%] w-24 md:left-[14%] md:top-[18%] md:w-36",
  code: "left-[60%] top-[9%] w-24 md:left-[32%] md:top-[18%] md:w-36",
  refused: "left-[12%] top-[9%] w-24 md:left-[30%] md:top-[26%] md:w-36",
  signedIn: "left-[10%] top-[9%] w-28 md:left-[20%] md:top-[12%] md:w-48",
};

/** A balloon over the horizon of a huge globe. */
function Scene({ step, attempts }: { step: Step; attempts: number }) {
  return (
    <div aria-hidden="true" className="fixed inset-0 -z-10 overflow-hidden">
      <Orb horizon className="absolute top-[36%] left-1/2 w-[190vw] -translate-x-1/2 md:top-[52%] md:left-[38%] md:w-[120vw]" />
      <div className={`absolute transition-all duration-900 ease-[cubic-bezier(0.3,0.9,0.3,1)] motion-reduce:transition-none ${FLIGHT[step]}`}>
        {/* A new key for each refusal, so the balloon shakes again. */}
        <div key={attempts} className={step === "refused" ? "animate-shake motion-reduce:animate-none" : undefined}>
          <Balloon className="block w-full" />
        </div>
      </div>
    </div>
  );
}

/** One field drawn as six boxes, so the phone still offers the code it received. */
function CodeField({
  code,
  refused,
  onChange,
  input,
}: {
  code: string;
  refused: boolean;
  onChange: (code: string) => void;
  input: RefObject<HTMLInputElement | null>;
}) {
  return (
    <div className="group relative grid grid-cols-6 gap-1.5">
      {Array.from({ length: CODE_LENGTH }, (_, i) => (
        <span
          key={i}
          aria-hidden="true"
          data-next={i === Math.min(code.length, CODE_LENGTH - 1) || undefined}
          className={`grid h-14 place-items-center rounded-2xl border-[1.5px] bg-panel text-[1.625rem] font-semibold tabular-nums group-focus-within:data-next:outline-3 group-focus-within:data-next:outline-(--focus) ${
            refused ? "border-error text-error" : "border-line-strong"
          }`}
        >
          {code[i]}
        </span>
      ))}
      <input
        ref={input}
        id="account-code"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        maxLength={CODE_LENGTH}
        required
        autoFocus
        aria-invalid={refused}
        value={code}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
        // The caret is not drawn, so it stays where the marked box says: after the last digit.
        onClick={(e) => !refused && e.currentTarget.setSelectionRange(code.length, code.length)}
        className="absolute inset-0 w-full cursor-text appearance-none border-0 bg-transparent text-[1rem] text-transparent caret-transparent outline-none selection:bg-transparent"
      />
    </div>
  );
}

/** The panel's title and what to do next, read aloud as the steps change. */
function Heading({ title, text, status = false }: { title: string; text: string; status?: boolean }) {
  return (
    <div role={status ? "status" : undefined} aria-live="polite" className="mb-4">
      <h1 className={`${HEADLINE} text-[1.8125rem] leading-[1.04] md:text-[2.25rem]`}>{title}</h1>
      <p className="mt-2 break-words text-muted">{text}</p>
    </div>
  );
}

/** Email, then the 6-digit code it receives, over a sky that follows along. */
export default function SignIn({ locale }: { locale: Locale }) {
  const t: Content = CONTENT[locale];
  const { scene } = t.account;
  // The shell's SyncAgent resumes the account on every page, this one included.
  const account = useAccount();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState<"checking" | "confirming" | "sending" | "verifying" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempts, setAttempts] = useState(0);
  const challenge = useRef<HTMLDivElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);

  const refused = asked && error !== null;
  const step: Step =
    account.status === "signed-in" ? "signedIn" : refused ? "refused" : asked ? "code" : busy === "confirming" ? "challenge" : "email";

  async function submitEmail(event: React.FormEvent) {
    event.preventDefault();
    // During the challenge the button is gone, but Enter in the field still submits.
    if (busy) return;
    setError(null);
    const result = await requestCode();
    setBusy(null);
    if (result === "sent") setAsked(true);
    else setError(result === "unverified" ? t.account.unverified : t.account.sendFailed);
  }

  /** Asks for the code, with a new challenge each time when the site has one. */
  async function requestCode(): Promise<CodeRequest> {
    let token: string | undefined;
    if (CHALLENGE_ENABLED) {
      setBusy("checking");
      const solved =
        challenge.current && (await solveChallenge(challenge.current, t.htmlLang, () => setBusy("confirming")));
      if (!solved) return "unverified";
      token = solved;
    }
    setBusy("sending");
    return sendCode(email.trim(), token);
  }

  async function submitCode(event: React.FormEvent) {
    event.preventDefault();
    setBusy("verifying");
    setError(null);
    const ok = await verifyCode(email.trim(), code.trim());
    setBusy(null);
    // Another tab may have signed in meanwhile: this page then shows that account.
    if (!ok && currentAccount().status !== "signed-in") {
      setError(t.account.verifyFailed);
      setAttempts((n) => n + 1);
      // The next digit typed replaces the refused code.
      codeInput.current?.select();
    }
  }

  // Next.js keeps this page while the player visits others: once signed in, here or in another tab, it starts over.
  if (account.status === "signed-in" && asked) startOver();

  function startOver() {
    setAsked(false);
    setCode("");
    setError(null);
  }

  /** The signed-in panel's button: back to what brought the player here, or else to the profile. */
  function onward(): { href: string; label: string } {
    const destination = rememberedDestination();
    if (destination && "mode" in destination) return { href: ROUTES[locale][destination.mode], label: t.account.toChallenge };
    if (destination && GROUPS_ENABLED) {
      return { href: `${INVITE_ROUTE[locale]}/${encodeURIComponent(destination.invite)}`, label: t.account.toInvite };
    }
    return { href: ROUTES[locale].profile, label: t.account.toProfile };
  }

  function panel() {
    if (account.status === "loading") return <p className="text-muted">{t.loading}</p>;
    if (account.status === "off") return <Heading title={scene.email} text={t.account.unavailable} />;
    if (account.status === "signed-in") {
      const { href, label } = onward();
      return (
        <>
          <Heading title={scene.signedIn} text={t.account.signedInAs(account.email)} />
          <Link href={href} className={SUBMIT}>
            {label}
          </Link>
        </>
      );
    }
    if (asked) {
      return (
        <form onSubmit={submitCode}>
          <Heading title={refused ? scene.refused : scene.code} text={t.account.codeSent(email.trim())} />
          <label htmlFor="account-code" className={LABEL}>
            {t.account.code}
          </label>
          <CodeField
            code={code}
            refused={refused}
            input={codeInput}
            onChange={(typed) => {
              setCode(typed);
              setError(null);
            }}
          />
          {error && (
            <p role="alert" className={ALERT}>
              {error}
            </p>
          )}
          <button type="submit" disabled={busy !== null} className={`${SUBMIT} mt-4`}>
            {busy ? t.account[busy] : t.account.verify}
          </button>
          <button type="button" disabled={busy !== null} onClick={startOver} className={`${TEXT_LINK} mx-auto mt-2 block min-h-11 cursor-pointer disabled:opacity-60`}>
            {t.account.otherEmail}
          </button>
        </form>
      );
    }
    const confirming = busy === "confirming";
    return (
      <form onSubmit={submitEmail}>
        <Heading
          title={confirming ? scene.challenge : scene.email}
          text={confirming ? t.account.challengeHint : account.ended ? t.account.ended : t.account.pitch}
          status={account.ended}
        />
        <label htmlFor="account-email" className={LABEL}>
          {t.account.email}
        </label>
        <input
          id="account-email"
          type="email"
          required
          autoComplete="email"
          readOnly={busy !== null}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          onFocus={prepareChallenge}
          className={`${FIELD} w-full`}
        />
        {CHALLENGE_ENABLED && <div ref={challenge} className={confirming ? "mt-3 text-center" : undefined} />}
        {error && (
          <p role="alert" className={ALERT}>
            {error}
          </p>
        )}
        {/* While Cloudflare waits for the player, its box is the only thing to press. */}
        {!confirming && (
          <button type="submit" disabled={busy !== null} className={`${SUBMIT} mt-3`}>
            {busy ? t.account[busy] : t.account.sendCode}
          </button>
        )}
      </form>
    );
  }

  return (
    <div className="-mx-4 grid min-h-[calc(100svh-10.5rem)] content-end overflow-x-clip px-4 md:min-h-[calc(100svh-7rem)] md:content-center md:justify-end">
      <Scene step={step} attempts={attempts} />
      {/* The form leaves with its live region, so the end of the sign-in is told from here. */}
      <p role="status" className="sr-only">
        {step === "signedIn" ? scene.signedIn : ""}
      </p>
      <div className="relative w-full md:w-[27rem]">
        {(step === "refused" || step === "signedIn") && (
          <div
            key={`${step}-${attempts}`}
            className="pointer-events-none absolute -top-26 right-2 z-10 w-32 animate-stamp [@media(max-height:44rem)]:hidden rounded-full bg-stamp-paper p-1 motion-reduce:animate-none"
          >
            {step === "refused" ? (
              <Stamp lines={t.account.stampRefused} look={0} ink="var(--stamp-red)" />
            ) : (
              <Stamp lines={t.account.stampCloud} look={7} ink="var(--stamp-green)" />
            )}
          </div>
        )}
        <section className={`${GLASS} p-5 md:p-7`}>{panel()}</section>
      </div>
    </div>
  );
}
