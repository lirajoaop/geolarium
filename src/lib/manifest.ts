import type { MetadataRoute } from "next";
import { CONTENT, ROUTES } from "@/content";
import { DAILIES } from "@/engine/dailies";
import type { Locale } from "@/engine/types";

/** The icons of the installed game. Android cuts the maskable one to its own shape, so its globe keeps clear of the edges. */
export const APP_ICONS = [
  { file: "192.png", size: 192, share: 0.88, purpose: "any" },
  { file: "512.png", size: 512, share: 0.88, purpose: "any" },
  { file: "maskable.png", size: 512, share: 0.66, purpose: "maskable" },
] as const;

/** What a phone needs to install the game. Each language has its own `id`, so a visit to a page in the other one never changes the app already installed. */
export function appManifest(locale: Locale): MetadataRoute.Manifest {
  const t = CONTENT[locale];
  return {
    id: ROUTES[locale].lobby,
    name: "Geolarium",
    short_name: "Geolarium",
    description: t.description,
    lang: t.htmlLang,
    start_url: ROUTES[locale].lobby,
    scope: "/",
    display: "standalone",
    background_color: "#4cc0e6",
    theme_color: "#4cc0e6",
    icons: APP_ICONS.map(({ file, size, purpose }) => ({ src: `/icons/${file}`, sizes: `${size}x${size}`, type: "image/png", purpose })),
    shortcuts: DAILIES.map((daily) => ({ name: daily === "path" ? t.path.name : t.modes[daily].name, url: ROUTES[locale][daily] })),
  };
}

export const manifestResponse = (locale: Locale) =>
  Response.json(appManifest(locale), { headers: { "Content-Type": "application/manifest+json" } });
