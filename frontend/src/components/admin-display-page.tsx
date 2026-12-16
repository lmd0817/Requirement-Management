import { useState, type FormEvent } from "react";
import { RotateCcw, Save } from "lucide-react";
import { ApiError, apiRequest } from "../lib/api-client";
import type { AppStateData, DisplayPrefs, DisplaySettings, PhaseStyle } from "../types/demand";
import { AdminDialog, AdminError, inputCls, primary, secondary } from "./admin-dialog";
import { PhaseBadge } from "./work-status";

const tones = { slate: "灰蓝", blue: "蓝色", teal: "青色", purple: "紫色", orange: "橙色", green: "绿色" };
const icons = { inbox: "收件箱", doc: "文档", calendar: "日历", box: "交付箱", hand: "手掌", done: "对勾" };
const fields = { showProject: "项目与协作模式", showPriority: "优先级", showDates: "交付时间" };

// 仅用于配置预览，单据阶段和办理状态由服务端判定。
const sampleStates = ["待接单", "评估中", "已排期", "开发中", "待验收", "已完成"];
const examples: Record<string, number> = {
  待派单: 0, 待认领: 0, 待接单: 0, 待重新指定: 0, 评估中: 1, 待业务确认: 1,
  待排期: 1, 已排期: 2, 开发中: 3, 待验收: 4, 已退回: 3, 待补充: 1,
  暂缓: 3, 待接手: 3, 待恢复办理人: 3, 已完成: 5,
};

function Preview({ state, display }: { state: string; display: DisplaySettings }) {
  const { prefs, titles } = display;
  const index = examples[state] ?? 0;
  const status = prefs.aliases[state] || state;
  const mode = ["待派单", "待排期"].includes(state) ? "负责人统筹" : state === "待认领" ? "团队认领" : "业务直派";
  return (
    <section aria-label="看板预览" className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-4">
      <h2 className="text-sm font-semibold text-slate-800">看板预览</h2>
      <div className="mt-3 rounded-lg border border-indigo-100 bg-white p-3 text-xs">
        <div className="flex flex-wrap justify-between gap-2">
          <strong className="text-sm">抽检报告增加复核人</strong>
          {prefs.showPriority && <span className="text-rose-700">高优先级</span>}
        </div>
        {prefs.showProject && <p className="mt-1 text-slate-500">质检工具 · {mode}</p>}
        <div className="flex flex-wrap justify-between items-center gap-2 mt-3 pt-3 border-t border-slate-100">
          <div>
            <PhaseBadge title={titles[index]} style={prefs.phases[index]} />
            {status !== titles[index] && <p className="mt-1.5 text-slate-700">{status}</p>}
          </div>
          {prefs.showDates && <span className="text-slate-600">{index < 2 ? "期望明天交付" : index === 5 ? "已完成验收" : "承诺明天交付"}</span>}
        </div>
      </div>
      {prefs.nearDays > 0 && <p className="mt-3 text-xs text-amber-800">临期提示示例　距到期 1 天</p>}
      <p className="mt-3 text-xs leading-5 text-slate-600">调整阶段或别名时此处同步预览。保存后，对全体成员生效。</p>
    </section>
  );
}

export function AdminDisplayPage({ data, onChanged, onToast }: {
  data: AppStateData;
  onChanged: () => Promise<void>;
  onToast: (message: string) => void;
}) {
  const [draft, setDraft] = useState<DisplaySettings | null>(null);
  const [saved, setSaved] = useState<DisplaySettings | null>(null);
  const [sample, setSample] = useState("待接单");
  const [resetting, setResetting] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // 保留正在编辑的基准版本，避免后台轮询替换 version 后覆盖其他管理员的修改。
  const latest = saved && saved.version > data.display.version ? saved : data.display;
  const display = draft || latest;
  const { prefs, titles, states, fixed, version } = display;
  const stale = conflict || version !== latest.version;

  function update(changes: Partial<DisplayPrefs>) {
    setError("");
    setDraft({ ...display, prefs: { ...prefs, ...changes } });
  }

  function style(index: number, changes: Partial<PhaseStyle>) {
    setSample(sampleStates[index]);
    update({ phases: prefs.phases.map((phase, i) => i === index ? { ...phase, ...changes } : phase) });
  }

  async function reload() {
    setBusy(true);
    try {
      await onChanged();
      setDraft(null);
      setError("");
      setConflict(false);
    } catch {
      setError("重新加载失败，请稍后重试。");
    } finally {
      setBusy(false);
    }
  }

  async function save(reset = false) {
    if (stale || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await apiRequest<{ display: DisplaySettings }>("admin/display", {
        version, prefs: reset ? display.defaults : prefs,
      });
      setSaved(result.display);
      setDraft(null);
      onToast(reset ? "已恢复默认显示设置" : "状态与看板设置已保存");
      await onChanged().catch(() => setError("已保存，请刷新页面查看工作台最新数据。"));
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setConflict(true);
      setError(e instanceof Error ? e.message : "保存失败，请稍后重试。");
    } finally {
      setBusy(false);
      setResetting(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void save();
  }

  return (
    <form onSubmit={submit} className="min-w-0 space-y-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">状态与看板设置</h1>
        <p className="text-sm text-slate-500 mt-1">设置组织统一的阶段样式、状态名称和提醒。流程规则、审批权限和历史记录保持不变。</p>
      </div>
      <fieldset disabled={busy} className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-4">
          <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
            <h2 className="text-sm font-semibold">流程阶段</h2>
            <p className="mt-1 mb-3 text-xs leading-5 text-slate-500">阶段代表主流程位置。接单、退回和交接等办理状态在阶段下方显示。</p>
            {titles.map((title, i) => (
              <div key={title} className="grid grid-cols-2 sm:grid-cols-[8rem_1fr_1fr] gap-2 items-center border-t border-slate-100 py-2">
                <div className="col-span-2 sm:col-span-1"><PhaseBadge title={title} style={prefs.phases[i]} /></div>
                <select aria-label={title + "颜色"} name={`tone-${i}`} className={inputCls} value={prefs.phases[i].tone}
                  onFocus={() => setSample(sampleStates[i])} onChange={(e) => style(i, { tone: e.target.value })}>
                  {Object.entries(tones).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
                </select>
                <select aria-label={title + "图标"} name={`icon-${i}`} className={inputCls} value={prefs.phases[i].icon}
                  onFocus={() => setSample(sampleStates[i])} onChange={(e) => style(i, { icon: e.target.value })}>
                  {Object.entries(icons).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
                </select>
              </div>
            ))}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
            <h2 className="text-sm font-semibold">办理状态别名</h2>
            <p className="mt-1 text-xs leading-5 text-slate-500">留空沿用原名。别名限 1 至 6 个汉字，不能与其他阶段、状态、风险或审批结果混淆。</p>
            <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              {states.filter((state) => !fixed.includes(state)).map((state) => (
                <label key={state} className="font-medium text-slate-700">{state}
                  <input name={`alias-${state}`} className={inputCls} maxLength={6} placeholder={state} value={prefs.aliases[state] || ""}
                    onFocus={() => setSample(state)}
                    onChange={(e) => update({ aliases: { ...prefs.aliases, [state]: e.target.value } })} />
                </label>
              ))}
            </div>
            <p className="mt-4 text-xs text-slate-500">固定结果　{fixed.join("、")}</p>
          </section>
        </div>

        <div className="space-y-4 xl:sticky xl:top-4">
          <section className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 text-sm">
            <h2 className="font-semibold">看板字段与临期提示</h2>
            {(Object.keys(fields) as (keyof typeof fields)[]).map((key) => (
              <label key={key} className="flex items-center gap-2 cursor-pointer text-slate-700">
                <input type="checkbox" name={key} checked={prefs[key]} onChange={(e) => update({ [key]: e.target.checked })} />
                {fields[key]}
              </label>
            ))}
            <label className="block pt-3 border-t border-slate-100 text-slate-700">承诺交付日前提醒天数
              <input type="number" name="nearDays" min={0} max={30} required className={inputCls}
                value={Number.isNaN(prefs.nearDays) ? "" : prefs.nearDays}
                onChange={(e) => update({ nearDays: e.target.valueAsNumber })} />
            </label>
            <p className="text-xs text-slate-500">可设 0 至 30 天。0 表示关闭临期提示，逾期仍会提示。</p>
          </section>
          <Preview state={sample} display={display} />
        </div>
      </fieldset>

      <div className="sticky bottom-0 z-10 rounded-xl border border-slate-200 bg-white px-4 py-3 space-y-2 shadow-sm">
        {stale ? <p role="alert" className="text-sm text-amber-800">设置已有新版本，当前草稿已保留。请核对内容后重新加载。</p> : <AdminError error={error} />}
        <div className="flex items-center flex-wrap justify-between gap-2 text-xs text-slate-600">
          <span>版本 V{version}{draft ? " · 有未保存的修改" : ""}</span>
          <div className="flex flex-wrap gap-2">
            {stale ? <button type="button" className={secondary} disabled={busy} onClick={reload}>放弃草稿并重新加载</button> : <>
              <button type="button" className={secondary} disabled={busy} onClick={() => {
                setDraft(display);
                setResetting(true);
              }}>
                <RotateCcw className="size-3.5" />恢复默认
              </button>
              <button type="submit" className={primary + " inline-flex items-center gap-1.5"} disabled={busy || !draft}>
                <Save className="size-3.5" />{busy ? "保存中…" : "保存设置"}
              </button>
            </>}
          </div>
        </div>
      </div>

      {resetting && <AdminDialog title="恢复默认显示设置" busy={busy} onClose={() => setResetting(false)}>
        <div className="p-5 space-y-4 text-sm text-slate-700">
          <p>将重置全体成员的阶段样式、办理状态别名、看板字段和临期提示，当前未保存的修改也会丢弃。</p>
          {stale && <AdminError error="设置已更新，请先重新加载。" />}
          <div className="flex justify-end gap-2">
            <button type="button" disabled={busy} className={secondary} onClick={() => setResetting(false)}>取消</button>
            <button type="button" disabled={busy || stale} className={primary} onClick={() => save(true)}>确认恢复</button>
          </div>
        </div>
      </AdminDialog>}
    </form>
  );
}
