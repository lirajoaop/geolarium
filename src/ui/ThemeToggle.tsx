"use client";

import { useEffect } from "react";
import type { Content } from "@/content";
import { HEADER_ACTION } from "./styles";

const KEY = "geolarium:theme";

/** Runs in <head> before paint so a saved theme never flashes. */
export const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem("${KEY}");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch(e){}})()`;

function currentTheme(): "light" | "dark" {
  const set = document.documentElement.getAttribute("data-theme");
  if (set === "light" || set === "dark") return set;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/**
 * Gives the browser's bar the sky of the chosen theme. The page's own colours
 * for it follow the system, so this one goes before them: the first that
 * applies wins. Only after hydrating, which a new tag in <head> could disturb.
 */
function paintBar() {
  const root = document.documentElement;
  if (!root.hasAttribute("data-theme")) return;
  let bar = document.head.querySelector<HTMLMetaElement>("meta[data-chosen-theme]");
  if (!bar) {
    bar = document.createElement("meta");
    bar.name = "theme-color";
    bar.dataset.chosenTheme = "";
    document.head.prepend(bar);
  }
  bar.content = getComputedStyle(root).getPropertyValue("--sky-top").trim();
}

/** Colours the bar of any page as it opens, with or without the button. */
export function ThemeBar() {
  useEffect(paintBar, []);
  return null;
}

export function ThemeToggle({ labels }: { labels: Content["theme"] }) {
  function toggle() {
    const next = currentTheme() === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    paintBar();
    try {
      localStorage.setItem(KEY, next);
    } catch {}
  }
  // Both labels are rendered and the dark variant shows the one for the active theme, so
  // the server HTML is right before React knows the theme.
  return (
    <button type="button" className={HEADER_ACTION} onClick={toggle}>
      <span className="dark:hidden">
        <span className="sr-only">{labels.toDark}</span>
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" fill="currentColor" />
        </svg>
      </span>
      <span className="hidden dark:inline-flex">
        <span className="sr-only">{labels.toLight}</span>
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <circle cx="12" cy="12" r="4.5" fill="currentColor" />
          <path
            d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </span>
    </button>
  );
}
