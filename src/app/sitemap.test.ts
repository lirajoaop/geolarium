import { afterEach, describe, expect, it, vi } from "vitest";
import robots from "./robots";
import sitemap from "./sitemap";

afterEach(() => vi.unstubAllEnvs());

describe("sitemap", () => {
  it("lists each page in both languages, by the address of production", () => {
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "game.example.com");
    const entries = sitemap();
    expect(entries.map(({ url }) => url)).toEqual(
      expect.arrayContaining(["https://game.example.com/", "https://game.example.com/en", "https://game.example.com/bandeira", "https://game.example.com/en/flag"]),
    );
    expect(entries.find(({ url }) => url.endsWith("/bandeira"))!.alternates!.languages).toEqual({
      "pt-BR": "https://game.example.com/bandeira",
      en: "https://game.example.com/en/flag",
    });
    expect(robots().sitemap).toBe("https://game.example.com/sitemap.xml");
  });

  it("leaves out the player's own pages", () => {
    expect(sitemap().filter(({ url }) => /perfil|profile|grupos|groups|entrar|sign-in/.test(url))).toEqual([]);
  });
});
