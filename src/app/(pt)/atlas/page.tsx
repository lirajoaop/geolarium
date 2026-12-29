import { CONTENT } from "@/content";
import Atlas from "@/modes/Atlas";
import { PersonalPage } from "@/modes/PersonalPage";
import { localeMetadata } from "@/ui/RootDocument";

export const metadata = localeMetadata("pt", CONTENT.pt.atlas.name, "atlas");

export default function Page() {
  return (
    <PersonalPage locale="pt" page="atlas">
      <Atlas locale="pt" />
    </PersonalPage>
  );
}
