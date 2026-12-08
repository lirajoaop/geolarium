import "../globals.css";
import { localeMetadata, RootDocument } from "@/ui/RootDocument";

export { viewport } from "@/ui/RootDocument";
export const metadata = localeMetadata("en");

export default function Layout({ children }: { children: React.ReactNode }) {
  return <RootDocument locale="en">{children}</RootDocument>;
}
