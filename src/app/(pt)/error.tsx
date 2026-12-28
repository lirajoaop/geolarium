"use client";

import { Crash } from "@/ui/Crash";

export default function PageError({ retry }: { error: unknown; retry: () => void }) {
  return <Crash locale="pt" retry={retry} />;
}
