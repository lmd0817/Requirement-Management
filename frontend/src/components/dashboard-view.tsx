import { useState } from "react";
import { Activity, CheckCircle2, ClipboardCheck, Layers } from "lucide-react";
import { todayKey } from "../lib/workflow-rules";
import type { AppStateData, RequestRecord } from "../types/demand";
import { RequestTable } from "./request-table";
import { PhaseBadge } from "./work-status";

interface DashboardViewProps {
  data: AppStateData;
  selectedProject: string;
  onSelectRequest: (id: string, tab?: string) => void;
  onQuickCommand: (id: string, cmd: string, item?: number) => void;
}

function getDateSeries(days: number): string[] {
  const base = new Date(todayKey() + "T12:00:00+08:00");
  return Array.from({ length: days }, (_, i) =>
    todayKey(new Date(base.getTime() - (days - 1 - i) * 86400000)),
  );
}

export function DashboardView({
  data,
  selectedProject,
  onSelectRequest,
  onQuickCommand,
}: DashboardViewProps) {
  const [days, setDays] = useState<7 | 30>(7);
  const [stage, setStage] = useState(-1);
  const [offset, setOffset] = useState(0);
  const rows: RequestRecord[] = data.requests.filter(
    (r) => (!selectedProject || r.project === selectedProject)
      && data.projects.some((p) => p.id === r.project && p.effectiveManager === data.me),
  );
  const group = (r: RequestRecord) => r.presentation.stopped ? 6 : r.presentation.phase;
  const groups = [...data.display.titles, "已终止"];
  const filtered = rows.filter((r) => stage < 0 || group(r) === stage)
    .sort((a, b) => b.updated.localeCompare(a.updated));
  const start = Math.min(offset, Math.max(0, Math.floor((filtered.length - 1) / 8) * 8));

  const series = getDateSeries(days);
  const createdCounts = series.map((d) => rows.filter((r) => r.created.startsWith(d)).length);
  const doneCounts = series.map(
    (d) =>
      rows.filter((r) => {
        const result = r.rounds?.at(-1)?.result;
        return result ? result.pass && result.at.startsWith(d)
          : r.status === "已完成" && r.events.some((e) => e.text.startsWith("验收通过") && e.at.startsWith(d));
      }).length,
  );
  const maxVal = Math.max(4, ...createdCounts, ...doneCounts);

  const kpis = [
    {
      label: "需求总量",
      value: rows.length,
      Icon: Layers,
      tone: "text-indigo-600 bg-indigo-50",
    },
    {
      label: "待开发 / 开发中",
      value: rows.filter((r) => [2, 3].includes(group(r))).length,
      Icon: Activity,
      tone: "text-blue-600 bg-blue-50",
    },
    {
      label: "业务验收阶段",
      value: rows.filter((r) => group(r) === 4).length,
      Icon: ClipboardCheck,
      tone: "text-amber-600 bg-amber-50",
    },
    {
      label: "已验收闭环",
      value: rows.filter((r) => r.status === "已完成").length,
      Icon: CheckCircle2,
      tone: "text-emerald-600 bg-emerald-50",
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">统计趋势</h1>
        <p className="text-xs sm:text-sm text-slate-500 mt-1">
          统计您当前负责的项目。每张单只计入一个阶段，终止的需求单独统计。
        </p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {kpis.map(({ label, value, Icon, tone }) => (
          <div
            key={label}
            className="bg-white rounded-xl border border-slate-200 p-4 flex items-center justify-between"
          >
            <div>
              <span className="text-xs font-medium text-slate-500">{label}</span>
              <div className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{value}</div>
            </div>
            <span className={`h-10 w-10 rounded-xl grid place-items-center ${tone}`}>
              <Icon className="h-5 w-5" />
            </span>
          </div>
        ))}
      </div>

      <section className="bg-white rounded-xl border border-slate-200 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">需求流转趋势</h2>
            <div className="flex items-center gap-4 mt-1 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-xs bg-indigo-200" />
                新增需求
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-xs bg-indigo-600" />
                验收完成
              </span>
            </div>
          </div>
          <div className="inline-flex p-0.5 rounded-lg bg-slate-100 border border-slate-200">
            {([7, 30] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${
                  days === d ? "bg-white text-slate-900 shadow-2xs" : "text-slate-500"
                }`}
              >
                近 {d} 天
              </button>
            ))}
          </div>
        </div>

        <div className="h-44 flex items-end gap-0.5 sm:gap-1.5 pt-4 border-b border-slate-100">
          {series.map((d, idx) => {
            const cPct = Math.round((createdCounts[idx] / maxVal) * 100);
            const dPct = Math.round((doneCounts[idx] / maxVal) * 100);
            return (
              <div
                key={d}
                title={`${d}: 新增 ${createdCounts[idx]} · 完成 ${doneCounts[idx]}`}
                className="min-w-0 flex-1 h-full flex flex-col justify-end items-center gap-1 group"
              >
                <div className="w-full flex items-end justify-center gap-0.5 h-36">
                  <div
                    style={{ height: `${cPct}%` }}
                    className="w-2.5 sm:w-3.5 rounded-t bg-indigo-200 group-hover:bg-indigo-300 transition-all"
                  />
                  <div
                    style={{ height: `${dPct}%` }}
                    className="w-2.5 sm:w-3.5 rounded-t bg-indigo-600 group-hover:bg-indigo-700 transition-all"
                  />
                </div>
                <span className="h-5 whitespace-nowrap text-[10px] text-slate-500 tabular-nums">
                  {days === 7 || idx % 5 === 1 ? d.slice(5) : ""}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100">
          <h2 className="text-sm font-semibold text-slate-900">阶段分布</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {["全部", ...groups].map((title, i) => (
              <button type="button" key={title} aria-pressed={stage === i - 1}
                onClick={() => { setStage(i - 1); setOffset(0); }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-medium tabular-nums hover:bg-slate-50 aria-pressed:border-indigo-600 aria-pressed:bg-indigo-50">
                {i > 0 && i <= 6 ? <PhaseBadge title={title} style={data.display.prefs.phases[i - 1]} /> : title}
                {i === 0 ? rows.length : rows.filter((r) => group(r) === i - 1).length}
              </button>
            ))}
          </div>
        </div>
        <RequestTable
          rows={filtered.slice(start, start + 8)}
          data={data}
          onSelect={onSelectRequest}
          onQuickCommand={onQuickCommand}
        />
        {filtered.length > 8 && <div className="flex items-center justify-end gap-3 p-3 text-xs">
          {start + 1}–{Math.min(start + 8, filtered.length)} / {filtered.length}
          <button type="button" className="disabled:opacity-40" disabled={!start} onClick={() => setOffset(start - 8)}>上一页</button>
          <button type="button" className="disabled:opacity-40" disabled={start + 8 >= filtered.length} onClick={() => setOffset(start + 8)}>下一页</button>
        </div>}
      </section>
    </div>
  );
}
