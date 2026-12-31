import { CONTENT } from "@/content";
import { OffPathPage } from "@/modes/OffPathPage";
import { localeMetadata } from "@/ui/RootDocument";

export const metadata = localeMetadata("pt", CONTENT.pt.path.name, "path");

export default function Page() {
  return <OffPathPage locale="pt" />;
}
