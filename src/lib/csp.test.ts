import { describe, expect, it } from "vitest";
import { contentSecurityPolicy } from "./csp";

const directive = (policy: string, name: string) =>
  policy
    .split("; ")
    .find((d) => d.startsWith(`${name} `))
    ?.split(" ")
    .slice(1);

describe("contentSecurityPolicy", () => {
  it("sends data to this site only when no service is configured", () => {
    const policy = contentSecurityPolicy({ supabase: "", daily: undefined });
    expect(directive(policy, "connect-src")).toEqual(["'self'"]);
    expect(directive(policy, "img-src")).toEqual(["'self'", "data:"]);
  });

  it("adds each configured service by its origin, whatever the path of its address", () => {
    const policy = contentSecurityPolicy({ supabase: "https://abc.supabase.co/", daily: "https://daily.example.com/api" });
    expect(directive(policy, "connect-src")).toEqual(["'self'", "https://abc.supabase.co", "https://daily.example.com"]);
    expect(directive(policy, "img-src")).toEqual(["'self'", "data:", "https://daily.example.com"]);
  });

  it("closes the other ways out of the page", () => {
    const policy = contentSecurityPolicy({});
    expect(directive(policy, "default-src")).toEqual(["'self'"]);
    expect(directive(policy, "form-action")).toEqual(["'self'"]);
    for (const name of ["object-src", "base-uri", "frame-ancestors"]) expect(directive(policy, name)).toEqual(["'none'"]);
  });

  it("lets Turnstile's script and frame in only when the site has the challenge", () => {
    const turnstile = "https://challenges.cloudflare.com";
    const policy = contentSecurityPolicy({ turnstile: true });
    expect(directive(policy, "script-src")).toEqual(["'self'", "'unsafe-inline'", turnstile]);
    expect(directive(policy, "frame-src")).toEqual([turnstile]);
    expect(directive(policy, "connect-src")).toEqual(["'self'"]);
    expect(contentSecurityPolicy({ turnstile: false })).toBe(contentSecurityPolicy({}));
    expect(contentSecurityPolicy({})).not.toContain("cloudflare");
  });

  it("allows eval in development only", () => {
    expect(contentSecurityPolicy({})).not.toContain("unsafe-eval");
    expect(directive(contentSecurityPolicy({ dev: true }), "script-src")).toContain("'unsafe-eval'");
  });

  it.each(["daily.example.com", "daily.example.com:443", "localhost:8787"])(
    "refuses %s, which lacks the scheme, instead of a policy that blocks the service",
    (daily) => {
      expect(() => contentSecurityPolicy({ daily })).toThrow();
    },
  );
});
