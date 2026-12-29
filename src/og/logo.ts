/** Light-theme tokens from globals.css: a drawn image has no CSS variables. */
export const INK = "#062f38";
export const GREEN = "#064a37";
const OCEAN = "#19b4d2";

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><clipPath id="g"><circle cx="16" cy="16" r="13"/></clipPath><circle cx="16" cy="16" r="13" fill="${OCEAN}"/><g clip-path="url(#g)"><path d="M2 11.5 C 9 8.5, 23 8.5, 30 11.5 L 30 0 L 2 0 Z" fill="${GREEN}"/><ellipse cx="16" cy="16" rx="5.5" ry="13" fill="none" stroke="${INK}" stroke-width="1.6"/><path d="M3 20.5 C 10 23.5, 22 23.5, 29 20.5" fill="none" stroke="${INK}" stroke-width="1.6"/></g><circle cx="16" cy="16" r="13" fill="none" stroke="${INK}" stroke-width="2.2"/></svg>`;

/** The mark of the game, for an `<img>` in a drawn image. */
export const LOGO = `data:image/svg+xml,${encodeURIComponent(SVG)}`;
