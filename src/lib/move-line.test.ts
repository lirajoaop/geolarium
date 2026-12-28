import { describe, expect, it, vi } from "vitest";
import { moveLine } from "./move-line";

const failed = (result: string) => result === "offline";

describe("moveLine", () => {
  it("runs each move after the one before it is answered", async () => {
    const line = moveLine<string>();
    const first = Promise.withResolvers<string>();
    const second = vi.fn(async () => "two");
    const results = [line(() => first.promise, failed), line(second, failed)];
    await Promise.resolve();
    expect(second).not.toHaveBeenCalled();
    first.resolve("one");
    expect(await Promise.all(results)).toEqual(["one", "two"]);
  });

  it("gives the moves waiting behind a failure the same result, and runs those made later", async () => {
    const line = moveLine<string>();
    const waiting = vi.fn(async () => "two");
    const results = [line(async () => "offline", failed), line(waiting, failed)];
    expect(await Promise.all(results)).toEqual(["offline", "offline"]);
    expect(waiting).not.toHaveBeenCalled();
    expect(await line(async () => "three", failed)).toBe("three");
  });

  it("goes on after a move that throws", async () => {
    const line = moveLine<string>();
    await expect(line(() => Promise.reject(new Error("broken")), failed)).rejects.toThrow("broken");
    expect(await line(async () => "next", failed)).toBe("next");
  });
});
