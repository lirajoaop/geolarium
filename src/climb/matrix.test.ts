import { describe, expect, it } from "vitest";
import { IDENTITY, invert, lookAt, multiply, perspective, project } from "./matrix";

describe("matrix", () => {
  const view = lookAt([3, 4, 5], [0, 1, 0]);

  it("inverts", () => {
    const m = multiply(perspective(0.9, 1.5, 0.5, 3500, [0.2, -0.3]), view);
    multiply(m, invert(m)).forEach((x, i) => expect(x).toBeCloseTo(IDENTITY[i], 3));
  });

  it("puts what the camera looks at in the centre, or where the shift says", () => {
    const at = (shift: [number, number]) => project(multiply(perspective(0.9, 1.5, 0.5, 3500, shift), view), [0, 1, 0]);
    expect(at([0, 0]).x).toBeCloseTo(0);
    expect(at([0, 0]).y).toBeCloseTo(0);
    expect(at([0.25, 0.5]).x).toBeCloseTo(0.25);
    expect(at([0.25, 0.5]).y).toBeCloseTo(0.5);
    expect(at([0, 0]).ahead).toBeGreaterThan(0);
  });
});
