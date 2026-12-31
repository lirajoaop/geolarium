import type { NextConfig } from "next";
import { contentSecurityPolicy } from "./src/lib/csp";

const csp = contentSecurityPolicy({
  supabase: process.env.NEXT_PUBLIC_SUPABASE_URL,
  daily: process.env.NEXT_PUBLIC_DAILY_API_URL,
  turnstile: Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY),
  dev: process.env.NODE_ENV === "development",
});

/** Security headers of every response. */
const headers = [
  { key: "Content-Security-Policy", value: csp },
  // A file is only what its type says, never a script in disguise.
  { key: "X-Content-Type-Options", value: "nosniff" },
  // The code of a group is in the address of its invite: other sites get the origin alone.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), geolocation=(), microphone=(), payment=(), usb=()" },
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  headers: async () => [{ source: "/:path*", headers }],
  // The former addresses of The Climb.
  redirects: async () => [
    { source: "/fora-da-rota", destination: "/escalada", permanent: true },
    { source: "/en/off-the-beaten-path", destination: "/en/climb", permanent: true },
  ],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Each locale has its own root layout, so no single layout could frame the 404 page.
  experimental: { globalNotFound: true },
};

export default nextConfig;
