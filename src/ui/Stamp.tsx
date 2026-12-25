import { TITLES, type Title } from "@/engine/titles";

const INKS = ["var(--stamp-red)", "var(--stamp-green)", "var(--stamp-violet)", "var(--stamp-blue)"] as const;
const TILTS = [-9, 6, -4, 11, 3, -6, 8, -3];
/** Widest a line of text gets inside a stamp, and the width of a letter per unit of font size. */
const TEXT_ROOM = 88;
const LETTER = 0.56;

/** The frames of a stamp: round, boxed, hexagonal and scalloped. */
const FRAMES = [
  <g key="round" strokeWidth="4">
    <circle cx="60" cy="60" r="55" />
    <circle cx="60" cy="60" r="48" strokeWidth="1.5" />
  </g>,
  <g key="boxed" strokeWidth="4">
    <rect x="6" y="22" width="108" height="76" rx="8" />
    <rect x="13" y="29" width="94" height="62" rx="4" strokeWidth="1.5" />
  </g>,
  <g key="hexagonal" strokeWidth="4" strokeLinejoin="round">
    <path d="M60 5l48 27.500v55L60 115 12 87.500v-55z" />
    <path d="M60 14l40 23v46l-40 23-40-23V37z" strokeWidth="1.5" />
  </g>,
  <g key="scalloped" strokeWidth="3">
    <circle cx="60" cy="60" r="52" strokeWidth="9" strokeDasharray="0 13.600" strokeLinecap="round" />
    <circle cx="60" cy="60" r="44" />
  </g>,
];

/** Each title always gets the same frame, ink and tilt. */
export const stampLook = (title: Title) => TITLES.findIndex(({ id }) => id === title.id);

/** Splits a name in two lines of similar length. */
export function stampLines(name: string): string[] {
  const words = name.split(" ");
  if (words.length < 2) return [name];
  const splits = words.slice(1).map((_, i) => [words.slice(0, i + 1).join(" "), words.slice(i + 1).join(" ")]);
  const longest = (lines: string[]) => Math.max(...lines.map((line) => line.length));
  return splits.reduce((best, lines) => (longest(lines) < longest(best) ? lines : best));
}

/**
 * A passport stamp with a name on it. `look` picks its frame, ink and tilt; a
 * stamp not earned yet is a dashed outline with a note, such as "18 of 25".
 */
export function Stamp({
  lines,
  look,
  ink = INKS[look % INKS.length],
  note,
  pending = false,
  className = "",
}: {
  lines: string[];
  look: number;
  ink?: string;
  note?: string;
  pending?: boolean;
  className?: string;
}) {
  const size = Math.min(16, ...lines.map((line) => TEXT_ROOM / (line.length * LETTER)));
  const rows = lines.length + (note ? 1 : 0);
  const first = 60 - ((rows - 1) * 17) / 2;
  const colour = pending ? "var(--muted)" : ink;
  return (
    <svg viewBox="0 0 120 120" aria-hidden="true" className={className} style={{ rotate: `${TILTS[look % TILTS.length]}deg` }}>
      <g fill="none" stroke={colour}>
        {pending ? <circle cx="60" cy="60" r="55" strokeWidth="2.500" strokeDasharray="7 7" /> : FRAMES[look % FRAMES.length]}
      </g>
      <g fill={colour} textAnchor="middle" dominantBaseline="central" fontWeight="700" letterSpacing="-0.02em">
        {lines.map((line, i) => (
          <text key={line} x="60" y={first + i * 17} fontSize={size}>
            {line}
          </text>
        ))}
        {note && (
          <text x="60" y={first + lines.length * 17 + 2} fontSize="13">
            {note}
          </text>
        )}
      </g>
    </svg>
  );
}
