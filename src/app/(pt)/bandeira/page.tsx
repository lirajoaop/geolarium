import { CONTENT } from "@/content";
import Flag from "@/modes/Flag";
import { ModePage } from "@/modes/ModePage";
import { localeMetadata } from "@/ui/RootDocument";

export const metadata = localeMetadata("pt", CONTENT.pt.modes.flag.name, "flag");

export default function Page() {
  return (
    <ModePage locale="pt" mode="flag">
      <Flag locale="pt" />
    </ModePage>
  );
}
