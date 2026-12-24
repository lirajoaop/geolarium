/** The sky behind every page: a clear day in the light theme, a starry night in the dark one. */
export function Sky() {
  return (
    <div aria-hidden="true" className="fixed inset-0 -z-20 bg-linear-to-b from-(--sky-top) via-(--sky-middle) via-55% to-(--sky-bottom)">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_24%,var(--sky-glow),transparent_46%)] md:bg-[radial-gradient(circle_at_72%_34%,var(--sky-glow),transparent_42%)]" />
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_18%_12%,var(--star)_0_1px,transparent_1.6px),radial-gradient(circle_at_70%_60%,var(--star)_0_0.7px,transparent_1.3px)] bg-size-[97px_89px,61px_73px] mask-[linear-gradient(#000,transparent_75%)]" />
    </div>
  );
}
