import Link from "next/link";
import { CONTENT, ROUTES, type PlayableMode } from "@/content";
import type { Locale } from "@/engine/types";
import { Wordmark } from "./Logo";
import { ThemeToggle } from "./ThemeToggle";

type Page = "lobby" | PlayableMode;

/** Header and footer shared by every page, in one locale. */
export function Shell({
  locale,
  page,
  otherHref,
  children,
}: {
  locale: Locale;
  page: Page;
  /** Same page in the other locale, when it isn't one of the fixed routes. */
  otherHref?: string;
  children: React.ReactNode;
}) {
  const t = CONTENT[locale];
  const other: Locale = locale === "pt" ? "en" : "pt";
  return (
    <>
      <header className="site-header">
        <Link href={ROUTES[locale].lobby} className="home-link" aria-label={`Geolarium, ${t.home}`}>
          <Wordmark />
        </Link>
        <nav className="header-actions">
          {/* Different root layouts per locale: a plain link does the full reload anyway. */}
          <a href={otherHref ?? ROUTES[other][page]} hrefLang={CONTENT[other].htmlLang} lang={CONTENT[other].htmlLang} className="locale-link" aria-label={t.otherLocaleLabel}>
            {t.otherLocale}
          </a>
          <ThemeToggle labels={t.theme} />
        </nav>
      </header>
      <main className="site-main">{children}</main>
      <footer className="site-footer">
        <p>{t.footer.borders}</p>
        <p>{t.footer.credits}</p>
      </footer>
    </>
  );
}
