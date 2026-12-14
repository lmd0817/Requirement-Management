import type { AppStateData, ChangeRecord, RequestRecord } from "../types/demand";

export function ChangeDecisionFields({
  cmd,
  request: r,
  change: activeChange,
  data,
  inputCls,
}: {
  cmd: string;
  request: RequestRecord;
  change: ChangeRecord;
  data: AppStateData;
  inputCls: string;
}) {
  const userName = (id?: string, fallback = "未记录") =>
    data.users.find((u) => u.id === id)?.name || fallback;

  return (
    <>
      <div className="md:col-span-6 space-y-4 bg-slate-50 rounded-xl p-4 border border-slate-200">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            变更申请内容 · {userName(activeChange.author)} 提出
          </span>
          <h3 className="text-sm font-bold text-slate-900 mt-1">{activeChange.proposal}</h3>
          <p className="text-xs text-slate-600 mt-1 whitespace-pre-line">{activeChange.reason}</p>
        </div>

        <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-200 text-xs">
          <div>
            <span className="font-semibold text-slate-500">原约定标准</span>
            <p className="text-slate-700 mt-1">{activeChange.before?.acceptance || "未记录"}</p>
            <p className="text-slate-400 mt-1 tabular-nums">
              交付日: {activeChange.before?.due || "未承诺"}
            </p>
          </div>
          <div className="border-l border-slate-200 pl-3">
            <span className="font-semibold text-indigo-600">申请调整为</span>
            <p className="text-slate-900 mt-1">{activeChange.acceptance}</p>
            <p className="text-indigo-600 font-medium mt-1 tabular-nums">
              建议日: {activeChange.due || "待开发评估"}
            </p>
          </div>
        </div>

        {cmd === "decide" && activeChange.impact && (
          <div className="pt-3 border-t border-slate-200 text-xs">
            <span className="font-semibold text-slate-700">
              开发影响评估 ({userName(activeChange.assessor)})
            </span>
            <p className="text-slate-700 mt-1 whitespace-pre-line">{activeChange.impact}</p>
          </div>
        )}
      </div>

      <div className="md:col-span-6 space-y-4 flex flex-col justify-center">
        {cmd === "impact" ? (
          <>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                工作量与交付影响说明 *
              </label>
              <textarea
                name="impact"
                required
                rows={4}
                placeholder="说明额外开发/测试工作量, 以及能否按原日期交付"
                className={inputCls}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                建议调整后交付日 *
              </label>
              <input name="due" type="date" required defaultValue={r.due} className={inputCls} />
            </div>
          </>
        ) : (
          <>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                本期如何处理 *
              </label>
              <select name="decision" required defaultValue="" className={inputCls}>
                <option value="">请选择处理决策</option>
                <option value="本期增加">本期增加 (同步更新本单约定与交付日)</option>
                <option value="放到下期">放到下期 (保留本期原约定)</option>
                <option value="维持原约定">维持原约定</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                决策依据与说明 *
              </label>
              <textarea
                name="note"
                required
                rows={4}
                placeholder="告知业务和开发这样决策的理由"
                className={inputCls}
              />
            </div>
          </>
        )}
      </div>
    </>
  );
}
