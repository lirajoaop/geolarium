import type { Content } from "@/content";
import { splitShared, type SharedResult } from "@/engine/result-code";

/** The outcome line of a shared result, shown on the page, in its metadata and in its preview image. */
export function sharedHeadline(t: Content["shared"], result: SharedResult): string {
  const { outcome, overtime } = splitShared(result);
  if (outcome === "gaveUp") return t.lost(result.levels.length);
  return outcome === "overtime" ? t.overtime(result.levels.length, overtime.length) : t.won(result.levels.length);
}
