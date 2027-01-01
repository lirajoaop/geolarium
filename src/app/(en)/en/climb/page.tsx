import { CONTENT } from "@/content";
import { PathPage } from "@/modes/PathPage";
import { localeMetadata } from "@/ui/RootDocument";

export const metadata = localeMetadata("en", CONTENT.en.path.name, "path");

export default function Page() {
  return <PathPage locale="en" page="path" />;
}
