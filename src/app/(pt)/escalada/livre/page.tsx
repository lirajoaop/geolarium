import { CONTENT } from "@/content";
import { PathPage } from "@/modes/PathPage";
import { localeMetadata } from "@/ui/RootDocument";

export const metadata = localeMetadata("pt", CONTENT.pt.path.free.name, "pathFree");

export default function Page() {
  return <PathPage locale="pt" page="pathFree" />;
}
