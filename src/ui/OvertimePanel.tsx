import type { Ref } from "react";
import { regionName, type Content } from "@/content";
import { canTakeHint, hintsTaken, type Hint } from "@/engine/overtime";
import type { HintFact, Round } from "@/engine/round";
import { HINT_COST } from "@/engine/scoring";
import type { Country, Locale } from "@/engine/types";
import { currencyByCode, languageByCode } from "@/lib/game-data";
import { factList } from "./CountryCard";
import { BUTTON_QUIET } from "./styles";

/** A hint the daily server gave, by its facts: it names the codes, the browser names them in the player's language. */
function factValue(fact: HintFact | undefined, locale: Locale): string {
  if (!fact) return "—";
  const named = <T extends { name: Record<Locale, string> }>(codes: string[] | undefined, by: Map<string, T>) =>
    factList(locale, (codes ?? []).flatMap((code) => by.get(code) ?? []));
  switch (fact.kind) {
    case "region":
      return regionName(locale, fact.subregion ?? "");
    case "language":
      return named(fact.codes, languageByCode);
    case "currency":
      return named(fact.codes, currencyByCode);
    case "initial":
      return fact.initial?.[locale] ?? "—";
  }
}

function hintValue(hint: Hint, country: Country, locale: Locale): string {
  switch (hint) {
    case "region":
      return regionName(locale, country.subregion);
    case "language":
      return factList(locale, country.languages);
    case "currency":
      return factList(locale, country.currencies);
    case "initial":
      return country.name[locale].charAt(0).toLocaleUpperCase(locale);
  }
}

type Props = {
  round: Round;
  limit: number;
  /** The answer, when the browser knows it; else the hints come as `facts` from the daily server. */
  target: Country | null;
  facts?: HintFact[];
  locale: Locale;
  t: Content["overtime"];
  giveUpLabel: string;
  /** A hint or giving up waits for its answer. */
  waiting: boolean;
  onHint: () => void | Promise<unknown>;
  onGiveUp: () => void | Promise<unknown>;
};

type Shown = Pick<Props, "round" | "target" | "facts" | "locale" | "t">;

/** Each hint taken, with what it told. */
const hintsShown = ({ round, target, facts, locale, t }: Shown) =>
  hintsTaken(round).map((hint, i) => ({
    hint,
    label: t.hints[hint],
    value: target ? hintValue(hint, target, locale) : factValue(facts?.[i], locale),
  }));

const PHONE_ACTION = `${BUTTON_QUIET} flex-1 px-3! whitespace-nowrap aria-disabled:cursor-default aria-disabled:opacity-50`;

/**
 * On a phone, the hints taken, in full, above the field. With the keyboard up only the latest one shows.
 * The board gives this height (`ref`) up from the picture, as --hints, so the field stays where it is.
 */
export function OvertimeHints({ ref, ...shown }: Shown & { ref: Ref<HTMLDivElement> }) {
  const hints = hintsShown(shown);
  return (
    // Always there and read one addition at a time: a screen reader says only the new hint.
    <div ref={ref} role="status" aria-atomic="false" className="split:hidden">
      {hints.length > 0 && (
        <dl className="flex flex-wrap gap-x-5 gap-y-1 pb-4 in-data-keyboard:pb-2 text-[0.9375rem] leading-snug">
          {hints.map(({ hint, label, value }) => (
            <div key={hint} className="in-data-keyboard:not-last:sr-only">
              <dt className="inline text-muted">{label}: </dt>
              <dd className="inline font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

/** On a phone, the next hint and giving up sit right under the field, above the keyboard. */
export function overtimeOnPhone({ round, limit, t, waiting, onHint, onGiveUp }: Pick<Props, "round" | "limit" | "t" | "waiting" | "onHint" | "onGiveUp">) {
  const more = canTakeHint(round, limit);
  return {
    actions: (
      <div className="flex gap-2">
        {/* It stays after the last hint: giving up would move under the finger. */}
        <button type="button" className={PHONE_ACTION} aria-busy={waiting || undefined} aria-disabled={!more || undefined} onClick={more ? onHint : undefined}>
          {t.hintShort(HINT_COST)}
        </button>
        <button type="button" className={PHONE_ACTION} aria-busy={waiting || undefined} onClick={onGiveUp}>
          {t.giveUpShort}
        </button>
      </div>
    ),
  };
}

/** Past the guess limit: what that means and, beside the stage, the hints taken so far, the next one and giving up. */
export function OvertimePanel({ round, limit, target, facts, locale, t, giveUpLabel, waiting, onHint, onGiveUp }: Props) {
  const hints = hintsShown({ round, target, facts, locale, t });
  return (
    <section
      aria-labelledby="overtime-title"
      className="mb-3 rounded-[1.25rem] border-[1.5px] border-line-strong p-3 split:mt-4 split:p-4"
    >
      <h2 id="overtime-title" className="font-display text-xl font-semibold">
        ⏱️ {t.title}
      </h2>
      <p className="mt-1 text-[0.9375rem] text-muted">{t.body(limit)}</p>
      {hints.length > 0 && (
        <dl className="mt-3 grid max-split:hidden grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[0.9375rem]">
          {hints.map(({ hint, label, value }) => (
            <div key={hint} className="contents">
              <dt className="font-bold">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {!canTakeHint(round, limit) && <p className="mt-3 text-[0.9375rem] text-muted">{t.noHints}</p>}
      <div className="mt-3 flex flex-col gap-2 max-split:hidden">
        {canTakeHint(round, limit) && (
          <button type="button" className={`${BUTTON_QUIET} w-full`} aria-busy={waiting || undefined} onClick={onHint}>
            {t.hint(HINT_COST)}
          </button>
        )}
        <button type="button" className={`${BUTTON_QUIET} w-full`} aria-busy={waiting || undefined} onClick={onGiveUp}>
          {giveUpLabel}
        </button>
      </div>
    </section>
  );
}
