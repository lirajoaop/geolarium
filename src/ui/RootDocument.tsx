import type { Metadata, Viewport } from "next";
import { CONTENT, ROUTES } from "@/content";
import type { Locale } from "@/engine/types";
import { fontVariables } from "./fonts";
import { THEME_SCRIPT, ThemeBar } from "./ThemeToggle";

export function localeMetadata(locale: Locale, title?: string, path: keyof (typeof ROUTES)["pt"] = "lobby"): Metadata {
  const t = CONTENT[locale];
  return {
    title: title ? `${title} · Geolarium` : `Geolarium · ${t.tagline}`,
    description: t.description,
    alternates: {
      canonical: ROUTES[locale][path],
      languages: { "pt-BR": ROUTES.pt[path], en: ROUTES.en[path] },
    },
  };
}

export const viewport: Viewport = {
  // The phone keyboard shrinks the page instead of covering it, so the game can lay itself out above it.
  interactiveWidget: "resizes-content",
  // The sky of each theme (--sky-top); ThemeBar puts the chosen one before these.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#4cc0e6" },
    { media: "(prefers-color-scheme: dark)", color: "#06283d" },
  ],
};

/** <html> for one locale. Each locale is its own root layout so `lang` is right. */
export function RootDocument({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  return (
    <html lang={CONTENT[locale].htmlLang} className={`${fontVariables} scroll-pb-24 bg-paper text-ink md:scroll-pb-0`} suppressHydrationWarning>
      <body className="flex min-h-dvh flex-col">
        {/* Sets the theme before anything is painted. Not in a <head> of our own: React can lose its place hydrating past one, and redraw the page or loop forever. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <ThemeBar />
        {children}
      </body>
    </html>
  );
}
