import React from "react";
import { Inbox } from "lucide-react";
import { STATUS_TONE } from "../lib/workflow-rules";
import type { UserItem } from "../types/demand";

const AVATAR_COLOR: Record<string, string> = {
  indigo: "bg-indigo-100 text-indigo-700",
  cyan: "bg-cyan-100 text-cyan-700",
  rose: "bg-rose-100 text-rose-700",
  amber: "bg-amber-100 text-amber-700",
  purple: "bg-violet-100 text-violet-700",
  green: "bg-emerald-100 text-emerald-700",
};

export function StatusBadge({ status }: { status: string }) {
  const tone = STATUS_TONE[status] || STATUS_TONE["已提交"];
  return (
    <span
      className={`badge inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${tone.bg} ${tone.text} ${tone.border}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} />
      {status}
    </span>
  );
}

export function PriorityTag({ priority }: { priority: string }) {
  const level = priority === "高" ? 3 : priority === "低" ? 1 : 2;
  const barColor =
    level === 3 ? "bg-rose-500" : level === 2 ? "bg-indigo-500" : "bg-slate-400";
  const textColor =
    level === 3 ? "text-rose-600 font-medium" : level === 2 ? "text-slate-600" : "text-slate-400";

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs ${textColor}`}>
      <span className="inline-flex items-end gap-0.5 h-3" aria-hidden="true">
        <span className={`w-0.5 h-1 rounded-xs ${barColor}`} />
        <span className={`w-0.5 h-2 rounded-xs ${level >= 2 ? barColor : "bg-slate-200"}`} />
        <span className={`w-0.5 h-3 rounded-xs ${level === 3 ? barColor : "bg-slate-200"}`} />
      </span>
      {priority}
    </span>
  );
}

export function UserAvatar({
  user,
  size = "md",
}: {
  user?: UserItem;
  size?: "sm" | "md";
}) {
  if (!user) {
    return (
      <span
        className={`${size === "sm" ? "h-6 w-6 text-[11px]" : "h-8 w-8 text-xs"} inline-grid place-items-center rounded-full bg-slate-100 text-slate-400 font-medium shrink-0`}
      >
        待
      </span>
    );
  }
  const colorCls = AVATAR_COLOR[user.color] || "bg-slate-100 text-slate-700";
  const dim = size === "sm" ? "h-6 w-6 text-[11px]" : "h-8 w-8 text-xs";
  return (
    <span
      aria-hidden="true"
      className={`${dim} ${colorCls} inline-grid place-items-center rounded-full font-semibold shrink-0`}
    >
      {user.name.slice(-1)}
    </span>
  );
}

export function EmptyState({
  title,
  desc,
  action,
}: {
  title: string;
  desc?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
      <div className="h-10 w-10 rounded-xl bg-slate-100 text-slate-400 grid place-items-center mb-3">
        <Inbox className="h-5 w-5" />
      </div>
      <p className="text-sm font-semibold text-slate-700">{title}</p>
      {desc && <p className="text-xs text-slate-500 mt-1 max-w-sm">{desc}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
