"use client";

import { useId, useState } from "react";
import type { Content } from "@/content";
import { useAccount } from "@/lib/account";
import type { ApiFailure } from "@/lib/daily-api";
import { codeIn, failureOf, GROUP_NAME_MAX, GROUP_NAME_MIN, groupsApi, type Group } from "@/lib/groups-api";
import { useProfile } from "@/lib/profile";
import { useQuestionFocus } from "@/lib/use-question-focus";
import { BUTTON_DANGER, BUTTON_DANGER_QUIET, BUTTON_PRIMARY, BUTTON_QUIET, FIELD } from "@/ui/styles";
import { NicknameForm } from "./Nickname";

export const failureText = (t: Content, failure: ApiFailure) => t.groups.failures[failure] ?? t.groups.failures.internal!;

const ALERT = "mt-2 text-[0.9375rem] font-semibold text-error";

/** Runs a request once at a time, and keeps why the last one failed. */
export function useRequest() {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ApiFailure | null>(null);
  async function run<T>(request: () => Promise<T>, done: (answer: T) => void) {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    try {
      done(await request());
    } catch (error) {
      setFailure(failureOf(error));
    }
    setBusy(false);
  }
  return { busy, failure, run };
}

export function Failure({ failure, t }: { failure: ApiFailure | null | undefined; t: Content }) {
  if (!failure) return null;
  return (
    <p role="alert" className={ALERT}>
      {failureText(t, failure)}
    </p>
  );
}

/** One field and its button. `read` turns what was typed into what is sent, or null when it cannot be sent. */
function LineForm({
  label,
  submit,
  working,
  refusal,
  read,
  send,
  onDone,
  t,
  ...input
}: {
  label: string;
  submit: string;
  working: string;
  refusal: string;
  read: (typed: string) => string | null;
  send: (value: string) => Promise<Group>;
  onDone: (group: Group) => void;
  t: Content;
} & Pick<React.InputHTMLAttributes<HTMLInputElement>, "autoCapitalize" | "spellCheck">) {
  const id = useId();
  const [typed, setTyped] = useState("");
  const [refused, setRefused] = useState(false);
  const { busy, failure, run } = useRequest();

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    const value = read(typed);
    if (value === null) return setRefused(true);
    void run(
      () => send(value),
      (group) => {
        setTyped("");
        onDone(group);
      },
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate>
      <label htmlFor={id} className="mb-1 block font-semibold">
        {label}
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          {...input}
          id={id}
          type="text"
          autoComplete="off"
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
            setRefused(false);
          }}
          aria-invalid={refused}
          aria-describedby={refused ? `${id}-refusal` : undefined}
          className={`${FIELD} basis-48`}
        />
        <button type="submit" disabled={busy} className={`${BUTTON_PRIMARY} whitespace-nowrap disabled:opacity-60`}>
          {busy ? working : submit}
        </button>
      </div>
      {refused ? (
        <p id={`${id}-refusal`} role="alert" className={ALERT}>
          {refusal}
        </p>
      ) : (
        <Failure failure={failure} t={t} />
      )}
    </form>
  );
}

/** Creates a group or joins one by its code. */
export function EnterForms({ t, onDone }: { t: Content; onDone: (group: Group) => void }) {
  const g = t.groups;
  return (
    <WithNickname t={t}>
      <div className="grid gap-5 md:grid-cols-2 md:gap-8">
        <LineForm
          label={g.groupName}
          submit={g.create}
          working={g.creating}
          refusal={g.nameRefused(GROUP_NAME_MIN, GROUP_NAME_MAX)}
          read={(typed) => {
            const name = typed.trim().replace(/\s+/g, " ");
            const length = [...name].length;
            return length >= GROUP_NAME_MIN && length <= GROUP_NAME_MAX ? name : null;
          }}
          send={groupsApi.create}
          onDone={onDone}
          t={t}
        />
        <LineForm
          label={g.code}
          submit={g.join}
          working={g.joining}
          refusal={g.codeRefused}
          read={(typed) => codeIn(typed) || null}
          send={groupsApi.join}
          onDone={onDone}
          t={t}
          autoCapitalize="characters"
          spellCheck={false}
        />
      </div>
      <p className="mt-4 text-[0.875rem] text-muted">{g.seen}</p>
    </WithNickname>
  );
}

/** Asks for a nickname first, from a player without one: the group needs something to call them. */
export function WithNickname({ t, children }: { t: Content; children: React.ReactNode }) {
  const profile = useProfile();
  const account = useAccount();
  if (!profile) return null;
  if (profile.nickname) return children;
  // On a new device the account's nickname may still be on its way.
  if (account.status === "signed-in" && account.lastSync === null && !account.failed) return <p className="text-muted">{t.loading}</p>;
  return (
    <>
      <h3 className="font-display text-[1.25rem] font-semibold">{t.groups.nicknameTitle}</h3>
      <p className="mt-1 mb-3">{t.groups.nicknameText}</p>
      <NicknameForm current={null} t={t} optional={false} />
    </>
  );
}

/** An action that asks for confirmation: the first button only reveals what it does. */
export function Confirm<T>({
  label,
  warning,
  confirm,
  action,
  onDone,
  t,
}: {
  label: string;
  warning: string;
  confirm: string;
  action: () => Promise<T>;
  /** `focused` says whether the player is still at the question, and not already doing something else. */
  onDone: (answer: T, focused: boolean) => void;
  t: Content;
}) {
  const [asking, setAsking] = useState(false);
  const { busy, failure, run } = useRequest();
  const { opener, question } = useQuestionFocus(asking);

  if (!asking) {
    return (
      <button ref={opener} type="button" onClick={() => setAsking(true)} className={`${BUTTON_DANGER_QUIET} max-w-full py-2 text-left break-words`}>
        {label}
      </button>
    );
  }
  return (
    <div ref={question} tabIndex={-1} role="group" aria-label={label} className="w-full py-2">
      <p className="text-[0.9375rem] break-words">{warning}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          // Not `disabled`, which would drop the focus and leave the keyboard nowhere if the request fails.
          aria-disabled={busy || undefined}
          onClick={() =>
            void run(action, (answer) => {
              const active = document.activeElement;
              setAsking(false);
              onDone(answer, active === document.body || Boolean(question.current?.contains(active)));
            })
          }
          className={`${BUTTON_DANGER} whitespace-nowrap aria-disabled:opacity-60`}
        >
          {busy ? t.groups.working : confirm}
        </button>
        <button type="button" aria-disabled={busy || undefined} onClick={() => !busy && setAsking(false)} className={BUTTON_QUIET}>
          {t.groups.cancel}
        </button>
      </div>
      <Failure failure={failure} t={t} />
    </div>
  );
}
