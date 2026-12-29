import { CONTENT } from "@/content";
import HotCold from "@/modes/HotCold";
import { ModePage } from "@/modes/ModePage";
import { localeMetadata } from "@/ui/RootDocument";

export const metadata = localeMetadata("pt", CONTENT.pt.modes.hotcold.name, "hotcold");

export default function Page() {
  return (
    <ModePage locale="pt" mode="hotcold">
      <HotCold locale="pt" />
    </ModePage>
  );
}
