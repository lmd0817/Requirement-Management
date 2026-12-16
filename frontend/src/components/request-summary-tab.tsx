import { formatDt } from "../lib/workflow-rules";
import type { AppStateData, AttachmentItem, DeliveryRound, RequestRecord } from "../types/demand";
import { AttachmentChips } from "./file-uploader";
import { TermsComparison, TransferDetails } from "./command-fields";
import { StatusBadge } from "./ui-badges";

type SummaryProps = {
  request: RequestRecord;
  data: AppStateData;
  onSelectRequest: (id: string) => void;
  onPreviewImage: (file: AttachmentItem) => void;
};

function RoundDetails({ round, index, request: r, data, onPreviewImage }: SummaryProps & {
  round: DeliveryRound; index: number;
}) {
  const name = (id: string) => data.users.find((u) => u.id === id)?.name || id || "未记录";
  const result = round.result;
  const latest = index === (r.rounds?.length ?? 0) - 1;
  const waiting = latest && r.status === "待验收";
  const verdict = result?.changed ? "变更后重交" : result?.pass === false ? "验收退回"
    : result?.pass === true ? "验收通过" : waiting ? "等待业务验收" : "未记录验收结论";
  const tone = result?.pass === true ? "text-emerald-800 bg-emerald-50"
    : result?.pass === false ? "text-rose-800 bg-rose-50" : "text-amber-900 bg-amber-50";
  return <article data-round={index + 1} className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
    <div className="flex flex-wrap gap-2 items-center justify-between px-4 py-2.5 bg-slate-50">
      <h3 className="font-semibold text-sm text-slate-900">{round.legacy ? "历史交付" : `第 ${index + 1} 轮交付`}</h3>
      <strong className={`text-xs rounded-md px-2 py-1 ${tone}`}>{verdict}</strong>
    </div>
    <div className="p-4 space-y-2 text-xs">
      <p className="flex flex-wrap gap-x-3 gap-y-1 items-baseline">
        <strong className="text-slate-900">开发交付 · {name(round.who)}</strong>
        <time className="text-slate-500">{formatDt(round.at)}</time>
      </p>
      <p className="text-sm whitespace-pre-wrap text-slate-800 leading-relaxed">{round.text || "历史交付说明未分轮记录"}</p>
      {round.files?.length ? <AttachmentChips items={round.files} onPreview={onPreviewImage} /> : null}
      {(round.acceptance || round.due) && <p className="leading-5 text-slate-600 whitespace-pre-wrap">
        本轮约定 · {round.due || "未记录日期"} · {round.acceptance || "未记录验收条件"}
      </p>}
    </div>
    {result ? <div className="p-4 text-xs space-y-2">
      <p className="flex flex-wrap gap-x-3 gap-y-1 items-baseline">
        <strong className="text-slate-900">{result.changed ? "变更决定" : "业务验收"} · {name(result.who)}</strong>
        <time className="text-slate-500">{formatDt(result.at)}</time>
      </p>
      <p className="text-sm whitespace-pre-wrap leading-relaxed text-slate-800">{result.text || "未填写验收意见"}</p>
    </div> : waiting && <p className="px-4 py-3 text-xs text-slate-600">
      待验收人 · {name(r.bizOwner || r.author)} · 尚未给出结论
    </p>}
  </article>;
}

export function RequestSummaryTab(props: SummaryProps) {
  const { request: r, data, onSelectRequest, onPreviewImage } = props;
  const { ended, stopped, flags } = r.presentation;
  const rounds = r.rounds || [];
  const latest = rounds.at(-1);
  const groupedFiles = new Set(rounds.flatMap((round) => (round.files || []).map((f) => f.id)));
  const otherFiles = r.attachments.filter((f) => !groupedFiles.has(f.id));
  const forecastRisk = flags.some((f) => f.key === "forecast" || f.key === "overdue");
  // 旧记录仅显示明确的流转事件。不能将当前开发、经办人或通用备注当作历史签字。
  const historical = !latest || rounds[0].legacy
    ? r.events.filter((e) => (!latest || e.at < (rounds[0].result?.at || ""))
      && /^(提交业务验收|验收通过|验收退回)( · |$)/.test(e.text))
    : [];
  const proposalPending = r.proposal && !r.due && !ended;
  const showNote = r.note && r.note !== latest?.text && r.note !== latest?.result?.text
    && !(proposalPending && r.note === r.proposal?.note)
    && !historical.some((event) => event.text.endsWith(" · " + r.note));
  return (
    <>
      {r.transfer ? <TransferDetails r={r} data={data} /> : r.recovery &&
        <p className="text-sm font-medium text-rose-800 bg-rose-50 p-3 rounded-xl">原开发人员已停用，待管理员指定接手人。</p>}
      {latest && <RoundDetails {...props} round={latest} index={rounds.length - 1} />}
      {rounds.length > 1 && <details className="space-y-3">
        <summary className="cursor-pointer text-xs font-semibold text-indigo-700">查看前 {rounds.length - 1} 轮交付与结论</summary>
        {rounds.slice(0, -1).reverse().map((round, idx) =>
          <RoundDetails key={idx} {...props} round={round} index={rounds.length - idx - 2} />)}
      </details>}
      {(historical.length > 0 || (!latest && ["待验收", "已完成"].includes(r.status))) &&
        <section className="text-xs space-y-2 p-4 rounded-xl border border-slate-200">
          <h3 className="text-sm font-semibold text-slate-900">历史交付与验收</h3>
          {historical.map((e, i) => <div key={i} className="space-y-1">
            <p className="text-slate-500">{data.users.find((u) => u.id === e.actor)?.name || e.actor || "未记录"} · {formatDt(e.at)}</p>
            <p className="whitespace-pre-wrap text-sm text-slate-800">{e.text}</p>
          </div>)}
          <p className="text-slate-600">历史单据未完整记录每轮签字与材料，仅展示可核对的办理记录。</p>
        </section>}
      {proposalPending && <TermsComparison r={r} data={data} />}
      {showNote && <section className="rounded-xl border border-amber-200 bg-amber-50/40 p-4">
        <h3 className="text-xs font-semibold text-amber-900 mb-1.5">
          {r.status === "待补充" ? "需要补充的资料" : r.status === "暂缓" ? "暂缓原因"
            : stopped ? r.presentation.label + "原因" : "办理备注"}
        </h3>
        <p className="text-sm text-slate-800 whitespace-pre-wrap">{r.note}</p>
      </section>}
      {r.review && r.status === "暂缓" && <p className="text-sm text-amber-900">复核日 · {r.review} · 暂缓前为{r.pausedFrom}</p>}
      {(r.due || (r.reviewed && !r.proposal)) && <section className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 text-sm space-y-3">
        <div className="flex flex-wrap gap-2 justify-between">
          <h3 className="font-semibold text-slate-800">{stopped ? "终止前约定" : r.due ? "当前交付约定" : "评估建议"}</h3>
          <span className="font-medium text-slate-700">承诺交付日 · {r.due || "待排期"}</span>
        </div>
        {r.forecastDue && <p className={forecastRisk ? "text-rose-700" : "text-slate-700"}>
          {ended ? "末次开发预计日" : "开发预计交付日"} · {r.forecastDue}
        </p>}
        <div><strong className="text-xs text-slate-600">验收条件</strong>
          <p className="text-slate-800 mt-1 whitespace-pre-wrap">{r.acceptance || "未记录验收条件"}</p>
        </div>
      </section>}

      <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
          原始业务诉求
        </h3>
        <div>
          <span className="text-xs text-slate-400">业务问题描述</span>
          <p className="text-sm text-slate-800 mt-1 whitespace-pre-line leading-relaxed">
            {r.description}
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
          <div>
            <span className="text-xs text-slate-400">原始期望结果</span>
            <p className="text-xs text-slate-700 mt-1 whitespace-pre-line">
              {"originalExpectation" in r
                ? r.originalExpectation || "提交时未填写"
                : "历史未单独记录"}
            </p>
          </div>
          <div>
            <span className="text-xs text-slate-400">期望使用日期</span>
            <p className="text-xs font-medium text-slate-700 mt-1 tabular-nums">
              {r.wanted || "未指定"}
            </p>
          </div>
        </div>
      </section>

      {otherFiles.length > 0 && (
        <section>
          <h3 className="text-xs font-semibold text-slate-500 mb-2">
            相关附件 ({otherFiles.length})
          </h3>
          <AttachmentChips items={otherFiles} onPreview={onPreviewImage} />
        </section>
      )}

      {r.relatedProgress && (
        <section className="rounded-xl border border-slate-200 p-3.5 flex items-center justify-between">
          <span className="text-xs text-slate-600">关联需求进展</span>
          <div className="flex items-center gap-2">
            <StatusBadge status={r.relatedProgress.status} />
            <span className="text-xs text-slate-500 tabular-nums">
              承诺 {r.relatedProgress.due || "待排期"}
            </span>
          </div>
        </section>
      )}
      {r.origin && <button type="button" className="text-xs text-indigo-700 underline cursor-pointer"
        onClick={() => onSelectRequest(r.origin!.id)}>来源 · {r.origin.id} 第 {r.origin.change} 项变更</button>}
      {r.related && (
        <section className="rounded-xl border border-slate-200 p-3.5 flex items-center justify-between">
          <span className="text-xs text-slate-600">关联原单</span>
          <button
            type="button"
            onClick={() => onSelectRequest(r.related)}
            className="text-xs font-medium text-indigo-600 hover:underline cursor-pointer"
          >
            查看 {r.related}
          </button>
        </section>
      )}
    </>
  );
}
