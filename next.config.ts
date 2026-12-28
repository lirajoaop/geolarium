import type { NextConfig } from "next";
import { contentSecurityPolicy } from "./src/lib/csp";

const csp = contentSecurityPolicy({
  supabase: process.env.NEXT_PUBLIC_SUPABASE_URL,
  daily: process.env.NEXT_PUBLIC_DAILY_API_URL,
  turnstile: Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY),
  dev: process.env.NODE_ENV === "development",
});

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Each locale has its own root layout, so no single layout could frame the 404 page.
  experimental: { globalNotFound: true },
  headers: async () => [{ source: "/:path*", headers: [{ key: "Content-Security-Policy", value: csp }] }],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
