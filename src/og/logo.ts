/** Light-theme tokens from globals.css: a drawn image has no CSS variables. */
export const INK = "#062f38";
export const GREEN = "#064a37";
const OCEAN = "#19b4d2";

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><clipPath id="g"><circle cx="16" cy="16" r="13"/></clipPath><circle cx="16" cy="16" r="13" fill="${OCEAN}"/><g clip-path="url(#g)"><path d="M2 11.5 C 9 8.5, 23 8.5, 30 11.5 L 30 0 L 2 0 Z" fill="${GREEN}"/><ellipse cx="16" cy="16" rx="5.5" ry="13" fill="none" stroke="${INK}" stroke-width="1.6"/><path d="M3 20.5 C 10 23.5, 22 23.5, 29 20.5" fill="none" stroke="${INK}" stroke-width="1.6"/></g><circle cx="16" cy="16" r="13" fill="none" stroke="${INK}" stroke-width="2.2"/></svg>`;

/** The mark of the game, for an `<img>` in a drawn image. */
export const LOGO = `data:image/svg+xml,${encodeURIComponent(SVG)}`;

const CLIMB_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"><path d="M2 80 26 50l8 8 16-24 36 46zM76 80l18-28 7 7 19 21z" fill="${GREEN}" opacity="0.4"/><path d="M24 80 60 20l11 15 7-7 26 52z" fill="${GREEN}"/><path d="M60 20 48 41l8-4 5 7 7-7 7 1-4-7z" fill="#fffaf0"/><path d="M60 20V7l12 4.6-12 4.6" fill="#ff7a3d" stroke="${INK}" stroke-width="1.5" stroke-linejoin="round"/><g transform="translate(78 3) scale(0.27)"><path d="M45 4C20 4 5 22 5 44c0 22 20 36 28 50h24c8-14 28-28 28-50C85 22 70 4 45 4Z" fill="#fffaf0"/><path d="M45 4C33 4 26 24 26 46c0 20 8 36 12 48h14c4-12 12-28 12-48C64 24 57 4 45 4Z" fill="#ff7a3d"/><path d="M45 4c-5 0-8 22-8 44 0 18 3 34 5 46h6c2-12 5-28 5-46 0-22-3-44-8-44Z" fill="#ffd046"/><path d="M34 95l4 15M56 95l-4 15" stroke="#5b3a22" stroke-width="1.6"/><rect x="35" y="109" width="20" height="15" rx="4" fill="#9a5d31"/></g></svg>`;

/** The balloon beside the summit, for the same use. */
export const CLIMB_ART = `data:image/svg+xml,${encodeURIComponent(CLIMB_SVG)}`;
