import { CONTENT } from "@/content";
import FreePlay from "@/modes/FreePlay";
import { PersonalPage } from "@/modes/PersonalPage";
import { localeMetadata } from "@/ui/RootDocument";

export const metadata = localeMetadata("en", CONTENT.en.free.name, "free");

export default function Page() {
  return (
    <PersonalPage locale="en" page="free">
      <FreePlay locale="en" />
    </PersonalPage>
  );
}
