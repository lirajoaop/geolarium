import { CONTENT } from "@/content";
import { PersonalPage } from "@/modes/PersonalPage";
import { localeMetadata } from "@/ui/RootDocument";

export const metadata = localeMetadata("en", CONTENT.en.groups.name, "groups");

export default function Page() {
  return <PersonalPage locale="en" page="groups" />;
}
