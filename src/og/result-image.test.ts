import { describe, expect, it, vi } from "vitest";
import { decodeResult } from "@/engine/result-code";
import { renderResultImage } from "./result-image";
import { OG_SIZE } from "./size";

// The font comes from the network; the image falls back to the built-in face without it.
vi.mock("next/cache", () => ({
  cacheLife: () => {
    throw new Error("no cache here");
  },
}));

/** Width and height of a PNG, from its header. */
async function sizeOf(image: Response) {
  const png = Buffer.from(await image.arrayBuffer());
  expect(png.subarray(1, 4).toString("latin1")).toBe("PNG");
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

describe("renderResultImage", () => {
  const results = {
    "won within the limit": "h365w12345",
    "won in overtime": `h365w${"1".repeat(14)}5`,
    "a flag won in overtime": "f12w01234015",
    "given up": "h365x123",
    "longer than the image shows": `h365w${"2".repeat(60)}5`,
  };

  for (const locale of ["pt", "en"] as const) {
    for (const [name, code] of Object.entries(results)) {
      it(`draws a result ${name}, in ${locale}`, async () => {
        expect(decodeResult(code)).not.toBeNull();
        expect(await sizeOf(await renderResultImage(locale, code))).toEqual(OG_SIZE);
      });
    }

    it(`draws the invitation, in ${locale}`, async () => {
      expect(await sizeOf(await renderResultImage(locale))).toEqual(OG_SIZE);
    });
  }
});
