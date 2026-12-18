"use client";

import { useEffect } from "react";
import { resumeAccount } from "@/lib/account";

/** Resumes syncing on every page when this browser is signed in. Draws nothing. */
export function SyncAgent() {
  useEffect(() => {
    void resumeAccount();
  }, []);
  return null;
}
