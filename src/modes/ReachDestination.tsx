"use client";

import { useEffect } from "react";
import type { DailyMode } from "@/engine/types";
import { useAccount } from "@/lib/account";
import { reachDestination } from "@/lib/after-sign-in";

/** On a daily page, forgets it as a place to come back to once the player is there signed in. Draws nothing. */
export function ReachDestination({ place }: { place: DailyMode }) {
  const { status } = useAccount();
  useEffect(() => {
    if (status === "signed-in") reachDestination(place);
  }, [status, place]);
  return null;
}
