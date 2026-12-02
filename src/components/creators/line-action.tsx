"use client";

import { ArrowRight, Check } from "lucide-react";
import { fmtDayLabel } from "@/lib/time";
import { useCreatorPanel } from "@/components/creators/creator-panel";
import { ACTION_HINT, type CreatorAction } from "@/lib/creators/status";
import type { DirLine } from "@/lib/creators/workflow/directory";
import { statsOf, type LineStats } from "@/lib/creators/action-messages";
import { cn } from "@/lib/utils";
import { ACTION_ICON } from "@/components/ui/icon-set";

const PASSIVE: CreatorAction[] = ["Keep", "Wait"];

/** The action of one product line. Clicking opens the creator panel on that action: message, then record what happened. */

export function LineAction({ username, line, all, period }: { username: string; line: DirLine; all: LineStats[]; period: string }) {
  const { open } = useCreatorPanel();
  const Icon = ACTION_ICON[line.action];
  if (PASSIVE.includes(line.action)) {
    return (
      <div>
        <span className="inline-flex h-7 items-center gap-1 rounded-lg border border-line px-2 text-[12.5px] font-medium text-ink-3">{Icon && <Icon className="size-3.5" />}{line.action}</span>
        <p className="mt-1 text-[12px] leading-snug text-ink-3">{ACTION_HINT[line.action]}</p>
      </div>
    );
  }
  return (
    <div>
      <button
        type="button"
        data-testid={`act-${username}-${line.pid ?? "none"}`}
        onClick={() => open(username, { action: line.action, status: line.status, product: line.noSample ? null : line.name, productId: line.pid, reason: line.reason, line: line.noSample ? null : statsOf(line), all, period })}
        title={`${ACTION_HINT[line.action]} – click to do it and record it`}
        className={cn("inline-flex h-7 items-center gap-1 rounded-lg border border-brand/25 bg-brand-soft px-2 text-[12.5px] font-semibold text-brand shadow-elev-1 transition-colors hover:bg-brand hover:text-white")}
      >
        {Icon && <Icon className="size-3.5" />}{line.action} <ArrowRight className="size-3.5" />
      </button>
      <p className="mt-1 text-[12px] leading-snug text-ink-3">{ACTION_HINT[line.action]}</p>
      {line.doneOn && <p className="mt-0.5 inline-flex items-center gap-1 text-[12px] font-medium text-good" data-testid="done-mark"><Check className="size-3" /> Done {fmtDayLabel(line.doneOn)}</p>}
    </div>
  );
}
