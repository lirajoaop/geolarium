import { cacheLife } from "next/cache";
import { ImageResponse } from "next/og";
import { CONTENT } from "@/content";
import { decodeResult, splitShared } from "@/engine/result-code";
import { sharedHeadline } from "@/lib/shared-headline";
import type { Locale } from "@/engine/types";
import { levelRows } from "@/engine/share";
import { LEVEL_HEX } from "@/globe/palette";
import { OG_SIZE } from "./size";

/** Light-theme tokens from globals.css: the image has no CSS variables. */
const SKY = "linear-gradient(#4cc0e6, #8be3e6 55%, #ffe9ac)";
const PANEL = "rgba(255, 255, 255, 0.72)";
const INK = "#062f38";
const MUTED = "#1c4852";
const EDGE = "rgba(255, 255, 255, 0.9)";
const OCEAN = "#19b4d2";
const GREEN = "#064a37";

/** Squares shown in the image; longer games show their last ones. */
const MAX_SQUARES = 32;

const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><clipPath id="g"><circle cx="16" cy="16" r="13"/></clipPath><circle cx="16" cy="16" r="13" fill="${OCEAN}"/><g clip-path="url(#g)"><path d="M2 11.5 C 9 8.5, 23 8.5, 30 11.5 L 30 0 L 2 0 Z" fill="${GREEN}"/><ellipse cx="16" cy="16" rx="5.5" ry="13" fill="none" stroke="${INK}" stroke-width="1.6"/><path d="M3 20.5 C 10 23.5, 22 23.5, 29 20.5" fill="none" stroke="${INK}" stroke-width="1.6"/></g><circle cx="16" cy="16" r="13" fill="none" stroke="${INK}" stroke-width="2.2"/></svg>`;

/**
 * Host Grotesk as TTF, subset to the text, from the Google Fonts CSS API (it
 * answers TTF to clients that aren't browsers). Cached, so the images of the
 * site's own pages are drawn at build time; a failure throws and is not kept.
 */
async function fetchDisplayFont(weight: number, text: string): Promise<ArrayBuffer> {
  "use cache";
  cacheLife("max");
  const css = await fetch(
    `https://fonts.googleapis.com/css2?family=Host+Grotesk:wght@${weight}&text=${encodeURIComponent(text)}`,
  ).then((r) => r.text());
  const url = /src: url\((.+?)\) format\('(?:opentype|truetype)'\)/.exec(css)?.[1];
  if (!url) throw new Error("No font in the answer");
  const font = await fetch(url);
  if (!font.ok) throw new Error(`Font answered ${font.status}`);
  return font.arrayBuffer();
}

/** Null if offline: the image then falls back to the built-in face. */
const loadDisplayFont = (weight: number, text: string) => fetchDisplayFont(weight, text).catch(() => null);

/**
 * The preview image of a shared result: outcome and coloured squares, never
 * the country. Without a result, the invitation to the game.
 */
export async function renderResultImage(locale: Locale, code = ""): Promise<ImageResponse> {
  const t = CONTENT[locale];
  const result = decodeResult(code);
  const kicker = result ? t.shared.title(result.number, t.modes[result.mode].name) : "";
  const headline = result ? sharedHeadline(t.shared, result) : t.hero;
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
  const [regular, bold] = await Promise.all([loadDisplayFont(600, text), loadDisplayFont(700, text)]);
  const fonts = regular && bold
    ? [
        { name: "Host Grotesk", data: regular, weight: 600 as const, style: "normal" as const },
        { name: "Host Grotesk", data: bold, weight: 700 as const, style: "normal" as const },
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
          background: SKY,
          color: INK,
          fontFamily: fonts ? "Host Grotesk" : undefined,
          fontWeight: 600,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- rendered by Satori, not the browser */}
          <img src={`data:image/svg+xml,${encodeURIComponent(LOGO)}`} width={64} height={64} alt="" />
          <span style={{ fontSize: 52, fontWeight: 700, letterSpacing: -2 }}>geolarium</span>
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 48 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 16, flex: 1 }}>
            {kicker && <span style={{ fontSize: 34, color: MUTED }}>{kicker}</span>}
            <span style={{ fontSize: result ? 68 : 104, fontWeight: 700, lineHeight: 1.05, letterSpacing: -2.5 }}>{headline}</span>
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
                border: `3px solid ${result?.won ? GREEN : EDGE}`,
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
                            border: `2px solid rgba(4, 47, 60, 0.5)`,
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
