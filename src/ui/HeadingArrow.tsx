/** A small arrow turned to a compass bearing (0 = up, clockwise), drawn in the current text colour. */
export function HeadingArrow({ degrees, className = "" }: { degrees: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden="true"
      className={`inline-block size-[1.05em] flex-none fill-current ${className}`}
      style={{ transform: `rotate(${Math.round(degrees)}deg)` }}
    >
      <path d="M10 1.5L16.5 11H12.2V18.5H7.8V11H3.5Z" />
    </svg>
  );
}
