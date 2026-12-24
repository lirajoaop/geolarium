type Site = {
  /** Address of the Supabase project, when the site has accounts. */
  supabase?: string;
  /** Address of the daily server, when it keeps the answer. */
  daily?: string;
  /** Whether asking for a sign-in code goes through Cloudflare Turnstile. */
  turnstile?: boolean;
  /** `next dev`, where React needs `eval` for its error messages. */
  dev?: boolean;
};

/** Where Turnstile's script and the frame of its widget come from. */
const TURNSTILE = "https://challenges.cloudflare.com";

/** The origin to allow for a service. Without `http`, `localhost:8787` would parse as a scheme and allow nothing. */
function originOf(address?: string): string[] {
  if (!address) return [];
  const { protocol, origin } = new URL(address);
  if (protocol !== "https:" && protocol !== "http:") throw new Error(`Not a web address: ${address}`);
  return [origin];
}

/**
 * The Content-Security-Policy of every page. The session lives in
 * localStorage, where any script of the page can read it, so the policy
 * limits where data can go: requests, images and forms reach only this site
 * and the services it uses. No policy stops a script from navigating to
 * another address with the data.
 *
 * Inline scripts stay allowed. The pages are static and Next.js writes their
 * data in inline scripts; telling those from injected ones takes a nonce per
 * request, which would make every page dynamic.
 */
export function contentSecurityPolicy({ supabase, daily, turnstile, dev }: Site): string {
  const policy: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'unsafe-inline'", ...(dev ? ["'unsafe-eval'"] : []), ...(turnstile ? [TURNSTILE] : [])],
    ...(turnstile && { "frame-src": [TURNSTILE] }),
    "style-src": ["'self'", "'unsafe-inline'"],
    "connect-src": ["'self'", ...originOf(supabase), ...originOf(daily)],
    // The daily server draws the flag of the day.
    "img-src": ["'self'", "data:", ...originOf(daily)],
    "object-src": ["'none'"],
    "base-uri": ["'none'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  return Object.entries(policy)
    .map(([directive, sources]) => [directive, ...sources].join(" "))
    .join("; ");
}
