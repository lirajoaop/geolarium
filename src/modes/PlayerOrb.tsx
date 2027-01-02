"use client";

import { useMemo } from "react";
import { countryBoxes } from "@/engine/atlas";
import { MASTERED_BOX } from "@/engine/leitner";
import { Orb } from "@/globe/Orb";
import { countries } from "@/lib/game-data";
import { useStanding } from "@/lib/standing";
import { useProgress } from "@/lib/store";

/** The turning globe with what the player knows: mastered countries in green, started and discovered ones in yellow. */
export function PlayerOrb({ className }: { className?: string }) {
  const cards = useProgress()?.cards;
  const discovered = useStanding()?.discovered;
  const lands = useMemo(() => {
    const found = new Set(discovered);
    const known = new Set<string>();
    const learning = new Set<string>();
    for (const { id, numeric } of cards ? countries : []) {
      const boxes = Object.values(countryBoxes(cards!, id));
      if (boxes.every((box) => box === MASTERED_BOX)) known.add(numeric);
      else if (found.has(id) || boxes.some((box) => box > 0)) learning.add(numeric);
    }
    return { known, learning };
  }, [cards, discovered]);
  return <Orb known={lands.known} learning={lands.learning} className={className} />;
}
