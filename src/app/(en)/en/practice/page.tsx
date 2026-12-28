import { CONTENT } from "@/content";
import { PersonalPage } from "@/modes/PersonalPage";
import Practice from "@/modes/Practice";
import { localeMetadata } from "@/ui/RootDocument";

export const metadata = localeMetadata("en", CONTENT.en.practice.name, "practice");

export default function Page() {
  return (
    <PersonalPage locale="en" page="practice">
      <Practice locale="en" />
    </PersonalPage>
  );
}
