import { ArrowRight, Eye } from "lucide-react";
import { getHandoff, getNextStep } from "../lib/workflow-rules";
import type { AppStateData, RequestRecord } from "../types/demand";
import { EmptyState, PriorityTag } from "./ui-badges";
import { modeLabel, RiskFlags, WorkStatus } from "./work-status";
import "./board.css";

interface RequestTableProps {
  rows: RequestRecord[];
  data: AppStateData;
  onSelect: (id: string, tab?: string) => void;
  onQuickCommand: (id: string, cmd: string, item?: number) => void;
  onPreview?: (id: string) => void;
  activeId?: string;
}

export function TicketMeta({ r, data }: { r: RequestRecord; data: AppStateData }) {
  const { showProject, showPriority } = data.display.prefs;
  const project = data.projects.find(p => p.id === r.project);
  return (
    <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
      <code className="font-mono">{r.id}</code>
      {showPriority && <PriorityTag priority={r.priority} />}
      {showProject && (
        <span className="min-w-0 truncate" title={project?.name}>
          {project?.name || r.project} · {modeLabel(r.mode)}
        </span>
      )}
    </div>
  );
}

export function DeliveryDates({ r }: { r: RequestRecord }) {
  const verdict = r.rounds?.at(-1)?.result;
  if (r.presentation.ended) {
    return verdict?.pass && verdict.at ? <>验收 {verdict.at.slice(0, 10)}</> : <>已结束</>;
  }
  if (!r.due) return r.wanted ? <>期望 {r.wanted}</> : <>未排期</>;
  return (
    <>
      <span className="block">承诺 {r.due}</span>
      {r.forecastDue && r.forecastDue !== r.due && (
        <span className={r.forecastDue > r.due ? "block text-rose-700" : "block text-slate-500"}>
          预计 {r.forecastDue}
        </span>
      )}
    </>
  );
}

export function RequestTable({ rows, data, onSelect, onQuickCommand, onPreview, activeId }: RequestTableProps) {
  if (!rows.length) return <EmptyState title="没有匹配的需求" desc="请尝试调整筛选条件。" />;
  const { showProject, showDates } = data.display.prefs;

  return (
    <div className="board-table" role="region" aria-label="交付清单">
      <table className="w-full table-fixed border-collapse text-left">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50/80 text-xs text-slate-600">
            <th scope="col">{showProject ? "需求 / 所属项目" : "需求"}</th>
            <th scope="col" className="w-32">阶段 / 状态</th>
            <th scope="col" className="w-[16%]">经办人 / 下一步</th>
            {showDates && <th scope="col" className="w-34">交付时间</th>}
            <th scope="col" className="w-[15%]">风险及异常</th>
            <th scope="col" className="w-42 text-right">操作</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 text-xs">
          {rows.map(r => {
            const flow = getHandoff(r, data.users, data.projects);
            const step = getNextStep(r, data.me);
            const command = !step.inspect && step.cmd && r.actions.includes(step.cmd) ? step.cmd : undefined;
            const actionable = command || step.inspect || step.tab === "tasks";
            return (
              <tr key={r.id} data-row={r.id} data-active={r.id === activeId}
                onClick={() => onSelect(r.id, "summary")}
                className="group cursor-pointer transition-colors hover:bg-slate-50/90 data-[active=true]:bg-indigo-50/60">
                <td className="board-subject">
                  <a href={`#req/${r.id}`} data-act="detail" data-id={r.id}
                    onClick={e => {
                      e.preventDefault();
                      e.stopPropagation();
                      onSelect(r.id, "summary");
                    }}
                    title={r.title}
                    className="line-clamp-2 text-sm font-semibold text-slate-900 group-hover:text-indigo-700">
                    {r.title}
                  </a>
                  <TicketMeta r={r} data={data} />
                </td>
                <td><WorkStatus r={r} /></td>
                <td className="text-slate-700">
                  <div className="truncate font-medium" data-handoff-actor title={flow.actor}>{flow.actor}</div>
                  <div className="mt-1 text-[11px] text-slate-500" data-handoff-instruction>{flow.instruction}</div>
                </td>
                {showDates && (
                  <td className="text-[11px] text-slate-600 tabular-nums">
                    <DeliveryDates r={r} />
                  </td>
                )}
                <td className="board-risks">
                  {r.presentation.flags.length ? <RiskFlags r={r} /> : <span className="board-none text-slate-400">—</span>}
                </td>
                <td className="board-actions" onClick={e => e.stopPropagation()}>
                  <div className="flex flex-wrap items-center justify-end gap-1">
                    {onPreview && (
                      <button type="button" onClick={() => onPreview(r.id)} data-preview-id={r.id}
                        className="grid size-8 cursor-pointer place-items-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-indigo-700"
                        aria-label={`预览 ${r.id}`} title="快速预览">
                        <Eye className="size-4" />
                      </button>
                    )}
                    <button type="button" data-cmd={command} data-id={r.id}
                      onClick={() => command ? onQuickCommand(r.id, command, step.item) : onSelect(r.id, step.tab || "summary")}
                      className={`inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-md px-2 font-medium transition ${
                        actionable ? "bg-indigo-50 text-indigo-700 hover:bg-indigo-100" : "text-slate-600 hover:bg-slate-100"
                      }`}>
                      {step.label}<ArrowRight className="size-3" />
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
