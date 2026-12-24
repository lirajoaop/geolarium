import { CONTENT } from "@/content";
import { SignInPage } from "@/modes/SignInPage";
import { localeMetadata } from "@/ui/RootDocument";

export const metadata = localeMetadata("pt", CONTENT.pt.account.name, "signin");

export default function Page() {
  return <SignInPage locale="pt" />;
}
