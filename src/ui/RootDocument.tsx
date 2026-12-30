import type { Metadata, Viewport } from "next";
import { CONTENT, ROUTES } from "@/content";
import type { Locale } from "@/engine/types";
import { SEARCHABLE, siteUrl } from "@/lib/site";
import { OG_SIZE } from "@/og/size";
import { fontVariables } from "./fonts";
import { THEME_SCRIPT, ThemeBar } from "./ThemeToggle";

/** The preview of a page with no image of its own. */
export const previewImage = (locale: Locale) => ({ url: `/og/${locale}`, ...OG_SIZE, alt: CONTENT[locale].tagline });

export function localeMetadata(locale: Locale, title?: string, path: keyof (typeof ROUTES)["pt"] = "lobby"): Metadata {
  const t = CONTENT[locale];
  const fullTitle = title ? `${title} · Geolarium` : `Geolarium · ${t.tagline}`;
  return {
    metadataBase: new URL(siteUrl()),
    title: fullTitle,
    description: t.description,
    robots: SEARCHABLE.includes(path) ? undefined : { index: false },
    manifest: `${locale === "pt" ? "" : "/en"}/manifest.webmanifest`,
    openGraph: {
      title: fullTitle,
      description: t.description,
      siteName: "Geolarium",
      type: "website",
      locale: t.htmlLang.replace("-", "_"),
      url: ROUTES[locale][path],
      images: [previewImage(locale)],
    },
    twitter: { card: "summary_large_image" },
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
