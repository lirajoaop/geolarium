import type { Page } from "@/content";

/** Address of the site in production. Vercel names it in every build, so a custom domain is picked up without a change here. */
export function siteUrl(host = process.env.VERCEL_PROJECT_PRODUCTION_URL): string {
  return host ? `https://${host}` : "http://localhost:3000";
}

/** The pages with something for a visitor who has not played yet: the ones to find in a search. The profile, the groups and the sign-in are not. */
export const SEARCHABLE: readonly Page[] = ["lobby", "hotcold", "flag", "path", "pathFree", "atlas", "practice", "free"];
