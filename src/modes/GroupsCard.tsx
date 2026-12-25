import Link from "next/link";
import { CONTENT, ROUTES } from "@/content";
import type { Locale } from "@/engine/types";
import { CARD, CARD_BLURB, CARD_TEXT, CARD_TITLE } from "@/ui/styles";

/** The way to the groups: a podium and what they are for. */
export function GroupsCard({ locale }: { locale: Locale }) {
  const t = CONTENT[locale].groups;
  return (
    <Link href={ROUTES[locale].groups} className={`${CARD} flex gap-3.5 p-5`}>
      <svg viewBox="0 0 48 48" className="size-12 flex-none" aria-hidden="true">
        <path d="M4 44V29h13v15z" fill="var(--paper-deep)" stroke="var(--ink)" strokeWidth="2" strokeLinejoin="round" />
        <path d="M31 44V33h13v11z" fill="var(--paper-deep)" stroke="var(--ink)" strokeWidth="2" strokeLinejoin="round" />
        <path d="M17 44V20h14v24z" fill="var(--verdete)" stroke="var(--ink)" strokeWidth="2" strokeLinejoin="round" />
        <circle cx="24" cy="10" r="6" fill="#ff7a3d" stroke="var(--ink)" strokeWidth="2" />
      </svg>
      <span className={CARD_TEXT}>
        <span className={CARD_TITLE}>{t.name}</span>
        <span className={CARD_BLURB}>{t.blurb}</span>
      </span>
    </Link>
  );
}
