import { CONTENT } from "@/content";
import FreePlay from "@/modes/FreePlay";
import { PersonalPage } from "@/modes/PersonalPage";
import { localeMetadata } from "@/ui/RootDocument";

export const metadata = localeMetadata("pt", CONTENT.pt.free.name, "free");

export default function Page() {
  return (
    <PersonalPage locale="pt" page="free">
      <FreePlay locale="pt" />
    </PersonalPage>
  );
}
