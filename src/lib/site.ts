/** Address of the site in production. Vercel names it in every build, so a custom domain is picked up without a change here. */
export function siteUrl(host = process.env.VERCEL_PROJECT_PRODUCTION_URL): string {
  return host ? `https://${host}` : "http://localhost:3000";
}
