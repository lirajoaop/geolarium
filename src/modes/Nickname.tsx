"use client";

import { useEffect, useRef, useState } from "react";
import type { Content } from "@/content";
import { cleanNickname, NICKNAME_MAX, NICKNAME_MIN } from "@/engine/nickname";
import { useAccount } from "@/lib/account";
import { GROUPS_ENABLED } from "@/lib/groups-api";
import { updateProfile, useProfile } from "@/lib/profile";
import { BUTTON_PRIMARY, BUTTON_QUIET, FIELD, TEXT_LINK } from "@/ui/styles";

/** The field to choose a nickname. `close` is called once it is saved, or given up when that is an option. */
export function NicknameForm({ current, t, close, optional = true }: { current: string | null; t: Content; close?: () => void; optional?: boolean }) {
  const [typed, setTyped] = useState(current ?? "");
  const [refused, setRefused] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const signedIn = useAccount().status === "signed-in";
  const hint = !signedIn ? t.profile.nicknameHint : GROUPS_ENABLED ? t.profile.nicknameHintGroups : t.profile.nicknameHintSignedIn;
  useEffect(() => field.current?.focus(), []);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const nickname = cleanNickname(typed);
    // An empty field takes the nickname away.
    if (!nickname && (typed.trim() || !optional)) return setRefused(true);
    updateProfile((p) => ({ ...p, nickname }));
    close?.();
  }

  return (
    <form onSubmit={submit} noValidate className="mb-4">
      <label htmlFor="nickname" className="mb-1 block font-semibold">
        {t.profile.nickname}
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          ref={field}
          id="nickname"
          type="text"
          autoComplete="nickname"
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
            setRefused(false);
          }}
          aria-invalid={refused}
          aria-describedby="nickname-hint"
          className={`${FIELD} basis-48`}
        />
        <button type="submit" className={BUTTON_PRIMARY}>
          {t.profile.save}
        </button>
        {optional && (
          <button type="button" onClick={close} className={BUTTON_QUIET}>
            {t.profile.cancel}
          </button>
        )}
      </div>
      <p id="nickname-hint" role={refused ? "alert" : undefined} className={`mt-2 text-[0.875rem] ${refused ? "font-semibold text-error" : "text-muted"}`}>
        {refused ? t.profile.nicknameRefused(NICKNAME_MIN, NICKNAME_MAX) : optional ? `${hint} ${t.profile.nicknameClear}` : hint}
      </p>
    </form>
  );
}

/** The player's nickname, and the way to choose or change it. */
export default function Nickname({ t }: { t: Content }) {
  const nickname = useProfile()?.nickname ?? null;
  const [editing, setEditing] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const edited = useRef(false);

  // The form is gone once closed: the focus goes back to the button that opened it.
  useEffect(() => {
    if (editing) edited.current = true;
    else if (edited.current) button.current?.focus();
  }, [editing]);

  if (editing) return <NicknameForm current={nickname} t={t} close={() => setEditing(false)} />;
  return (
    <div className="flex flex-wrap items-center gap-x-3">
      {nickname && <p className="min-w-0 font-display text-[2.25rem] leading-[1.04] font-semibold tracking-[-0.035em] break-words md:text-[3rem]">{nickname}</p>}
      <button ref={button} type="button" onClick={() => setEditing(true)} className={`${TEXT_LINK} min-h-11 cursor-pointer`}>
        {nickname ? t.profile.editNickname : t.profile.chooseNickname}
      </button>
    </div>
  );
}
