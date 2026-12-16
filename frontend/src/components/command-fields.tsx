import { useState } from "react";
import { formatDt, todayKey } from "../lib/workflow-rules";
import type { AppStateData, RequestRecord } from "../types/demand";

const label = "block text-xs font-semibold text-slate-700 space-y-1";
const hint = "text-xs text-slate-600 leading-relaxed";

export function DueField({ title, value, modern, inputCls }: {
  title: string; value: string; modern: boolean; inputCls: string;
}) {
  const [due, setDue] = useState(value);
  return <>
    <label className={label}>
      <span>{title} *</span>
      <input name="due" type="date" required value={due} onChange={(e) => setDue(e.target.value)} className={inputCls} />
    </label>
    {modern && due && due < todayKey() && <label className={label}>
      <span className="text-amber-800">日期已过，请修改日期或填写历史补录原因 *</span>
      <textarea name="pastReason" required maxLength={1800} rows={2} className={inputCls} />
    </label>}
  </>;
}

export function ReviewDate({ inputCls }: { inputCls: string }) {
  return <label className={label}>
    <span>复核日 *</span>
    <input name="review" type="date" min={todayKey()} required className={inputCls} />
  </label>;
}

export function RequestChangeFields({ r, inputCls }: { r: RequestRecord; inputCls: string }) {
  const [kind, setKind] = useState("调整交付约定");
  return <>
    {r.mode && r.mode !== "legacy" && <label className={label}>
      <span>变更类型</span>
      <select name="kind" value={kind} onChange={(e) => setKind(e.target.value)} className={inputCls}>
        <option>调整交付约定</option><option>暂停需求</option><option>取消需求</option>
      </select>
    </label>}
    <p className={hint}>由开发评估影响，{r.mode === "managed" ? "业务确认后由项目负责人决定" : r.mode === "direct" || r.mode === "pool" ? "业务经办人决定" : "项目负责人决定"}。变更处理中可更新进展或退回交付，暂不能交付或验收通过。</p>
    {kind === "调整交付约定" && <>
      <label className={label}>
        <span>希望调整什么 *</span>
        <textarea name="proposal" required maxLength={1800} rows={2} className={inputCls} />
      </label>
      <label className={label}>
        <span>建议新验收条件 *</span>
        <textarea name="acceptance" required rows={2} maxLength={1800} defaultValue={r.acceptance} className={inputCls} />
      </label>
    </>}
    {kind === "暂停需求" && <ReviewDate inputCls={inputCls} />}
    <label className={label}>
      <span>变更原因 *</span>
      <textarea name="reason" required maxLength={1800} rows={2} className={inputCls} />
    </label>
  </>;
}

export function TermsComparison({ r, data }: { r: RequestRecord; data: AppStateData }) {
  const p = r.proposal;
  if (!p) return null;
  const name = (id: string) => data.users.find((u) => u.id === id)?.name || "未记录";
  return <section className="p-4 bg-indigo-50/50 border border-indigo-100 rounded-xl text-xs leading-5 space-y-2">
    <h3 className="font-semibold text-indigo-900">开发评估 · {name(p.who)} · {formatDt(p.at)}</h3>
    <div className="grid gap-3 sm:grid-cols-2">
      <div><strong>业务原始期望 · {r.wanted || "未指定日期"}</strong>
        <p className="whitespace-pre-wrap">{r.originalExpectation || "未填写"}</p>
      </div>
      <div><strong className={r.wanted && p.due > r.wanted ? "text-amber-800" : ""}>开发方案 · {p.due}</strong>
        <p className={p.acceptance !== r.originalExpectation ? "text-amber-800 whitespace-pre-wrap" : "whitespace-pre-wrap"}>{p.acceptance}</p>
      </div>
    </div>
    {p.note && <p className="whitespace-pre-wrap">评估说明 · {p.note}</p>}
    {p.pastReason && <p>历史补录 · {p.pastReason}</p>}
    {p.confirmedBy && <p>业务已确认 · {name(p.confirmedBy)} · {formatDt(p.confirmedAt)}</p>}
    {!r.presentation.ended && <p className="text-indigo-800">
      {r.mode === "managed" ? p.confirmed ? "项目负责人确认后生效" : "先确认差异，再由项目负责人排期"
        : p.begin ? "业务确认后直接开始开发" : "业务确认后进入待开发"}
    </p>}
  </section>;
}

export function TransferDetails({ r, data }: { r: RequestRecord; data: AppStateData }) {
  const t = r.transfer;
  if (!t) return null;
  const who = (id: string) => data.users.find((u) => u.id === id)?.name || "未记录";
  const tasks = r.tasks.filter((item) => t.taskIds?.includes(item.id) && !item.done);
  return <section className="bg-indigo-50/60 border border-indigo-100 p-3 rounded-xl space-y-1 text-xs text-indigo-950 leading-5">
    <h3 className="font-semibold">{who(t.from)} → {who(t.to)} · 待确认接手</h3>
    <p>{who(t.who)} 发起 · 截至 {formatDt(t.expires)}</p>
    <p className="whitespace-pre-wrap">{t.reason}</p>
    {tasks.length > 0 && <p>随单移交 · {tasks.map((item) => item.title).join("、")}</p>}
    <p>{t.recovery ? "原经办人已停用，未接手将交回管理员重新指定。" : "接手前仍由原开发人员负责，暂不能交付或改约。"}</p>
  </section>;
}

export function HandoverFields({ r, inputCls }: { r: RequestRecord; inputCls: string }) {
  const tasks = r.tasks.filter((item) => item.owner === r.owner && !item.done);
  return <>
    <p className={hint}>候选人须在 {r.transferHours} 小时内确认接手。逾期仍由原开发人员负责。</p>
    {tasks.length > 0 && <fieldset className="space-y-1 text-xs">
      <legend className="font-semibold text-slate-700 mb-1">一并移交未完成任务（选填）</legend>
      {tasks.map((item) => <label key={item.id} className="flex items-start gap-2">
        <input type="checkbox" name="taskIds" value={item.id} />{item.title}
      </label>)}
    </fieldset>}
    <label className={label}>
      <span>交接原因 *</span>
      <textarea name="note" required rows={3} maxLength={1800} className={inputCls} />
    </label>
  </>;
}
