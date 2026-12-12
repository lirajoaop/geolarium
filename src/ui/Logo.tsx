/**
 * The Geolarium mark: a globe whose northern cap is already painted in
 * verdigris, the colour of a mastered country, as the atlas fills in.
 */
export function LogoMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <clipPath id="logo-globe">
        <circle cx="16" cy="16" r="13" />
      </clipPath>
      <circle cx="16" cy="16" r="13" fill="var(--ocean)" />
      <g clipPath="url(#logo-globe)">
        <path d="M2 11.5 C 9 8.5, 23 8.5, 30 11.5 L 30 0 L 2 0 Z" fill="var(--verdete)" />
        <ellipse cx="16" cy="16" rx="5.5" ry="13" fill="none" stroke="var(--ink)" strokeWidth="1.6" />
        <path d="M3 20.5 C 10 23.5, 22 23.5, 29 20.5" fill="none" stroke="var(--ink)" strokeWidth="1.6" />
      </g>
      <circle cx="16" cy="16" r="13" fill="none" stroke="var(--ink)" strokeWidth="2.2" />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-display text-[1.375rem] font-bold tracking-[-0.01em] ${className ?? ""}`}>
      <LogoMark size={28} />
      <span>geolarium</span>
    </span>
  );
}
