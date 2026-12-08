import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CONTENT, RESULT_ROUTE, ROUTES } from "@/content";
import { decodeResult } from "@/engine/result-code";
import type { Locale } from "@/engine/types";
import { LEVEL_HEX } from "@/globe/palette";
import { Shell } from "@/ui/Shell";

const ROW_LENGTH = 8;

export async function sharedMetadata(locale: Locale, params: Promise<{ code: string }>): Promise<Metadata> {
  const { code } = await params;
  const t = CONTENT[locale];
  const result = decodeResult(code);
  const title = result ? t.shared.title(result.number, t.modes[result.mode].name) : "Geolarium";
  const description = result
    ? `${result.won ? t.shared.won(result.levels.length) : t.shared.lost(result.levels.length)}. ${t.shared.invite}`
    : t.description;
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
  const rows: number[][] = [];
  if (result) for (let i = 0; i < result.levels.length; i += ROW_LENGTH) rows.push(result.levels.slice(i, i + ROW_LENGTH));

  return (
    <Shell locale={locale} page="lobby" otherHref={`${RESULT_ROUTE[other]}/${code}`}>
      <div className="lobby shared">
        {result ? (
          <>
            <p className="shared-kicker">{t.shared.kicker}</p>
            <h1 className="mode-title">{t.shared.title(result.number, t.modes[result.mode].name)}</h1>
            <p className="shared-outcome">
              {result.won ? t.shared.won(result.levels.length) : t.shared.lost(result.levels.length)}
            </p>
            <div className="shared-grid" role="img" aria-label={t.shared.gridLabel(result.levels.length)}>
              {rows.map((row, r) => (
                <div key={r} className="shared-row">
                  {row.map((level, i) => (
                    <span key={i} className="shared-square" style={{ background: LEVEL_HEX[level] }} />
                  ))}
                </div>
              ))}
            </div>
          </>
        ) : (
          <h1 className="mode-title">Geolarium</h1>
        )}
        <p className="mode-intro">{t.shared.invite}</p>
        <div className="result-actions">
          <Link href={result ? ROUTES[locale][result.mode] : ROUTES[locale].lobby} className="button-primary">
            {t.shared.play}
          </Link>
          <Link href={ROUTES[locale].lobby} className="button-quiet">
            {t.shared.lobby}
          </Link>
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
