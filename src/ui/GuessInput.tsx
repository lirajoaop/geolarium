"use client";

import { useId, useState } from "react";
import type { Content } from "@/content";
import type { Country, Locale } from "@/engine/types";
import { search } from "@/lib/game-data";
import { BUTTON_PRIMARY } from "./styles";

type Props = {
  locale: Locale;
  t: Content["guess"];
  /** Returns an error message to show, or null when the guess was taken; it may wait for a server. */
  onGuess: (country: Country) => string | null | Promise<string | null>;
  /** Focus the field on mount, for screens where answering follows a button press. */
  autoFocus?: boolean;
};

/** A combobox that matches names in both languages, accents and nicknames. */
export function GuessInput({ locale, t, onGuess, autoFocus }: Props) {
  const id = useId();
  const [text, setText] = useState("");
  const [active, setActive] = useState(-1);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const suggestions = search.suggest(text, locale);
  const open = !error && suggestions.length > 0 && text.trim().length > 0;

  async function submit(country: Country | undefined) {
    if (!country) {
      setError(t.unknown);
      return;
    }
    if (pending) return;
    setPending(true);
    const message = await onGuess(country);
    setPending(false);
    setError(message);
    if (!message) {
      setText("");
      setActive(-1);
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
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
    const chosen = active >= 0 ? suggestions[active] : search.find(text);
    // A single suggestion left is what the player means.
    submit(chosen ?? (suggestions.length === 1 ? suggestions[0] : undefined));
  }

  return (
    <form className="relative" onSubmit={onSubmit} autoComplete="off">
      <label htmlFor={`${id}-input`} className="sr-only">
        {t.label}
      </label>
      <div className="flex gap-2">
        <input
          id={`${id}-input`}
          // 17px text, so iOS doesn't zoom in.
          className="min-h-12 min-w-0 flex-1 appearance-none rounded-xl border-[1.5px] border-line-strong bg-panel px-4 text-[1.0625rem] text-ink focus:border-ink [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none"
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
          value={text}
          enterKeyHint="go"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          onChange={(e) => {
            setText(e.target.value);
            setActive(-1);
            setError(null);
          }}
          onKeyDown={onKeyDown}
        />
        <button type="submit" className={BUTTON_PRIMARY} aria-disabled={pending || undefined}>
          {t.submit}
        </button>
      </div>
      <ul
        id={`${id}-list`}
        role="listbox"
        aria-label={t.suggestions}
        hidden={!open}
        // With the phone keyboard up on Hot/Cold, the list opens upwards over the globe.
        className="absolute inset-x-0 top-[3.375rem] z-10 rounded-xl border-[1.5px] border-ink bg-panel p-1 shadow-[0_10px_30px_rgb(14_26_25/0.18)] max-split:in-data-keyboard:top-auto max-split:in-data-keyboard:bottom-[calc(100%+0.375rem)] max-split:in-data-keyboard:flex max-split:in-data-keyboard:flex-col-reverse"
      >
        {suggestions.map((country, i) => (
          <li
            key={country.id}
            id={`${id}-opt-${i}`}
            role="option"
            aria-selected={i === active}
            className="cursor-pointer rounded-lg p-3 hover:bg-verdete-soft aria-selected:bg-verdete-soft"
            onPointerDown={(e) => {
              e.preventDefault();
              submit(country);
            }}
          >
            {country.name[locale]}
          </li>
        ))}
      </ul>
      <p id={`${id}-error`} className="mt-1 min-h-[1.5em] text-[0.9375rem] font-semibold text-(--error)" role="alert">
        {error}
      </p>
    </form>
  );
}
