"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Bell } from "lucide-react";
import { markAllAlertsSeen } from "@/app/actions/alerts";

/** The bell in the top bar. Clicking it opens System Alerts and clears the number on it. */
export function AlertBell({ unseen, worst }: { unseen: number; worst: "critical" | "warning" | "info" | null }) {
  const router = useRouter();
  const [cleared, setCleared] = useState(false);
  const count = cleared ? 0 : unseen;
  return (
    <button type="button" aria-label={count ? `${count} system alert${count === 1 ? "" : "s"}` : "System alerts"} data-testid="alert-bell"
      onClick={() => {
        setCleared(true);
        router.push("/settings?tab=alerts");
        markAllAlertsSeen().then(() => router.refresh()).catch(() => setCleared(false));
      }}
      className="relative flex size-8 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-ink/[0.05] hover:text-ink">
      <Bell strokeWidth={1.75} className="size-[17px]" />
      {count > 0 && <span data-testid="alert-bell-count" className={`absolute -top-0.5 -right-0.5 flex min-w-4 items-center justify-center rounded-full px-1 text-[10px] leading-4 font-semibold text-white ${worst === "critical" ? "bg-critical" : "bg-warn"}`}>{count > 9 ? "9+" : count}</span>}
    </button>
  );
}
