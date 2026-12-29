import { CONTENT } from "@/content";
import Atlas from "@/modes/Atlas";
import { PersonalPage } from "@/modes/PersonalPage";
import { localeMetadata } from "@/ui/RootDocument";

export const metadata = localeMetadata("en", CONTENT.en.atlas.name, "atlas");

export default function Page() {
  return (
    <PersonalPage locale="en" page="atlas">
      <Atlas locale="en" />
    </PersonalPage>
  );
}
