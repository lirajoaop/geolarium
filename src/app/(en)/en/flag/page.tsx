import { CONTENT } from "@/content";
import { ModePage } from "@/modes/ModePage";
import { localeMetadata } from "@/ui/RootDocument";

export const metadata = localeMetadata("en", CONTENT.en.modes.flag.name, "flag");

export default function Page() {
  return <ModePage locale="en" mode="flag" />;
}
