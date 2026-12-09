import { ImageResponse } from "next/og";
import { CONTENT } from "@/content";
import { decodeResult, splitShared } from "@/engine/result-code";
import { sharedHeadline } from "@/lib/shared-headline";
import type { Locale } from "@/engine/types";
import { levelRows } from "@/engine/share";
import { LEVEL_HEX } from "@/globe/palette";

export const OG_SIZE = { width: 1200, height: 630 };

/** Light-theme tokens from globals.css: the image has no CSS variables. */
const PAPER = "#eef1ec";
const PANEL = "#f8faf6";
const INK = "#16302b";
const MUTED = "#4c655f";
const LINE = "#c6d2cc";
const OCEAN = "#cfe0df";
const VERDETE = "#1f6f5c";

/** Squares shown in the image; longer games show their last ones. */
const MAX_SQUARES = 32;

const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><clipPath id="g"><circle cx="16" cy="16" r="13"/></clipPath><circle cx="16" cy="16" r="13" fill="${OCEAN}"/><g clip-path="url(#g)"><path d="M2 11.5 C 9 8.5, 23 8.5, 30 11.5 L 30 0 L 2 0 Z" fill="${VERDETE}"/><ellipse cx="16" cy="16" rx="5.5" ry="13" fill="none" stroke="${INK}" stroke-width="1.6"/><path d="M3 20.5 C 10 23.5, 22 23.5, 29 20.5" fill="none" stroke="${INK}" stroke-width="1.6"/></g><circle cx="16" cy="16" r="13" fill="none" stroke="${INK}" stroke-width="2.2"/></svg>`;

/**
 * Gabarito as TTF, subset to the text, from the Google Fonts CSS API (it
 * answers TTF to clients that aren't browsers). Null if offline: the image
 * then falls back to the built-in face.
 */
async function loadDisplayFont(weight: number, text: string): Promise<ArrayBuffer | null> {
  try {
    const css = await fetch(
      `https://fonts.googleapis.com/css2?family=Gabarito:wght@${weight}&text=${encodeURIComponent(text)}`,
    ).then((r) => r.text());
    const url = /src: url\((.+?)\) format\('(?:opentype|truetype)'\)/.exec(css)?.[1];
    if (!url) return null;
    const font = await fetch(url);
    return font.ok ? font.arrayBuffer() : null;
  } catch {
    return null;
  }
}

/** The preview image of a shared result: outcome and coloured squares, never the country. */
export async function renderResultImage(locale: Locale, code: string): Promise<ImageResponse> {
  const t = CONTENT[locale];
  const result = decodeResult(code);
  const kicker = result ? t.shared.title(result.number, t.modes[result.mode].name) : t.tagline;
  const headline = result ? sharedHeadline(t.shared, result) : t.shared.play;
  // Longer games show their last squares, within-limit ones first, then the overtime ones.
  const split = result ? splitShared(result) : null;
  const overtime = split ? split.overtime.slice(-MAX_SQUARES) : [];
  const within = split ? split.within.slice(-(MAX_SQUARES - overtime.length)) : [];
  const hidden = split ? split.within.length - within.length + split.overtime.length - overtime.length : 0;
  const groups = [
    { rows: levelRows(within), label: "" },
    ...(overtime.length > 0 ? [{ rows: levelRows(overtime), label: `+${split?.overtime.length}` }] : []),
  ];
  const squares = [...within, ...overtime];
  // Rows of six fit beside the headline at this size.
  const size = 64;

  const text = `geolarium${kicker}${headline}${t.tagline}+0123456789(+)·`;
  const [regular, bold] = await Promise.all([loadDisplayFont(600, text), loadDisplayFont(800, text)]);
  const fonts = regular && bold
    ? [
        { name: "Gabarito", data: regular, weight: 600 as const, style: "normal" as const },
        { name: "Gabarito", data: bold, weight: 800 as const, style: "normal" as const },
      ]
    : undefined;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 64,
          background: PAPER,
          color: INK,
          fontFamily: fonts ? "Gabarito" : undefined,
          fontWeight: 600,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- rendered by Satori, not the browser */}
          <img src={`data:image/svg+xml,${encodeURIComponent(LOGO)}`} width={64} height={64} alt="" />
          <span style={{ fontSize: 52, fontWeight: 800, letterSpacing: -1 }}>geolarium</span>
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 48 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 16, flex: 1 }}>
            <span style={{ fontSize: 34, color: MUTED }}>{kicker}</span>
            <span style={{ fontSize: 68, fontWeight: 800, lineHeight: 1.05, letterSpacing: -1.5 }}>{headline}</span>
          </div>
          {squares.length > 0 && (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 10,
                padding: 24,
                borderRadius: 32,
                background: PANEL,
                border: `3px solid ${result?.won ? VERDETE : LINE}`,
              }}
            >
              {hidden > 0 && <span style={{ fontSize: 28, color: MUTED }}>+{hidden}</span>}
              {groups.map((group) => (
                <div key={group.label} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {group.label && <span style={{ fontSize: 28, color: MUTED }}>{group.label}</span>}
                  {group.rows.map((row, r) => (
                    <div key={r} style={{ display: "flex", gap: 10 }}>
                      {row.map((level, i) => (
                        <div
                          key={i}
                          style={{
                            width: size,
                            height: size,
                            borderRadius: size / 4,
                            background: LEVEL_HEX[level],
                            border: `2px solid rgba(22, 48, 43, 0.35)`,
                          }}
                        />
                      ))}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>

        <span style={{ fontSize: 30, color: MUTED }}>{t.tagline}</span>
      </div>
    ),
    {
      ...OG_SIZE,
      fonts,
    },
  );
}
