import distances from "@/data/distances.json";
import { createDistanceLookup } from "@/engine/distance";

/** Border-to-border distance between two countries. Apart from the rest of the game data, for the pages that show none. */
export const km = createDistanceLookup(distances);
