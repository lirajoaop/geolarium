import type { MetadataRoute } from "next";
import { ROUTES, type Page } from "@/content";
import { siteUrl } from "@/lib/site";

/** The pages with something for a visitor who has not played yet: not the profile, the groups or the sign-in. */
const PAGES: readonly Page[] = ["lobby", "hotcold", "flag", "atlas", "practice", "free"];

export default function sitemap(): MetadataRoute.Sitemap {
  const address = (path: string) => new URL(path, siteUrl()).href;
  return PAGES.flatMap((page) => {
    const languages = { "pt-BR": address(ROUTES.pt[page]), en: address(ROUTES.en[page]) };
    return Object.values(languages).map((url) => ({ url, alternates: { languages } }));
  });
}
