import { commandLabel, formatDt } from "../lib/workflow-rules";
import type { AppStateData, RequestRecord } from "../types/demand";
import { EmptyState, StatusBadge } from "./ui-badges";

export function RequestChangesTab({
  request: r,
  data,
  lockedChange,
  onOpenCommand,
  onSelectRequest,
}: {
  request: RequestRecord;
  data: AppStateData;
  lockedChange: boolean;
  onSelectRequest: (id: string) => void;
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
            const cmd = x.status === "待评估" ? "impact" : x.status === "待决策" ? "decide"
              : x.status === "待业务确认" ? "consent" : x.status === "放到下期" && !x.converted ? "convert" : "";
            const withdraw = !!cmd && cmd !== "convert" && r.actions.includes("withdraw") && x.author === data.me;
            return (
              <article key={x.id} className="rounded-xl border border-slate-200 p-4 space-y-3 bg-white">
                <div className="flex flex-wrap gap-2 items-center justify-between">
                  <span className="text-xs font-mono text-slate-400">
                    CR-{String(x.id).padStart(2, "0")} · {userName(x.author)} 提出 · {formatDt(x.at)}
                  </span>
                  <StatusBadge status={x.status} />
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">{x.proposal}</h4>
                  <p className="text-xs text-slate-500 mt-1 whitespace-pre-wrap">{x.reason}</p>
                  {x.review && <p className="text-xs text-amber-800">复核日 · {x.review}</p>}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs bg-slate-50 p-3 rounded-lg border border-slate-100">
                  <div>
                    <span className="font-semibold text-slate-500">申请时约定</span>
                    <p className="text-slate-700 mt-1">{x.before?.acceptance || "未记录"}</p>
                    <p className="text-slate-400 mt-1 tabular-nums">
                      交付日 · {x.before?.due || "未承诺"}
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
                      交付日 · {(x.status === "本期增加" && x.after?.due) || x.due || "待评估"}
                    </p>
                  </div>
                </div>
                {x.revisions?.map((rev, i) => <details key={i} className="text-xs text-slate-600 space-y-2">
                  <summary className="text-slate-700 font-medium cursor-pointer">第 {i + 1} 次复核 · {userName(rev.who)} · {formatDt(rev.at)}</summary>
                  <p>{rev.note}</p>
                  {rev.impact && <p>原评估 · {userName(rev.assessor)} · {rev.due} · {rev.impact}</p>}
                  {rev.consent && <p>原业务意见 · {userName(rev.consent.who)} · {rev.consent.choice} · {rev.consent.note}</p>}
                </details>)}
                {x.impact && (
                  <p className="text-xs text-slate-600">
                    <strong className="text-slate-800">开发评估 · {userName(x.assessor)} · {formatDt(x.assessed)}</strong><br />{x.impact}
                  </p>
                )}
                {x.pastReason && <p className="text-xs text-slate-600">历史补录 · {x.pastReason}</p>}
                {x.consent && <p className="text-xs text-slate-600">
                  <strong className="text-slate-800">业务意见 · {userName(x.consent.who)} · {formatDt(x.consent.at)}</strong><br />
                  {x.consent.choice} · {x.consent.note}
                </p>}
                {x.withdrawalNote && <p className="text-xs text-slate-600">申请人撤回 · {formatDt(x.withdrawn)} · {x.withdrawalNote}</p>}
                {x.decisionNote && (
                  <p className="text-xs text-slate-600">
                    <strong className="text-slate-800">变更决定 · {userName(x.decider)} · {formatDt(x.decided)}</strong><br />{x.decisionNote}
                  </p>
                )}
                {x.converted && (x.nextId
                  ? <button type="button" className="text-xs text-indigo-700 underline cursor-pointer" onClick={() => onSelectRequest(x.nextId!)}>查看下期需求 {x.nextId}</button>
                  : <p className="text-xs text-slate-600">已转为下期需求</p>)}
                {withdraw && <button type="button" data-cmd="withdraw" onClick={() => onOpenCommand(r.id, "withdraw", x.id)}
                  className="px-3 py-1.5 rounded-lg text-xs text-rose-700 border border-rose-200 cursor-pointer">撤回变更</button>}
                {cmd && r.actions.includes(cmd) && (
                  <div className="pt-1 flex justify-end">
                    <button
                      type="button"
                      data-cmd={cmd}
                      onClick={() => onOpenCommand(r.id, cmd, x.id)}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium cursor-pointer"
                    >
                      {commandLabel(cmd, r, data.me)}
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
