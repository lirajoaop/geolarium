import { Lobby } from "@/modes/Lobby";
import { Shell } from "@/ui/Shell";

export default function Page() {
  return (
    <Shell locale="en" page="lobby">
      <Lobby locale="en" />
    </Shell>
  );
}
