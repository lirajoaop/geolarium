import { METER_TRACK } from "./styles";

/** A bar filled by how far a count has gone. With a label it is announced; without one it is only drawn. */
export function Meter({ have, need, label, className = "h-3" }: { have: number; need: number; label?: string; className?: string }) {
  return (
    <span
      className={`block ${METER_TRACK} ${className}`}
      role={label ? "progressbar" : undefined}
      aria-label={label}
      aria-valuemin={label ? 0 : undefined}
      aria-valuemax={label ? need : undefined}
      aria-valuenow={label ? have : undefined}
      aria-hidden={label ? undefined : true}
    >
      <span
        className="block h-full animate-bar rounded-full bg-fill motion-reduce:animate-none"
        style={{ width: `${need ? (have / need) * 100 : 0}%` }}
      />
    </span>
  );
}
