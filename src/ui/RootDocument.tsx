import type { Metadata, Viewport } from "next";
import { CONTENT, ROUTES } from "@/content";
import type { Locale } from "@/engine/types";
import { fontVariables } from "./fonts";
import { THEME_SCRIPT } from "./ThemeToggle";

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
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#eef1ec" },
    { media: "(prefers-color-scheme: dark)", color: "#0e1a19" },
  ],
};

/** <html> for one locale. Each locale is its own root layout so `lang` is right. */
export function RootDocument({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  return (
    <html lang={CONTENT[locale].htmlLang} className={`${fontVariables} bg-paper text-ink`} suppressHydrationWarning>
      {/* eslint-disable-next-line @next/next/no-head-element -- App Router root layout owns <head>; the theme script must run before paint */}
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="flex min-h-dvh flex-col">{children}</body>
    </html>
  );
}
