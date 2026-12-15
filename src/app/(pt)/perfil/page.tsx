import { CONTENT } from "@/content";
import { PersonalPage } from "@/modes/PersonalPage";
import { localeMetadata } from "@/ui/RootDocument";

export const metadata = localeMetadata("pt", CONTENT.pt.profile.name, "profile");

export default function Page() {
  return <PersonalPage locale="pt" page="profile" />;
}
