import { CONTENT } from "@/content";
import { PersonalPage } from "@/modes/PersonalPage";
import Profile from "@/modes/Profile";
import { localeMetadata } from "@/ui/RootDocument";

export const metadata = localeMetadata("en", CONTENT.en.profile.name, "profile");

export default function Page() {
  return (
    <PersonalPage locale="en" page="profile">
      <Profile locale="en" />
    </PersonalPage>
  );
}
