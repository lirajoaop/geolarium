import { describe, expect, it } from "vitest";
import { cartesian, delta, fromRotation, multiply, slerp, toRotation, type Rotation } from "./versor";

const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6));

describe("versor", () => {
  it("round-trips a rotation through a quaternion", () => {
    const r: Rotation = [40, -20, 10];
    close(toRotation(fromRotation(r)), r);
  });

  it("finds the rotation between two points", () => {
    const v0 = cartesian([0, 0]);
    const v1 = cartesian([90, 0]);
    const q = delta(v0, v1);
    close(toRotation(q), [90, 0, 0]);
  });

  it("composes with the identity unchanged", () => {
    const q = fromRotation([30, 15, 0]);
    close(multiply(q, [1, 0, 0, 0]), q);
  });

  it("interpolates from start to end", () => {
    const a = fromRotation([0, 0, 0]);
    const b = fromRotation([80, 0, 0]);
    close(slerp(a, b, 0), a);
    close(toRotation(slerp(a, b, 1)), [80, 0, 0]);
    close(toRotation(slerp(a, b, 0.5)), [40, 0, 0]);
  });
});
