import { useState } from "react";
import { formatDt, todayKey } from "../lib/workflow-rules";
import type { AppStateData, ChangeRecord, RequestRecord } from "../types/demand";
import { DueField } from "./command-fields";
import { IntakeFields, projectOptionName } from "./new-request-form";

export function ChangeDecisionFields({
  cmd, request: r, change, data, inputCls,
}: {
  cmd: string;
  request: RequestRecord;
  change: ChangeRecord;
  data: AppStateData;
  inputCls: string;
}) {
  const [decision, setDecision] = useState("");
  const name = (id?: string) => data.users.find((u) => u.id === id)?.name || "未记录";
  const project = data.projects.find((p) => p.id === r.project);
  const modern = !!r.mode && r.mode !== "legacy";
  const adjustment = !change.kind || change.kind === "调整交付约定";
  const needsConsent = r.mode === "managed" && change.consent?.choice !== "同意调整";
  const outdated = change.kind === "暂停需求" && !!change.review && change.review < todayKey();
  const label = "block text-xs font-semibold text-slate-700 space-y-1";
  const noteLabels: Record<string, string> = {
    decide: "决策依据与说明", consent: "业务确认说明", withdraw: "撤回原因",
  };
  return (
    <>
      <div className="md:col-span-6 min-w-0 space-y-4 bg-slate-50 rounded-xl p-4 border border-slate-200 text-xs leading-5">
        <div>
          <span className="font-semibold text-slate-500">变更申请 · {name(change.author)} · {formatDt(change.at)}</span>
          <h3 className="text-sm font-bold text-slate-900 mt-1 whitespace-pre-line">{change.proposal}</h3>
          <p className="text-slate-600 mt-1 whitespace-pre-line">{change.reason}</p>
          {change.review && <p>复核日 · {change.review}</p>}
        </div>
        <div className="grid sm:grid-cols-2 gap-3 pt-3 border-t border-slate-200">
          <div>
            <strong>原约定 · {change.before?.due || "未承诺"}</strong>
            <p className="text-slate-700 mt-1 whitespace-pre-line">{change.before?.acceptance || "未记录"}</p>
          </div>
          {adjustment && <div className="sm:border-l border-slate-200 sm:pl-3">
            <strong className="text-indigo-700">拟调整 · {change.due || "待评估"}</strong>
            <p className="text-slate-900 mt-1 whitespace-pre-line">{change.acceptance}</p>
          </div>}
        </div>
        {change.impact && <div className="pt-3 border-t border-slate-200">
          <strong>开发评估 · {name(change.assessor)}</strong>
          <p className="whitespace-pre-line">{change.impact}</p>
          {change.pastReason && <p>历史补录 · {change.pastReason}</p>}
        </div>}
        {change.consent && <div className="pt-3 border-t border-slate-200">
          <strong>业务意见 · {name(change.consent.who)} · {change.consent.choice}</strong>
          <p className="whitespace-pre-line">{change.consent.note}</p>
        </div>}
      </div>

      <div className="md:col-span-6 min-w-0 space-y-4 flex flex-col justify-center">
        {cmd === "impact" && <>
          <label className={label}>
            <span>工作量与交付影响说明 *</span>
            <textarea name="impact" required rows={4} maxLength={1800} className={inputCls} />
          </label>
          {adjustment && <DueField title="建议调整后交付日" value={r.due} modern={modern} inputCls={inputCls} />}
        </>}
        {cmd === "consent" && <label className={label}>
          <span>业务意见 *</span>
          <select name="choice" required defaultValue="" className={inputCls}>
            <option value="">请选择业务意见</option>
            <option>同意调整</option><option>不同意调整</option><option>退回重评</option>
          </select>
        </label>}
        {cmd === "decide" && <>
          {needsConsent && <p className="text-xs text-amber-800">业务未同意，暂不能改变本单约定。</p>}
          {outdated && <p className="text-xs text-amber-800">复核日已过，请维持原约定后重新申请。</p>}
          <label className={label}>
            <span>本期如何处理 *</span>
            <select name="decision" required value={decision} onChange={(e) => setDecision(e.target.value)} className={inputCls}>
              <option value="">请选择处理决策</option>
              {adjustment ? <>
                <option disabled={needsConsent} value="本期增加">本期增加（按评估更新约定）</option>
                <option value="放到下期">放到下期（本单约定不变）</option>
              </> : <option disabled={needsConsent || outdated}>同意{change.kind}</option>}
              {modern && <option>退回重评</option>}
              <option>维持原约定</option>
            </select>
          </label>
          {decision === "本期增加" && r.status === "待验收" &&
            (change.acceptance !== r.acceptance
              ? <p className="text-xs text-amber-800">本轮结束，开发人员需按新约定重新交付。</p>
              : <div className="text-xs space-y-2">
                <p className="text-slate-600">验收条件未变，默认保留本轮验收。</p>
                <label className="flex items-center gap-2"><input type="checkbox" name="rework" />结束本轮，要求重新交付</label>
              </div>)}
          {decision === "同意取消需求" && <p className="text-xs text-rose-700">确认后需求将终止，移出本期范围。</p>}
        </>}
        {noteLabels[cmd] && <label className={label}>
          <span>{noteLabels[cmd]} *</span>
          <textarea name="note" required rows={3} maxLength={1800} className={inputCls} />
        </label>}
        {cmd === "convert" && project && <>
          <p className="text-xs text-slate-600">转入{projectOptionName(project, data.projects)}的新需求将采用当前项目规则，业务经办人为{name(r.bizOwner || r.author)}。</p>
          <label className={label}>
            <span>下期需求标题 *</span>
            <input name="title" required maxLength={100} defaultValue={change.proposal.slice(0, 100)} className={inputCls} />
          </label>
          <IntakeFields key={project.version} data={data} project={project} business={r.bizOwner || r.author} inputCls={inputCls} />
          <label className={label}>
            <span>期望使用日期（选填）</span><input type="date" name="wanted" className={inputCls} />
          </label>
        </>}
      </div>
    </>
  );
}
