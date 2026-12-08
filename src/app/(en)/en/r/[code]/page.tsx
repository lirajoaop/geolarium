import { SharedResultPage, sharedMetadata } from "@/modes/SharedResult";

export function generateMetadata({ params }: PageProps<"/en/r/[code]">) {
  return sharedMetadata("en", params);
}

export default function Page({ params }: PageProps<"/en/r/[code]">) {
  return <SharedResultPage locale="en" params={params} />;
}
