/** The game's mascot, swaying in the air. The caller gives its size and place. */
export function Balloon({ className, ...place }: { className?: string; x?: number; y?: number; width?: number; height?: number }) {
  return (
    <svg viewBox="0 0 90 130" aria-hidden="true" overflow="visible" className={className} {...place}>
      <g className="origin-top animate-sway transform-fill motion-reduce:animate-none">
        <path d="M45 4C20 4 5 22 5 44c0 22 20 36 28 50h24c8-14 28-28 28-50C85 22 70 4 45 4Z" fill="#fffaf0" />
        <path d="M45 4C33 4 26 24 26 46c0 20 8 36 12 48h14c4-12 12-28 12-48C64 24 57 4 45 4Z" fill="#ff7a3d" />
        <path d="M45 4c-5 0-8 22-8 44 0 18 3 34 5 46h6c2-12 5-28 5-46 0-22-3-44-8-44Z" fill="#ffd046" />
        <path d="M45 4C20 4 5 22 5 44c0 22 20 36 28 50" fill="none" stroke="#0a4a4f" strokeOpacity="0.18" strokeWidth="3" />
        <path d="M45 88c5 7 5 12 0 17-5-5-5-10 0-17Z" fill="#ffb21f" className="origin-top animate-balloon-flicker transform-fill motion-reduce:animate-none" />
        <path d="M34 95l4 15M56 95l-4 15" stroke="#5b3a22" strokeWidth="1.6" />
        <rect x="35" y="109" width="20" height="15" rx="4" fill="#9a5d31" />
        <path d="M35 114h20" stroke="#6f3f1d" strokeWidth="2" />
      </g>
    </svg>
  );
}
