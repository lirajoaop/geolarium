import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CONTENT, RESULT_ROUTE, ROUTES } from "@/content";
import { decodeResult, splitShared } from "@/engine/result-code";
import { levelRows, OVERTIME_MARK } from "@/engine/share";
import type { Locale } from "@/engine/types";
import { LEVEL_HEX } from "@/globe/palette";
import { sharedHeadline } from "@/lib/shared-headline";
import { ClimbOrHome } from "@/ui/NextDaily";
import { Shell } from "@/ui/Shell";
import { BUTTON_PRIMARY, BUTTON_QUIET, GLASS, HEADLINE } from "@/ui/styles";

export async function sharedMetadata(locale: Locale, params: Promise<{ code: string }>): Promise<Metadata> {
  const { code } = await params;
  const t = CONTENT[locale];
  const result = decodeResult(code);
  const title = result ? t.shared.title(result.number, t.modes[result.mode].name) : "Geolarium";
  const description = result ? `${sharedHeadline(t.shared, result)}. ${t.shared.invite}` : t.description;
  return {
    title,
    description,
    openGraph: { title, description, siteName: "Geolarium", locale: t.htmlLang.replace("-", "_") },
    twitter: { card: "summary_large_image", title, description },
    // One page per result: nothing for search engines to keep.
    robots: { index: false },
    alternates: {
      languages: { "pt-BR": `${RESULT_ROUTE.pt}/${code}`, en: `${RESULT_ROUTE.en}/${code}` },
    },
  };
}

async function SharedResult({ locale, params }: { locale: Locale; params: Promise<{ code: string }> }) {
  const { code } = await params;
  const t = CONTENT[locale];
  const other: Locale = locale === "pt" ? "en" : "pt";
  const result = decodeResult(code);
  const split = result ? splitShared(result) : null;
  // Past the limit, the squares go on their own rows, marked like in the shared text.
  const groups = split
    ? [
        { rows: levelRows(split.within), overtime: false },
        ...(split.overtime.length > 0 ? [{ rows: levelRows(split.overtime), overtime: true }] : []),
      ]
    : [];

  return (
    <Shell locale={locale} page="lobby" otherHref={`${RESULT_ROUTE[other]}/${code}`}>
      <div className={`${GLASS} mx-auto mt-6 max-w-[40rem] p-6 md:p-8`}>
        {result ? (
          <>
            <p className="font-semibold text-muted">{t.shared.kicker}</p>
            <h1 className={`${HEADLINE} mt-1 mb-3 text-[2rem] leading-[1.04]`}>{t.shared.title(result.number, t.modes[result.mode].name)}</h1>
            <p className="font-display text-[1.25rem] font-semibold">{sharedHeadline(t.shared, result)}</p>
            <div className="my-5 flex flex-col gap-1.5" role="img" aria-label={t.shared.gridLabel(result.levels.length)}>
              {groups.map((group) =>
                group.rows.map((row, r) => (
                  <div key={`${group.overtime}-${r}`} className="flex gap-1.5">
                    {group.overtime && (
                      <span className="w-9 text-center text-xl leading-9" aria-hidden="true">
                        {r === 0 ? OVERTIME_MARK : ""}
                      </span>
                    )}
                    {row.map((level, i) => (
                      <span key={i} className="size-9 rounded-lg shadow-[inset_0_0_0_1.5px_var(--guess-edge)]" style={{ background: LEVEL_HEX[level] }} />
                    ))}
                  </div>
                )),
              )}
            </div>
          </>
        ) : (
          <h1 className={`${HEADLINE} mt-1 mb-3 text-[2rem] leading-[1.04]`}>Geolarium</h1>
        )}
        <p className="mb-3 text-muted">{t.shared.invite}</p>
        <div className="flex flex-wrap gap-2">
          <Link href={result ? ROUTES[locale][result.mode] : ROUTES[locale].lobby} className={BUTTON_PRIMARY}>
            {t.shared.play}
          </Link>
          <Suspense
            fallback={
              <Link href={ROUTES[locale].lobby} className={BUTTON_QUIET}>
                {t.shared.lobby}
              </Link>
            }
          >
            <ClimbOrHome locale={locale} home={t.shared.lobby} />
          </Suspense>
        </div>
      </div>
    </Shell>
  );
}

/** Landing page of a share link: the result's squares and an invitation to play today. */
export function SharedResultPage(props: { locale: Locale; params: Promise<{ code: string }> }) {
  // The code is only known per request, so the page streams behind a boundary.
  return (
    <Suspense fallback={null}>
      <SharedResult {...props} />
    </Suspense>
  );
}
