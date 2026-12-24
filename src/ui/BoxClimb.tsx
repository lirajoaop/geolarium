import type { Content } from "@/content";
import type { BoxStep } from "@/engine/events";
import { MASTERED_BOX } from "@/engine/leitner";

/** Box colours, as the atlas paints them; box 5 shows as mastered. */
const BOX_COLOR: Record<number, string> = {
  1: "var(--atlas-learning)",
  2: "var(--atlas-1)",
  3: "var(--atlas-2)",
  4: "var(--atlas-4)",
};

/**
 * A card that moved up a box: one pip per box up to mastered, the pips it
 * has just reached filling in one after another. Renders nothing otherwise.
 */
export function BoxClimb({ step, t }: { step: BoxStep | null; t: Content["climb"] }) {
  if (!step || step.to <= step.from) return null;
  const reached = Math.min(step.to, MASTERED_BOX);
  // Box 4 to 5 has no new pip, so the last one pulses again.
  const firstNew = Math.min(step.from, MASTERED_BOX - 1) + 1;
  return (
    <p className="mt-3 flex items-center gap-3 font-semibold">
      <span className="flex gap-1" aria-hidden="true">
        {Array.from({ length: MASTERED_BOX }, (_, i) => {
          const box = i + 1;
          const filled = box <= reached;
          const isNew = filled && box >= firstNew;
          return (
            <span key={box} className="relative h-3 w-6 overflow-hidden rounded-full border-2 border-line-strong">
              {filled && (
                <span
                  className={`absolute inset-0 origin-left ${isNew ? "animate-box-fill" : ""}`}
                  style={{ background: BOX_COLOR[box], animationDelay: isNew ? `${(box - firstNew) * 180 + 200}ms` : undefined }}
                />
              )}
            </span>
          );
        })}
      </span>
      <span className={step.to >= MASTERED_BOX ? "text-verdete" : ""}>{t.label(step.from, step.to)}</span>
    </p>
  );
}
