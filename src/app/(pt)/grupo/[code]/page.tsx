import { GroupInvitePage, inviteMetadata } from "@/modes/GroupInvitePage";

export function generateMetadata({ params }: PageProps<"/grupo/[code]">) {
  return inviteMetadata("pt", params);
}

export default function Page({ params }: PageProps<"/grupo/[code]">) {
  return <GroupInvitePage locale="pt" params={params} />;
}
