"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import type { Content } from "@/content";
import type { Country, Locale } from "@/engine/types";
import { search } from "@/lib/game-data";
import { BUTTON_PRIMARY, FIELD } from "./styles";

type Props = {
  locale: Locale;
  t: Content["guess"];
  /** Returns an error message to show, or null when the guess was taken; it may wait for a server. */
  onGuess: (country: Country) => string | null | Promise<string | null>;
  /** Focus the field on mount, for screens where answering follows a button press. */
  autoFocus?: boolean;
  /** What sits under the field; the suggestions take its place, in one row, on wide screens too. */
  under?: ReactNode;
  /** Below the split breakpoint: actions that take turns with the suggestions under the field, why the last one failed, and what to read in that line when nothing did, the latest first. */
  phone?: { actions: ReactNode; error: string | null; notes: string[] } | null;
  /** The answer was right: the field keeps the focus, so the phone keyboard stays up, and submitting moves on. */
  done?: { answer: string; status: ReactNode; next: string; onNext: () => void } | null;
};

/** Once the outcome of a guess or an action is on screen, how long the actions ignore taps: the second one of a double tap would land on them. */
const REST_MS = 600;

function useRest() {
  const since = useRef(-Infinity);
  return {
    start: () => {
      // A slow phone can take longer than the rest itself to draw the outcome, so the count starts after that.
      since.current = Infinity;
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          since.current = performance.now();
        }),
      );
    },
    /** `touched` is when the finger did it: a busy page hears about it later. */
    on: (touched: number) => touched - since.current < REST_MS,
  };
}

/** The suggestions side by side, scrolling sideways when long names do not fit. */
const ROW = "flex gap-2 overflow-x-auto [scrollbar-width:none]";
const ROW_OPTION =
  "flex min-h-12 flex-none cursor-pointer items-center rounded-full border-[1.5px] border-line-strong bg-panel px-4 font-semibold whitespace-nowrap hover:bg-verdete-soft aria-selected:border-ink aria-selected:bg-verdete-soft";
/** The same row on a phone; beside the stage, a list that opens over the page. */
const LIST = `${ROW} mt-1 mb-3 split:absolute split:inset-x-0 split:top-[3.5rem] split:z-10 split:my-0 split:flex-col split:gap-0 split:rounded-[1.25rem] split:border split:border-line-strong split:bg-panel split:p-1.5 split:shadow-[0_10px_30px_rgb(14_26_25/0.18)]`;
const LIST_OPTION = `${ROW_OPTION} split:rounded-[0.875rem] split:border-0 split:bg-transparent split:p-3 split:font-normal split:whitespace-normal split:hover:bg-verdete-soft split:aria-selected:bg-verdete-soft`;

/** A combobox that matches names in both languages, accents and nicknames. */
export function GuessInput({ locale, t, onGuess, autoFocus, under, phone, done }: Props) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const inRow = under !== undefined;
  const [text, setText] = useState("");
  const [active, setActive] = useState(-1);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const rest = useRest();
  const suggestions = search.suggest(text, locale);
  const open = !done && !error && suggestions.length > 0 && text.trim().length > 0;

  async function submit(country: Country | undefined) {
    if (!country) {
      setError(t.unknown);
      return;
    }
    if (pending) return;
    setPending(true);
    const message = await onGuess(country);
    setPending(false);
    rest.start();
    setError(message);
    if (!message) {
      setText("");
      setActive(-1);
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    // Enter held down would skip the answer.
    if (e.key === "Enter" && e.repeat) e.preventDefault();
    if (done) return;
    if (e.key === "ArrowDown" && open) {
      e.preventDefault();
      setActive((a) => (a + 1) % suggestions.length);
    } else if (e.key === "ArrowUp" && open) {
      e.preventDefault();
      setActive((a) => (a <= 0 ? suggestions.length - 1 : a - 1));
    } else if (e.key === "Escape") {
      setActive(-1);
      setText("");
    }
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (done) {
      done.onNext();
      inputRef.current?.focus({ preventScroll: true });
      return;
    }
    const chosen = active >= 0 ? suggestions[active] : search.find(text);
    // A single suggestion left is what the player means.
    submit(chosen ?? (suggestions.length === 1 ? suggestions[0] : undefined));
  }

  function onAction(e: React.MouseEvent) {
    if (pending || rest.on(e.timeStamp)) {
      e.stopPropagation();
      return;
    }
    rest.start();
    // A refused name would open its suggestions again, over the actions.
    setText("");
    setError(null);
  }

  const problem = error ?? phone?.error ?? null;
  const noted = !done && !problem && Boolean(phone?.notes.length);

  const list = (
    <ul id={`${id}-list`} role="listbox" aria-label={t.suggestions} hidden={!open} className={inRow ? ROW : LIST}>
      {suggestions.map((country, i) => (
        <li
          key={country.id}
          id={`${id}-opt-${i}`}
          role="option"
          aria-selected={i === active}
          className={inRow ? ROW_OPTION : LIST_OPTION}
          // The row scrolls under the finger, so it waits for a whole tap; either way the field keeps the focus.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => submit(country)}
        >
          {country.name[locale]}
        </li>
      ))}
    </ul>
  );

  return (
    <form className="relative" onSubmit={onSubmit} autoComplete="off">
      <label htmlFor={`${id}-input`} className="sr-only">
        {t.label}
      </label>
      <div className="flex gap-2">
        <input
          ref={inputRef}
          id={`${id}-input`}
          // 17px text, so iOS doesn't zoom in.
          className={`${FIELD} [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none`}
          // A search field, so Chrome on Android may leave out its password, card and address bar above the keyboard.
          type="search"
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={open && active >= 0 ? `${id}-opt-${active}` : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          aria-invalid={error ? true : undefined}
          placeholder={t.placeholder}
          autoFocus={autoFocus}
          value={done ? done.answer : text}
          enterKeyHint="go"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          onChange={(e) => {
            if (done) return;
            setText(e.target.value);
            setActive(-1);
            setError(null);
          }}
          onKeyDown={onKeyDown}
        />
        <button
          type="submit"
          className={`${BUTTON_PRIMARY} max-[22rem]:px-4`}
          aria-disabled={pending || undefined}
          // A tap here leaves the focus in the field, and the phone keyboard as it is.
          onMouseDown={(e) => e.preventDefault()}
        >
          {done ? done.next : t.submit}
        </button>
      </div>
      <p
        id={`${id}-error`}
        className={`mt-1 min-h-[1.5em] text-[0.9375rem] font-semibold ${done ? "text-verdete" : "text-error"} ${noted ? "max-split:hidden" : ""}`}
        role="alert"
      >
        {done ? done.status : (error ?? (phone?.error && <span className="split:hidden">{phone.error}</span>))}
      </p>
      {phone && (
        // Always there and read one addition at a time: a screen reader says only the new note.
        <p
          className={noted ? "mt-1 min-h-[1.5em] truncate text-[0.9375rem] font-semibold split:hidden" : "sr-only split:hidden"}
          role="status"
          aria-atomic="false"
        >
          {phone.notes.map((note, i) => (
            <span key={note}>
              {i > 0 && <span aria-hidden="true"> · </span>}
              {note}
            </span>
          ))}
        </p>
      )}
      {inRow ? (
        <div className="mt-1 min-h-12">
          {list}
          {!open && under}
        </div>
      ) : (
        <>
          {list}
          {!open && phone && (
            <div className="mt-1 mb-3 min-h-12 split:hidden" onMouseDown={(e) => e.preventDefault()} onClickCapture={onAction}>
              {phone.actions}
            </div>
          )}
        </>
      )}
    </form>
  );
}
