import type { MetadataRoute } from "next";
import { ROUTES } from "@/content";
import { SEARCHABLE, siteUrl } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  const address = (path: string) => new URL(path, siteUrl()).href;
  return SEARCHABLE.flatMap((page) => {
    const languages = { "pt-BR": address(ROUTES.pt[page]), en: address(ROUTES.en[page]) };
    return Object.values(languages).map((url) => ({ url, alternates: { languages } }));
  });
}
