import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site";

/** Everything can be crawled: the pages to leave out of a search say so themselves, and a crawler has to read them to know. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/" }, sitemap: `${siteUrl()}/sitemap.xml` };
}
