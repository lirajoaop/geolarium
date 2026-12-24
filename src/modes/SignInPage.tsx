import type { Locale } from "@/engine/types";
import { Shell } from "@/ui/Shell";
import SignIn from "./SignIn";

export function SignInPage({ locale }: { locale: Locale }) {
  return (
    <Shell locale={locale} page="signin">
      <SignIn locale={locale} />
    </Shell>
  );
}
