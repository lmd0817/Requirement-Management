import { ChevronDown, ChevronRight } from "lucide-react";
import { getHandoff, getNextStep } from "../lib/workflow-rules";
import type { AppStateData, RequestRecord } from "../types/demand";
import { DeliveryDates, TicketMeta } from "./request-table";
import { PhaseBadge, RiskFlags, WorkStatus } from "./work-status";

interface KanbanProps {
  rows: RequestRecord[];
  data: AppStateData;
  activeId: string;
  expanded: string;
  setExpanded: (title: string) => void;
  onPreview: (id: string) => void;
  onDrill: (title: string) => void;
}

const perLane = 3;

export function KanbanBoard({ rows, data, activeId, expanded, setExpanded, onPreview, onDrill }: KanbanProps) {
  const groups = new Map<string, RequestRecord[]>();
  for (const row of rows) {
    const { title } = row.presentation;
    if (!groups.has(title)) groups.set(title, []);
    groups.get(title)!.push(row);
  }
  const stages = data.display.titles.filter(key => groups.has(key));
  const stopped = data.display.fixed.filter(key => groups.has(key) && !stages.includes(key));
  const columns = stages.length ? stages : stopped;
  return (
    <div data-board-lanes className="board-lanes bg-slate-50/80 p-3">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span aria-live="polite">共 {rows.length} 条 · 每栏最多 {perLane} 条</span>
        {!!stages.length && !!stopped.length && (
          <div className="flex flex-wrap items-center gap-2">
            {stopped.map(title => (
              <button type="button" key={title} onClick={() => onDrill(title)} data-closed={title}
                className="flex cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-slate-700 hover:border-indigo-300">
                {title} <b>{groups.get(title)!.length}</b> <ChevronRight className="size-3" />
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="board-columns grid items-start gap-3">
        {columns.map(title => {
          const group = groups.get(title)!;
          const selected = group.findIndex(r => r.id === activeId);
          const first = selected < perLane ? 0 : Math.min(selected, group.length - perLane);
          const open = expanded === title;
          return (
            <section key={title} data-lane={title} data-open={open}
              className="min-w-0 rounded-xl border border-slate-200 bg-slate-100/80 p-2">
              <header className="flex items-center justify-between gap-1">
                <button type="button" onClick={() => onDrill(title)}
                  aria-label={`查看${title}全部 ${group.length} 条`}
                  className="flex min-h-8 flex-1 cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700 hover:text-indigo-700">
                  <PhaseBadge title={title} style={group[0].presentation} />
                  <span className="tabular-nums">{group.length}</span>
                  <ChevronRight className="size-3.5" />
                </button>
                <button type="button" aria-expanded={open} aria-label={`展开或收起${title}`}
                  onClick={() => setExpanded(open ? "" : title)}
                  className="board-toggle grid size-8 cursor-pointer place-items-center rounded-lg border border-slate-200 bg-white">
                  <ChevronDown className={`size-4 ${open ? "rotate-180" : ""}`} />
                </button>
              </header>
              <div className="board-stack mt-2 space-y-2">
                {group.slice(first, first + perLane).map(r => {
                  const flow = getHandoff(r, data.users, data.projects);
                  const step = getNextStep(r, data.me);
                  return (
                    <button type="button" key={r.id} onClick={() => onPreview(r.id)} data-preview-id={r.id}
                      title={r.title} data-active={r.id === activeId}
                      className="group block w-full cursor-pointer rounded-lg border border-slate-200 bg-white p-3 text-left shadow-2xs transition hover:border-indigo-300 data-[active=true]:border-indigo-400">
                      <span className="line-clamp-2 text-[13px] font-semibold text-slate-900 group-hover:text-indigo-700">
                        {r.title}
                      </span>
                      <TicketMeta r={r} data={data} />
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <WorkStatus r={r} compact />
                        <RiskFlags r={r} />
                      </div>
                      {data.display.prefs.showDates && (
                        <div className="mt-2 text-[11px] text-slate-600 tabular-nums"><DeliveryDates r={r} /></div>
                      )}
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-1 border-t border-slate-100 pt-2 text-xs">
                        <span className="min-w-0 truncate font-medium text-slate-700" data-handoff-actor>{flow.actor}</span>
                        <span data-handoff-instruction
                          className={step.cmd || step.tab === "tasks" ? "text-indigo-700" : "text-slate-500"}>
                          {flow.instruction}
                        </span>
                      </div>
                    </button>
                  );
                })}
                <button type="button" onClick={() => onDrill(title)}
                  className="flex w-full cursor-pointer items-center justify-center gap-1 rounded-md py-2 text-xs font-medium text-slate-600 hover:bg-white hover:text-indigo-700">
                  查看全部 {group.length} 条 <ChevronRight className="size-3" />
                </button>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
