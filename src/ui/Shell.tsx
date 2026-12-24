import Link from "next/link";
import { CONTENT, ROUTES, type Page } from "@/content";
import type { Locale } from "@/engine/types";
import { Wordmark } from "./Logo";
import { hasPhoneMenu, Menu } from "./Menu";
import { Sky } from "./Sky";
import { HEADER_ACTION } from "./styles";
import { SyncAgent } from "./SyncAgent";
import { ThemeToggle } from "./ThemeToggle";
import { UnlockNotice } from "./UnlockNotice";

const COLUMN = "mx-auto w-full max-w-[68rem] px-4";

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
  const phoneMenu = hasPhoneMenu(page);
  // The sign-in scene fills the screen: the credits stay on the other pages.
  const footer = page !== "signin";
  return (
    <>
      <Sky />
      <header className={`${COLUMN} flex items-center justify-between gap-2 py-3`}>
        <Link href={ROUTES[locale].lobby} aria-label={`Geolarium, ${t.home}`}>
          <Wordmark />
        </Link>
        <div className="flex items-center min-[24rem]:gap-1">
          <Menu locale={locale} page={page} place="header" />
          {/* Different root layouts per locale: a plain link does the full reload anyway. */}
          <a href={otherHref ?? ROUTES[other][page]} hrefLang={CONTENT[other].htmlLang} lang={CONTENT[other].htmlLang} className={HEADER_ACTION} aria-label={t.otherLocaleLabel}>
            {/* The whole name does not fit beside the logo on the narrowest phones. */}
            <span className="min-[22rem]:hidden">{other.toUpperCase()}</span>
            <span className="hidden min-[22rem]:inline">{t.otherLocale}</span>
          </a>
          <ThemeToggle labels={t.theme} />
          {/* Wide screens have it in the menu, and so do phones on the pages with a menu of their own. */}
          {!phoneMenu && (
            <Link href={ROUTES[locale].profile} aria-label={t.profile.name} className={`${HEADER_ACTION} md:hidden`}>
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                <circle cx="12" cy="8" r="4.25" fill="currentColor" />
                <path d="M3.5 20.5c0-4.4 3.8-7 8.5-7s8.5 2.6 8.5 7Z" fill="currentColor" />
              </svg>
            </Link>
          )}
        </div>
      </header>
      <main className={`${COLUMN} flex-1 ${phoneMenu && !footer ? "pb-24 md:pb-8" : "pb-8"}`}>{children}</main>
      <UnlockNotice locale={locale} page={page} />
      <SyncAgent />
      {phoneMenu && <Menu locale={locale} page={page} place="phone" />}
      {footer && (
        <footer className={`${COLUMN} pt-6 text-[0.8125rem] text-muted ${phoneMenu ? "pb-28 md:pb-8" : "pb-8"}`}>
          <p>{t.footer.borders}</p>
          <p>{t.footer.credits}</p>
        </footer>
      )}
    </>
  );
}
