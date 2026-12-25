import { GroupInvitePage, inviteMetadata } from "@/modes/GroupInvitePage";

export function generateMetadata({ params }: PageProps<"/en/group/[code]">) {
  return inviteMetadata("en", params);
}

export default function Page({ params }: PageProps<"/en/group/[code]">) {
  return <GroupInvitePage locale="en" params={params} />;
}
