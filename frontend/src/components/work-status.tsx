import {
  ArrowLeftRight, Undo2, BadgeCheck, Ban, CalendarDays, CalendarClock,
  CheckCheck, CirclePause, ClipboardCheck, ClipboardList, FileQuestion, Hand,
  Handshake, Inbox, Package, PenLine, RotateCcw, SquareUser, UserCheck,
  UserRoundCog, UserRoundPlus, Users, type LucideIcon,
} from "lucide-react";
import type { PhaseStyle, RequestRecord } from "../types/demand";

const phaseIcons: Record<string, LucideIcon> = {
  inbox: Inbox, doc: ClipboardList, calendar: CalendarDays, box: Package, hand: Hand, done: BadgeCheck,
};

const actionIcons: Record<string, LucideIcon> = {
  待派单: UserRoundPlus, 待认领: Users, 待接单: UserCheck, 待重新指定: RotateCcw,
  评估中: PenLine, 待业务确认: Handshake, 待排期: CalendarClock, 已排期: CalendarDays,
  待验收: ClipboardCheck, 已退回: Undo2, 待补充: FileQuestion, 暂缓: CirclePause,
  待接手: ArrowLeftRight, 待恢复办理人: UserRoundCog,
  未采纳: Ban, 已撤销: RotateCcw, 已取消: Ban,
};

const tones: Record<string, string> = {
  slate: "bg-slate-100 text-slate-700", grey: "bg-zinc-100 text-zinc-700",
  blue: "bg-blue-50 text-blue-800", teal: "bg-teal-50 text-teal-800",
  purple: "bg-violet-50 text-violet-800", orange: "bg-orange-50 text-orange-800",
  green: "bg-emerald-50 text-emerald-800", red: "bg-rose-50 text-rose-800",
  amber: "bg-amber-50 text-amber-900",
};

export function modeLabel(mode?: string) {
  return ({ direct: "业务直派", pool: "团队认领", managed: "负责人统筹" } as Record<string, string>)[mode || ""] || "原有流程";
}

export function PhaseBadge({ style, title }: { style: PhaseStyle; title: string }) {
  const Icon = actionIcons[title] || phaseIcons[style.icon] || CheckCheck;
  return <span className={`inline-flex w-fit shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-xs font-semibold leading-4 ${tones[style.tone] || tones.slate}`}>
    <Icon size={14} aria-hidden />{title}
  </span>;
}

export function WorkStatus({ r, compact = false }: { r: RequestRecord; compact?: boolean }) {
  const view = r.presentation;
  const Icon = actionIcons[view.state] || phaseIcons[view.icon] || SquareUser;
  const secondary = view.label !== view.title;
  return <span data-stage={view.phase} data-state={view.state}
    className={`inline-flex max-w-full flex-wrap gap-1 align-middle ${compact ? "items-center gap-x-2" : "flex-col items-start"}`}>
    <PhaseBadge style={view} title={view.title} />
    {secondary && <span className={`inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium ${compact ? "" : "pl-1"} ${["已退回","待恢复办理人"].includes(view.state) ? "text-rose-700" : "text-slate-700"}`}
      title={view.state === view.label ? undefined : `原状态 · ${view.state}`}>
      <Icon size={13} aria-hidden />{view.label}
    </span>}
  </span>;
}

export function RiskFlags({ r }: { r: RequestRecord }) {
  const { flags } = r.presentation;
  if (!flags.length) return null;
  return <span className="inline-flex flex-wrap items-center gap-1" aria-label="风险与提醒">
    {flags.map(({ key, tone, label }) =>
      <span key={key} data-flag={key} className={`inline-flex whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold ${tones[tone] || tones.slate}`}>
        {label}
      </span>)}
  </span>;
}
