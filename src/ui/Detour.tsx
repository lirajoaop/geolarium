import type { ReactNode } from "react";
import { Wordmark } from "./Logo";
import { Sky } from "./Sky";
import { GLASS } from "./styles";

/** A page outside the game, such as an error: the sky, the logo and a panel. No menu, so nothing else can fail with it. */
export function Detour({ children }: { children: ReactNode }) {
  return (
    <>
      <Sky />
      <header className="mx-auto w-full max-w-[68rem] px-4 py-3">
        <Wordmark className="min-h-11" />
      </header>
      <main className="mx-auto w-full max-w-[36rem] flex-1 px-4 pt-6 pb-8">
        <div className={`${GLASS} p-6 md:p-8`}>{children}</div>
      </main>
    </>
  );
}

export const DETOUR_TITLE = "font-display text-[2rem] leading-[1.04] font-semibold tracking-[-0.035em] text-balance";
