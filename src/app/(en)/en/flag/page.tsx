import { CONTENT } from "@/content";
import Flag from "@/modes/Flag";
import { ModePage } from "@/modes/ModePage";
import { localeMetadata } from "@/ui/RootDocument";

export const metadata = localeMetadata("en", CONTENT.en.modes.flag.name, "flag");

export default function Page() {
  return (
    <ModePage locale="en" mode="flag">
      <Flag locale="en" />
    </ModePage>
  );
}
