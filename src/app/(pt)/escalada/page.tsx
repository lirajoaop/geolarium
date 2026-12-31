import { CONTENT } from "@/content";
import { PathPage } from "@/modes/PathPage";
import { localeMetadata } from "@/ui/RootDocument";

export const metadata = localeMetadata("pt", CONTENT.pt.path.name, "path");

export default function Page() {
  return <PathPage locale="pt" page="path" />;
}
