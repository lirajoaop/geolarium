/**
 * Copies the 4:3 flag SVGs of playable countries from flag-icons into
 * public/flags, where the game serves them. Runs before dev and build;
 * the output is not committed.
 */
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "node_modules", "flag-icons", "flags", "4x3");
const target = join(root, "public", "flags");
const countries: { iso2: string }[] = JSON.parse(readFileSync(join(root, "src", "data", "countries.json"), "utf8"));

mkdirSync(target, { recursive: true });
for (const { iso2 } of countries) copyFileSync(join(source, `${iso2}.svg`), join(target, `${iso2}.svg`));
console.log(`${countries.length} flags copied to public/flags`);
