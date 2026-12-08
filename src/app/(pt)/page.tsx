import { Lobby } from "@/modes/Lobby";
import { Shell } from "@/ui/Shell";

export default function Page() {
  return (
    <Shell locale="pt" page="lobby">
      <Lobby locale="pt" />
    </Shell>
  );
}
