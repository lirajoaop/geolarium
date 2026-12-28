import { CONTENT } from "@/content";
import { PersonalPage } from "@/modes/PersonalPage";
import Practice from "@/modes/Practice";
import { localeMetadata } from "@/ui/RootDocument";

export const metadata = localeMetadata("pt", CONTENT.pt.practice.name, "practice");

export default function Page() {
  return (
    <PersonalPage locale="pt" page="practice">
      <Practice locale="pt" />
    </PersonalPage>
  );
}
