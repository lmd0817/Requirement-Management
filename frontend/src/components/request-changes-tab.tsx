import { COMMAND_LABELS } from "../lib/workflow-rules";
import type { AppStateData, RequestRecord } from "../types/demand";
import { EmptyState, StatusBadge } from "./ui-badges";

export function RequestChangesTab({
  request: r,
  data,
  lockedChange,
  onOpenCommand,
}: {
  request: RequestRecord;
  data: AppStateData;
  lockedChange: boolean;
  onOpenCommand: (id: string, cmd: string, item?: number) => void;
}) {
  const userName = (id?: string, fallback = "未记录") =>
    data.users.find((u) => u.id === id)?.name || fallback;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-900">范围与日期变更</h3>
        {!lockedChange && r.actions.includes("request_change") && (
          <button
            type="button"
            onClick={() => onOpenCommand(r.id, "request_change")}
            className="px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-medium cursor-pointer"
          >
            申请变更
          </button>
        )}
      </div>

      {r.changes.length ? (
        <div className="space-y-3">
          {[...r.changes].reverse().map((x) => {
            const cmd = x.status === "待评估" ? "impact" : x.status === "待决策" ? "decide" : "";
            return (
              <article key={x.id} className="rounded-xl border border-slate-200 p-4 space-y-3 bg-white">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono text-slate-400">
                    CR-{String(x.id).padStart(2, "0")} · {userName(x.author)} 提出
                  </span>
                  <StatusBadge status={x.status} />
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">{x.proposal}</h4>
                  <p className="text-xs text-slate-500 mt-1">{x.reason}</p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs bg-slate-50 p-3 rounded-lg border border-slate-100">
                  <div>
                    <span className="font-semibold text-slate-500">申请时约定</span>
                    <p className="text-slate-700 mt-1">{x.before?.acceptance || "未记录"}</p>
                    <p className="text-slate-400 mt-1 tabular-nums">
                      交付日: {x.before?.due || "未承诺"}
                    </p>
                  </div>
                  <div className="sm:border-l sm:border-slate-200 sm:pl-3">
                    <span className="font-semibold text-indigo-600">
                      {x.status === "本期增加" ? "决定后约定" : "拟调整为"}
                    </span>
                    <p className="text-slate-800 mt-1">
                      {(x.status === "本期增加" && x.after?.acceptance) || x.acceptance}
                    </p>
                    <p className="text-slate-500 mt-1 tabular-nums">
                      交付日: {(x.status === "本期增加" && x.after?.due) || x.due || "待评估"}
                    </p>
                  </div>
                </div>
                {x.impact && (
                  <p className="text-xs text-slate-600">
                    <strong className="text-slate-800">开发评估:</strong> {x.impact}
                  </p>
                )}
                {x.decisionNote && (
                  <p className="text-xs text-slate-600">
                    <strong className="text-slate-800">决策依据:</strong> {x.decisionNote}
                  </p>
                )}
                {cmd && r.actions.includes(cmd) && (
                  <div className="pt-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => onOpenCommand(r.id, cmd, x.id)}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium cursor-pointer"
                    >
                      {COMMAND_LABELS[cmd]}
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <EmptyState title="暂无变更记录" desc="排期或开发中如需调整范围, 可在此提交申请" />
      )}
    </div>
  );
}
