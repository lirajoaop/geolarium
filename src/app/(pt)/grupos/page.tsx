import { CONTENT } from "@/content";
import Groups from "@/modes/Groups";
import { PersonalPage } from "@/modes/PersonalPage";
import { localeMetadata } from "@/ui/RootDocument";

export const metadata = localeMetadata("pt", CONTENT.pt.groups.name, "groups");

export default function Page() {
  return (
    <PersonalPage locale="pt" page="groups">
      <Groups locale="pt" />
    </PersonalPage>
  );
}
