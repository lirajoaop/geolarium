"use client";

import { useEffect } from "react";
import { resumeAccount } from "@/lib/account";
import { resumeClimbs } from "@/lib/climb-server";

/** Resumes syncing on every page when this browser is signed in. Draws nothing. */
export function SyncAgent() {
  useEffect(() => {
    resumeAccount();
    resumeClimbs();
  }, []);
  return null;
}
