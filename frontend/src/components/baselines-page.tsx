import { useState } from "react";
import { ArrowRight, CheckCircle2, Layers, Plus } from "lucide-react";
import { computeBaselineDelta } from "../lib/role-queues";
import { formatDt, userHasRole } from "../lib/workflow-rules";
import type { AppStateData } from "../types/demand";
import { EmptyState, UserAvatar } from "./ui-badges";

export function BaselinesPage({
  data,
  selectedProject,
  onSelectRequest,
  onOpenCapture,
}: {
  data: AppStateData;
  selectedProject: string;
  onSelectRequest: (id: string, tab?: string) => void;
  onOpenCapture: () => void;
}) {
  const versions = data.baselines
    .filter((b) => !selectedProject || b.project === selectedProject)
    .sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id));

  const [selectedId, setSelectedId] = useState("");
  const [viewTab, setViewTab] = useState<"diff" | "snapshot">("diff");

  const active = versions.find((b) => b.id === selectedId) || versions[0];
  const canCapture = userHasRole(data.users.find((u) => u.id === data.me), "项目负责人")
    && data.projects.some((p) => p.effectiveManager === data.me && (!selectedProject || selectedProject === p.id));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">范围基线</h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            固化各期确认交付快照, 自动对比后续新增、移出或验收标准变更。
          </p>
        </div>
        {canCapture && (
          <button
            type="button"
            onClick={onOpenCapture}
            className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs cursor-pointer"
          >
            <Plus className="h-4 w-4" />确认本期范围
          </button>
        )}
      </div>

      {!active ? (
        <div className="bg-white rounded-xl border border-slate-200">
          <EmptyState title="当前筛选暂无基线记录" desc={canCapture ? "点击右上角「确认本期范围」保存首版快照" : "请选择您负责的项目，或联系管理员分配项目。"} />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <aside className="lg:col-span-4 bg-white rounded-xl border border-slate-200 p-3 space-y-1.5">
            <h2 className="px-2 py-1 text-xs font-semibold text-slate-500">历史版本 ({versions.length})</h2>
            {versions.map((b) => {
              const pName = data.projects.find((p) => p.id === b.project)?.name || b.project;
              const isCur = b.id === active.id;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setSelectedId(b.id)}
                  className={`w-full text-left p-3 rounded-xl border transition cursor-pointer ${
                    isCur ? "bg-indigo-50/70 border-indigo-300" : "bg-white border-transparent hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono font-semibold text-indigo-600">{b.id}</span>
                    <span className="text-slate-400 tabular-nums">{b.items.length} 条</span>
                  </div>
                  <div className="text-sm font-semibold text-slate-900 mt-1">{pName}</div>
                  <div className="text-xs text-slate-500 mt-0.5">{b.name}</div>
                </button>
              );
            })}
          </aside>

          <section className="lg:col-span-8 bg-white rounded-xl border border-slate-200 overflow-hidden">
            {(() => {
              const diffs = computeBaselineDelta(active, data.requests);
              const projName = data.projects.find((p) => p.id === active.project)?.name;
              const ownerUser = data.users.find((u) => u.id === active.owner);
              return (
                <>
                  <div className="p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <span className="h-10 w-10 rounded-xl bg-indigo-50 text-indigo-600 grid place-items-center">
                        <Layers className="h-5 w-5" />
                      </span>
                      <div>
                        <span className="text-xs font-mono text-slate-400">{active.id} · {projName}</span>
                        <h2 className="text-base font-bold text-slate-900">{active.name}</h2>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <UserAvatar user={ownerUser} size="sm" />
                      <span>{ownerUser?.name} 确认于 {formatDt(active.at)}</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-4 divide-x divide-slate-100 border-b border-slate-100 text-center py-3 bg-slate-50/50">
                    <div>
                      <span className="text-[11px] text-slate-500">原定范围</span>
                      <strong className="block text-lg font-bold text-slate-900 tabular-nums">{active.items.length}</strong>
                    </div>
                    <div>
                      <span className="text-[11px] text-emerald-600">新增</span>
                      <strong className="block text-lg font-bold text-emerald-600 tabular-nums">
                        {diffs.filter((d) => d.kind === "新增").length}
                      </strong>
                    </div>
                    <div>
                      <span className="text-[11px] text-rose-600">移出</span>
                      <strong className="block text-lg font-bold text-rose-600 tabular-nums">
                        {diffs.filter((d) => d.kind === "移出").length}
                      </strong>
                    </div>
                    <div>
                      <span className="text-[11px] text-amber-600">已调整</span>
                      <strong className="block text-lg font-bold text-amber-600 tabular-nums">
                        {diffs.filter((d) => d.kind === "已调整").length}
                      </strong>
                    </div>
                  </div>

                  <div className="px-5 border-b border-slate-200 flex gap-5">
                    <button
                      type="button"
                      onClick={() => setViewTab("diff")}
                      className={`py-3 text-xs font-medium border-b-2 cursor-pointer ${
                        viewTab === "diff" ? "border-indigo-600 text-indigo-600 font-semibold" : "border-transparent text-slate-500"
                      }`}
                    >
                      范围差异 ({diffs.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewTab("snapshot")}
                      className={`py-3 text-xs font-medium border-b-2 cursor-pointer ${
                        viewTab === "snapshot" ? "border-indigo-600 text-indigo-600 font-semibold" : "border-transparent text-slate-500"
                      }`}
                    >
                      原始快照 ({active.items.length})
                    </button>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {viewTab === "diff" ? (
                      diffs.length ? (
                        diffs.map((d) => (
                          <div key={d.r.id} className="p-4 space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                                    d.kind === "新增" ? "bg-emerald-50 text-emerald-700" : d.kind === "移出" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700"
                                  }`}
                                >
                                  {d.kind}
                                </span>
                                <span className="font-mono text-xs text-slate-400">{d.r.id}</span>
                                <h3 className="text-sm font-semibold text-slate-900">{d.r.title}</h3>
                              </div>
                              <button
                                type="button"
                                onClick={() => onSelectRequest(d.r.id, "history")}
                                className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline cursor-pointer"
                              >
                                查看依据<ArrowRight className="h-3 w-3" />
                              </button>
                            </div>
                            {d.before && d.after ? (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50 p-3 rounded-lg">
                                <div>
                                  <span className="text-slate-400">确认时</span>
                                  <p className="text-slate-700 mt-1">{d.before.acceptance}</p>
                                  <p className="text-slate-400 mt-1 tabular-nums">交付日: {d.before.due || "待定"}</p>
                                </div>
                                <div className="sm:border-l sm:border-slate-200 sm:pl-3">
                                  <span className="text-indigo-600 font-medium">当前约定</span>
                                  <p className="text-slate-900 mt-1">{d.after.acceptance}</p>
                                  <p className="text-indigo-600 mt-1 tabular-nums">交付日: {d.after.due || "待定"}</p>
                                </div>
                              </div>
                            ) : (
                              <p className="text-xs text-slate-600">{(d.before || d.after)?.acceptance}</p>
                            )}
                          </div>
                        ))
                      ) : (
                        <div className="py-12 text-center">
                          <CheckCircle2 className="h-8 w-8 text-emerald-500 mx-auto mb-2" />
                          <p className="text-sm font-semibold text-slate-800">当前范围与基线完全一致</p>
                        </div>
                      )
                    ) : (
                      active.items.map((item) => (
                        <div key={item.id} className="p-4 flex items-start justify-between gap-4">
                          <div>
                            <span className="font-mono text-xs text-slate-400">{item.id}</span>
                            <h3 className="text-sm font-semibold text-slate-900 mt-0.5">{item.title}</h3>
                            <p className="text-xs text-slate-600 mt-1">{item.acceptance}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => onSelectRequest(item.id)}
                            className="shrink-0 text-xs font-medium text-indigo-600 hover:underline cursor-pointer"
                          >
                            查看原单
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </>
              );
            })()}
          </section>
        </div>
      )}
    </div>
  );
}
