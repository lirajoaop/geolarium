import "./globals.css";
import type { Metadata } from "next";
import Link from "next/link";
import { CONTENT, ROUTES } from "@/content";
import { Detour, DETOUR_TITLE } from "@/ui/Detour";
import { RootDocument } from "@/ui/RootDocument";
import { BUTTON_PRIMARY } from "@/ui/styles";

export { viewport } from "@/ui/RootDocument";
export const metadata: Metadata = { title: `404 · Geolarium` };

/** One static page answers every unknown address, so the browser tells the language by the path before painting. */
const LANGUAGE_SCRIPT = `if(/^\\/en(\\/|$)/.test(location.pathname))document.documentElement.lang="en"`;

/** Only the text in the language of the page shows; Portuguese when scripts are off. */
const SHOWN = { pt: "[html[lang=en]_&]:hidden", en: "hidden [html[lang=en]_&]:block" };

export default function NotFound() {
  return (
    <RootDocument locale="pt">
      <script dangerouslySetInnerHTML={{ __html: LANGUAGE_SCRIPT }} />
      <Detour>
        {(["pt", "en"] as const).map((locale) => {
          const t = CONTENT[locale];
          return (
            <div key={locale} lang={t.htmlLang} className={SHOWN[locale]}>
              <h1 className={DETOUR_TITLE}>{t.lost.title}</h1>
              <p className="mt-3 mb-5 text-muted">{t.lost.text}</p>
              <Link href={ROUTES[locale].lobby} className={BUTTON_PRIMARY}>
                {t.lost.home}
              </Link>
            </div>
          );
        })}
      </Detour>
    </RootDocument>
  );
}
