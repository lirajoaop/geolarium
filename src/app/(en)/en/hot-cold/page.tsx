import { CONTENT } from "@/content";
import HotCold from "@/modes/HotCold";
import { ModePage } from "@/modes/ModePage";
import { localeMetadata } from "@/ui/RootDocument";

export const metadata = localeMetadata("en", CONTENT.en.modes.hotcold.name, "hotcold");

export default function Page() {
  return (
    <ModePage locale="en" mode="hotcold">
      <HotCold locale="en" />
    </ModePage>
  );
}
