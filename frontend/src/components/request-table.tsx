import { ArrowRight, CalendarClock } from "lucide-react";
import { getHandoff, getNextStep, isClosed, isRiskRequest, todayKey } from "../lib/workflow-rules";
import type { AppStateData, RequestRecord } from "../types/demand";
import { EmptyState, PriorityTag, StatusBadge, UserAvatar } from "./ui-badges";

interface RequestTableProps {
  rows: RequestRecord[];
  data: AppStateData;
  onSelect: (id: string, tab?: string) => void;
  onQuickCommand: (id: string, cmd: string, item?: number) => void;
}

export function RequestTable({
  rows,
  data,
  onSelect,
  onQuickCommand,
}: RequestTableProps) {
  if (!rows.length) {
    return (
      <EmptyState
        title="没有匹配的需求"
        desc="尝试调整筛选条件、清空搜索关键词, 或切换至「全部可见」。"
      />
    );
  }

  const today = todayKey();

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left border-collapse">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            <th className="py-2.5 pl-4 pr-3 w-[34%]">需求与项目</th>
            <th className="py-2.5 px-3 w-[11%]">状态</th>
            <th className="py-2.5 px-3 w-[9%]">优先级</th>
            <th className="py-2.5 px-3 w-[22%]">当前轮到谁</th>
            <th className="py-2.5 px-3 w-[12%]">承诺交付日</th>
            <th className="py-2.5 pl-3 pr-4 w-[12%] text-right">操作</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 text-sm">
          {rows.map((r) => {
            const proj = data.projects.find((p) => p.id === r.project);
            const owner = data.users.find((u) => u.id === r.owner);
            const flow = getHandoff(r, data.users, data.projects);
            const step = getNextStep(r, data.me);
            const isActionable = Boolean(step.cmd || step.tab === "tasks");
            const actionType = step.cmd && !step.inspect ? "command" : "detail";
            const overdue = !isClosed(r) && !!r.due && r.due < today;
            const delayed = isRiskRequest(r) && !overdue;

            return (
              <tr
                key={r.id}
                onClick={() => onSelect(r.id, step.tab || "summary")}
                className="group hover:bg-slate-50/90 transition-colors cursor-pointer"
              >
                <td className="py-3 pl-4 pr-3 align-middle">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="min-w-0 flex-1">
                      <a
                        href={`#req/${r.id}`}
                        data-act="detail"
                        data-id={r.id}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          onSelect(r.id, "summary");
                        }}
                        className="text-[13.5px] font-semibold text-slate-900 group-hover:text-indigo-600 transition-colors line-clamp-1"
                      >
                        {r.title}
                      </a>
                      <div className="flex items-center gap-1.5 mt-1 text-xs text-slate-500">
                        <span className="font-mono text-[11px] text-slate-400">{r.id}</span>
                        <span className="text-slate-300">·</span>
                        <span className="truncate">{proj?.name || r.project}</span>
                        {owner && (
                          <>
                            <span className="text-slate-300">·</span>
                            <span className="inline-flex items-center gap-1 text-slate-500">
                              <UserAvatar user={owner} size="sm" />
                              {owner.name}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </td>

                <td className="py-3 px-3 align-middle">
                  <StatusBadge status={r.status} />
                </td>

                <td className="py-3 px-3 align-middle">
                  <PriorityTag priority={r.priority} />
                </td>

                <td className="py-3 px-3 align-middle">
                  <div className="text-xs font-medium text-slate-800" data-handoff-actor>
                    {flow.actor}
                  </div>
                  <div
                    className="text-[11px] text-slate-500 mt-0.5 line-clamp-1"
                    data-handoff-instruction
                  >
                    {flow.instruction}
                  </div>
                </td>

                <td className="py-3 px-3 align-middle tabular-nums">
                  <div className="text-xs text-slate-700 font-medium">
                    {r.due || <span className="text-slate-400 font-normal">待排期</span>}
                  </div>
                  {(overdue || delayed) && (
                    <div className="inline-flex items-center gap-1 text-[11px] text-rose-600 font-medium mt-0.5">
                      <CalendarClock className="h-3 w-3" />
                      {overdue ? "已逾期" : `预计 ${r.forecastDue}`}
                    </div>
                  )}
                </td>

                <td
                  className="py-3 pl-3 pr-4 align-middle text-right"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    data-cmd={actionType === "command" ? step.cmd : undefined}
                    data-id={r.id}
                    onClick={() => {
                      if (actionType === "command" && step.cmd) {
                        onQuickCommand(r.id, step.cmd, step.item);
                      } else {
                        onSelect(r.id, step.tab || "summary");
                      }
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer whitespace-nowrap ${
                      isActionable
                        ? "bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
                        : "text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                    }`}
                  >
                    {step.label}
                    <ArrowRight className="h-3 w-3" />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
