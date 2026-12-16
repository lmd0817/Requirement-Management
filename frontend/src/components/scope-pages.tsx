import { useState } from "react";
import { Download, FolderKanban, Search } from "lucide-react";
import { computeBaselineDelta, isBaselineCandidate } from "../lib/role-queues";
import { COMMAND_LABELS, exportChangesCsv, exportRequestsCsv } from "../lib/workflow-rules";
import type { AppStateData, RequestRecord } from "../types/demand";
import { RequestTable } from "./request-table";
import { EmptyState, StatusBadge } from "./ui-badges";
import { WorkStatus } from "./work-status";

export function ProjectScopePage({
  data,
  selectedProject,
  onSelectProject,
  onSelectRequest,
  onQuickCommand,
  onOpenBaselines,
}: {
  data: AppStateData;
  selectedProject: string;
  onSelectProject: (pid: string) => void;
  onSelectRequest: (id: string, tab?: string) => void;
  onQuickCommand: (id: string, cmd: string, item?: number) => void;
  onOpenBaselines: (pid: string) => void;
}) {
  const [scopeTab, setScopeTab] = useState("scope");
  const [query, setQuery] = useState("");
  const projects = data.projects.filter((p) => p.effectiveManager === data.me && (!selectedProject || p.id === selectedProject));
  const rows = data.requests.filter((r) => isBaselineCandidate(r) && projects.some((p) => p.id === r.project));

  const changedSet = new Set<string>();
  for (const p of data.projects) {
    const latest = data.baselines
      .filter((b) => b.project === p.id)
      .sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id))[0];
    if (!latest) continue;
    for (const d of computeBaselineDelta(latest, rows.filter((r) => r.project === p.id))) {
      changedSet.add(d.r.id);
    }
  }

  const tabs = [
    { key: "scope", label: "本期范围", match: (r: RequestRecord) => r.scope },
    { key: "dev", label: "开发中", match: (r: RequestRecord) => !r.presentation.ended && r.presentation.phase === 3 },
    { key: "wait", label: "业务验收", match: (r: RequestRecord) => !r.presentation.ended && r.presentation.phase === 4 },
    { key: "done", label: "已完成", match: (r: RequestRecord) => r.status === "已完成" },
    { key: "changed", label: "基线后有变更", match: (r: RequestRecord) => changedSet.has(r.id) },
  ];
  const currentTab = tabs.find((t) => t.key === scopeTab) || tabs[0];
  const q = query.trim().toLowerCase();
  const visibleRows = rows.filter(
    (r) =>
      currentTab.match(r) &&
      (!q || `${r.id} ${r.title} ${data.users.find((u) => u.id === r.owner)?.name || ""}`.toLowerCase().includes(q)),
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">项目范围</h1>
        <p className="text-xs sm:text-sm text-slate-500 mt-1">
          仅统计您负责的原有流程和负责人统筹单。直派和认领单由业务与开发自行确认。
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {projects.map((p) => {
          const all = rows.filter((r) => r.project === p.id);
          const scope = all.filter((r) => r.scope);
          const done = scope.filter((r) => r.status === "已完成").length;
          const pct = scope.length ? Math.round((done / scope.length) * 100) : 0;
          const leadUser = data.users.find((u) => u.id === p.effectiveManager);

          return (
            <article key={p.id} className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="h-9 w-9 rounded-lg bg-indigo-50 text-indigo-600 grid place-items-center">
                    <FolderKanban className="h-4 w-4" />
                  </span>
                  <span className="text-xs text-slate-500">{p.team} · {leadUser?.name}</span>
                </div>
                <h2 className="text-base font-bold text-slate-900 mt-3">{p.name}</h2>

                <div className="mt-4">
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="text-slate-500">本期交付进度</span>
                    <span className="font-semibold text-indigo-600 tabular-nums">{pct}%</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div style={{ width: `${pct}%` }} className="h-full bg-indigo-600 rounded-full transition-all" />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-slate-100 text-center">
                  <div>
                    <strong className="block text-base font-bold text-slate-900 tabular-nums">{all.length}</strong>
                    <span className="text-[11px] text-slate-400">全部需求</span>
                  </div>
                  <div>
                    <strong className="block text-base font-bold text-slate-900 tabular-nums">{scope.length}</strong>
                    <span className="text-[11px] text-slate-400">确认范围</span>
                  </div>
                  <div>
                    <strong className="block text-base font-bold text-emerald-600 tabular-nums">{done}</strong>
                    <span className="text-[11px] text-slate-400">范围内完成</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 mt-4 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => onSelectProject(p.id)}
                  className="flex-1 h-8 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                >
                  筛选此项目
                </button>
                <button
                  type="button"
                  onClick={() => onOpenBaselines(p.id)}
                  className="h-8 px-3 rounded-lg text-xs font-medium text-indigo-600 hover:bg-indigo-50 cursor-pointer"
                >
                  看基线
                </button>
              </div>
            </article>
          );
        })}
      </div>

      <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-5 overflow-x-auto">
            {tabs.map((t) => {
              const count = rows.filter(t.match).length;
              const active = currentTab.key === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setScopeTab(t.key)}
                  className={`py-3 text-xs font-medium border-b-2 whitespace-nowrap cursor-pointer ${
                    active ? "border-indigo-600 text-indigo-600 font-semibold" : "border-transparent text-slate-500 hover:text-slate-800"
                  }`}
                >
                  {t.label} <span className="ml-1 font-mono text-[11px]">({count})</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 py-2">
            <div className="relative w-48">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索范围单据..."
                className="w-full h-8 pl-8 pr-2.5 rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white text-xs"
              />
            </div>
            <button
              type="button"
              onClick={() => exportRequestsCsv(visibleRows, data)}
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 text-slate-500" />导出 CSV
            </button>
          </div>
        </div>
        <RequestTable rows={visibleRows} data={data} onSelect={onSelectRequest} onQuickCommand={onQuickCommand} />
      </section>
    </div>
  );
}

export function ChangesPage({
  data,
  selectedProject,
  onSelectRequest,
  onQuickCommand,
}: {
  data: AppStateData;
  selectedProject: string;
  onSelectRequest: (id: string, tab?: string) => void;
  onQuickCommand: (id: string, cmd: string, item?: number) => void;
}) {
  const [filter, setFilter] = useState("");
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();

  const items = data.requests
    .filter((r) => !selectedProject || r.project === selectedProject)
    .flatMap((r) =>
      r.changes
        .filter((x) => (!filter || x.status === filter) && (!q || `${r.id} ${r.title} ${x.proposal} ${x.reason}`.toLowerCase().includes(q)))
        .map((x) => ({ r, x })),
    )
    .sort((a, b) => b.x.at.localeCompare(a.x.at));

  const userName = (id?: string, fallback = "未记录") =>
    data.users.find((u) => u.id === id)?.name || fallback;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">变更记录</h1>
        <p className="text-xs sm:text-sm text-slate-500 mt-1">查看变更申请、开发影响评估、业务意见与决定依据。</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-56">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索单号、标题或变更内容..."
              className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 bg-white text-xs"
            />
          </div>
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
          >
            <option value="">全部变更状态</option>
            {["待评估", "待业务确认", "待决策", "本期增加", "放到下期", "维持原约定", "已撤回", "已暂缓", "已取消"].map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => exportChangesCsv(items, data)}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-slate-500" />导出台账
          </button>
        </div>
      </div>

      {items.length ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {items.map(({ r, x }) => {
            const cmd = x.status === "待评估" ? "impact" : x.status === "待决策" ? "decide" :
              x.status === "待业务确认" ? "consent" : x.status === "放到下期" && !x.converted ? "convert" : "";
            return (
              <article key={`${r.id}-${x.id}`} className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col justify-between gap-4">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs text-slate-400">{r.id} / CR-{String(x.id).padStart(2, "0")} · {userName(x.author)}</span>
                    <StatusBadge status={x.status} />
                  </div>
                  <WorkStatus r={r} compact />
                  <h3 className="text-sm font-bold text-slate-900 break-words">{x.proposal}</h3>
                  <p className="text-xs text-slate-500">{x.reason}</p>
                  {x.impact && (
                    <p className="text-xs text-slate-700 bg-slate-50 p-2.5 rounded-lg">
                      <strong>开发评估 · {x.assessor && userName(x.assessor)}</strong> {x.impact}
                    </p>
                  )}
                  {x.consent && <p className="text-xs text-slate-700">业务意见 · {userName(x.consent.who)} · {x.consent.choice} · {x.consent.note}</p>}
                  {x.decisionNote && (
                    <p className="text-xs text-slate-700 bg-indigo-50/50 p-2.5 rounded-lg">
                      <strong>决定理由 · {x.decider && userName(x.decider)}</strong> {x.decisionNote}
                    </p>
                  )}
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectRequest(r.id, "changes")}
                    className="text-xs font-medium text-slate-600 hover:text-indigo-600 truncate cursor-pointer"
                  >
                    原单: {r.title}
                  </button>
                  {cmd && r.actions.includes(cmd) && (
                    <button
                      type="button"
                      onClick={() => onQuickCommand(r.id, cmd, x.id)}
                      className="shrink-0 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium cursor-pointer"
                    >
                      {COMMAND_LABELS[cmd]}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200">
          <EmptyState title="暂无符合条件的变更" />
        </div>
      )}
    </div>
  );
}
