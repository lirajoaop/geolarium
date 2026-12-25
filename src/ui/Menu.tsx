import Link from "next/link";
import { CONTENT, ROUTES, type Page } from "@/content";
import type { Locale } from "@/engine/types";
import { GLASS } from "./styles";

const ITEMS = ["lobby", "atlas", "practice", "profile"] as const;
type Item = (typeof ITEMS)[number];

/** The menu entry each page belongs to. The daily modes are played without the menu on a phone. */
const HOME_OF: Partial<Record<Page, Item>> = {
  lobby: "lobby",
  atlas: "atlas",
  practice: "practice",
  free: "practice",
  profile: "profile",
  groups: "profile",
  signin: "profile",
};

/** Whether the floating menu shows at the bottom of a phone on this page. */
export const hasPhoneMenu = (page: Page) => page in HOME_OF && page !== "free";

const ICONS: Record<Item, string> = {
  lobby: "M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z",
  atlas: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3.5 9.500h17M3.500 14.500h17M12 3c-5 5-5 13 0 18M12 3c5 5 5 13 0 18",
  practice: "M5 20v-5h3.500v5zM10.250 20V10h3.500v10zM15.500 20V4H19v16z",
  profile: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.500 20c1-4 4-5.500 7.500-5.500s6.500 1.500 7.500 5.500",
};

/** The four places of the game: in the header on wide screens, floating at the bottom of a phone, out of the way while typing. */
export function Menu({ locale, page, place }: { locale: Locale; page: Page; place: "header" | "phone" }) {
  const { menu } = CONTENT[locale];
  const phone = place === "phone";
  return (
    <nav
      aria-label={menu.label}
      className={`${GLASS} rounded-full! p-1 ${
        phone
          ? "fixed inset-x-3.5 bottom-[max(0.875rem,env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-[26rem] pointer-coarse:in-[:has(input:not([type=radio]):focus)]:hidden md:hidden"
          : "hidden md:flex"
      }`}
    >
      {ITEMS.map((item) => (
        <Link
          key={item}
          href={ROUTES[locale][item]}
          aria-current={page === item ? "page" : undefined}
          data-here={HOME_OF[page] === item || undefined}
          className={`flex min-h-11 items-center justify-center rounded-full font-semibold text-ink hover:bg-paper-deep data-here:bg-act data-here:text-on-act ${
            phone ? "min-h-12 flex-1 flex-col text-[0.8125rem] leading-tight" : "gap-2 px-4 text-[0.9375rem]"
          }`}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
            <path d={ICONS[item]} />
          </svg>
          {menu[item]}
        </Link>
      ))}
    </nav>
  );
}
