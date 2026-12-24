import { CONTENT } from "@/content";
import { SignInPage } from "@/modes/SignInPage";
import { localeMetadata } from "@/ui/RootDocument";

export const metadata = localeMetadata("en", CONTENT.en.account.name, "signin");

export default function Page() {
  return <SignInPage locale="en" />;
}
