import { describe, expect, it } from "vitest";
import { stampLines } from "./Stamp";

describe("stampLines", () => {
  it("keeps a single word on one line", () => {
    expect(stampLines("Refused")).toEqual(["Refused"]);
  });

  it("splits where the longest line is shortest", () => {
    expect(stampLines("Pé na estrada")).toEqual(["Pé na", "estrada"]);
    expect(stampLines("Conhecedora das Américas")).toEqual(["Conhecedora", "das Américas"]);
  });
});
