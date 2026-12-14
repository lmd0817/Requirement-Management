import { ArrowRight, CalendarClock } from "lucide-react";
import { getHandoff, getNextStep, isClosed, isRiskRequest, todayKey } from "../lib/workflow-rules";
import type { AppStateData, RequestRecord } from "../types/demand";
import { EmptyState, PriorityTag, StatusBadge, UserAvatar } from "./ui-badges";

interface KanbanBoardProps {
  rows: RequestRecord[];
  data: AppStateData;
  onSelect: (id: string, tab?: string) => void;
  onQuickCommand: (id: string, cmd: string, item?: number) => void;
}

const COLUMNS = [
  {
    key: "intake",
    title: "待接单 / 待补充",
    dot: "bg-slate-400",
    statuses: ["已提交", "待补充"],
  },
  {
    key: "assess",
    title: "评估与待排期",
    dot: "bg-indigo-500",
    statuses: ["评估中"],
  },
  {
    key: "build",
    title: "已排期 / 开发中",
    dot: "bg-blue-500",
    statuses: ["已排期", "开发中"],
  },
  {
    key: "accept",
    title: "待业务验收",
    dot: "bg-orange-500",
    statuses: ["待验收"],
  },
  {
    key: "ended",
    title: "已完成 / 暂缓",
    dot: "bg-emerald-500",
    statuses: ["已完成", "暂缓", "未采纳"],
  },
];

export function KanbanBoard({
  rows,
  data,
  onSelect,
  onQuickCommand,
}: KanbanBoardProps) {
  if (!rows.length) {
    return (
      <div className="bg-white rounded-xl border border-slate-200">
        <EmptyState title="没有匹配的需求" desc="调整筛选条件后查看各阶段卡片分布" />
      </div>
    );
  }

  const today = todayKey();

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3.5 items-start">
      {COLUMNS.map((col) => {
        const items = rows.filter((r) => col.statuses.includes(r.status));
        return (
          <section
            key={col.key}
            className="bg-slate-100/70 border border-slate-200/80 rounded-xl p-2.5 flex flex-col max-h-[72vh]"
          >
            <header className="flex items-center justify-between px-1.5 pb-2.5 pt-0.5">
              <div className="flex items-center gap-2">
                <span className={`h-2 w-2 rounded-full ${col.dot}`} />
                <h3 className="text-xs font-semibold text-slate-700">{col.title}</h3>
              </div>
              <span className="px-1.5 py-0.5 text-[11px] font-mono font-semibold text-slate-500 bg-white border border-slate-200 rounded-md">
                {items.length}
              </span>
            </header>

            <div className="space-y-2 overflow-y-auto pr-0.5">
              {items.length ? (
                items.map((r) => {
                  const proj = data.projects.find((p) => p.id === r.project);
                  const owner = data.users.find((u) => u.id === r.owner);
                  const step = getNextStep(r, data.me);
                  const flow = getHandoff(r, data.users, data.projects);
                  const isActionable = Boolean(step.cmd || step.tab === "tasks");
                  const actionType = step.cmd && !step.inspect ? "command" : "detail";
                  const risk = isRiskRequest(r);
                  const overdue = !isClosed(r) && !!r.due && r.due < today;

                  return (
                    <article
                      key={r.id}
                      onClick={() => onSelect(r.id, step.tab || "summary")}
                      className="bg-white border border-slate-200/90 hover:border-indigo-300 rounded-xl p-3 shadow-2xs transition cursor-pointer group"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-mono text-slate-400">{r.id}</span>
                        <PriorityTag priority={r.priority} />
                      </div>

                      <h4 className="text-[13px] font-semibold text-slate-900 group-hover:text-indigo-600 mt-1.5 line-clamp-2 leading-snug">
                        {r.title}
                      </h4>

                      <div className="flex flex-wrap items-center gap-1.5 mt-2">
                        <StatusBadge status={r.status} />
                        <span className="text-[11px] text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                          {proj?.name}
                        </span>
                      </div>

                      {(r.due || risk) && (
                        <div className="mt-2.5 flex items-center gap-1.5 text-[11px] tabular-nums">
                          <CalendarClock
                            className={`h-3.5 w-3.5 ${risk ? "text-rose-500" : "text-slate-400"}`}
                          />
                          <span className={risk ? "text-rose-600 font-medium" : "text-slate-500"}>
                            {overdue ? `已逾期 (${r.due})` : r.due || "未排期"}
                            {!overdue && risk && r.forecastDue ? ` · 预计 ${r.forecastDue}` : ""}
                          </span>
                        </div>
                      )}

                      <div
                        className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <UserAvatar user={owner} size="sm" />
                          <span className="text-[11px] text-slate-500 truncate">
                            {flow.actor}
                          </span>
                        </div>

                        {isActionable && (
                          <button
                            type="button"
                            onClick={() => {
                              if (actionType === "command" && step.cmd) {
                                onQuickCommand(r.id, step.cmd, step.item);
                              } else {
                                onSelect(r.id, step.tab || "summary");
                              }
                            }}
                            className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-medium cursor-pointer shrink-0"
                          >
                            {step.label}
                            <ArrowRight className="h-2.5 w-2.5" />
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })
              ) : (
                <div className="py-8 text-center text-[11px] text-slate-400">暂无需求</div>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
