import { SharedResultPage, sharedMetadata } from "@/modes/SharedResult";

export function generateMetadata({ params }: PageProps<"/r/[code]">) {
  return sharedMetadata("pt", params);
}

export default function Page({ params }: PageProps<"/r/[code]">) {
  return <SharedResultPage locale="pt" params={params} />;
}
