import { useState, type FormEvent } from "react";
import { formatDt, todayKey, userHasRole } from "../lib/workflow-rules";
import type { ProjectItem, UserItem } from "../types/demand";
import { AdminDialog, AdminError, identity, inputCls, primary, secondary } from "./admin-dialog";
import { modeLabel } from "./work-status";

const modes = {
  direct: "业务提交时指定开发人员，由指定人接单，业务负责验收。",
  pool: "进入团队队列，由合格成员认领，业务负责验收。",
  managed: "由负责人或当期代理派单、确认排期并决策变更。",
  legacy: "保留原流程，团队接单后仍由负责人确认排期。",
};

export function AdminProjectEditor({ original, users, saving, error, onSave, onClose }: {
  original: ProjectItem & { isNew?: boolean };
  users: UserItem[];
  saving: boolean;
  error: string;
  onSave: (project: ProjectItem) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(original);
  const [preview, setPreview] = useState(false);
  const [warning, setWarning] = useState("");
  const [memberQuery, setMemberQuery] = useState("");
  const { mode, owner, manager, members, proxy, proxyUntil } = draft;
  const managers = users.filter((u) => u.active !== false && userHasRole(u, "项目负责人"));
  const devs = users.filter((u) => u.active !== false && userHasRole(u, "交付负责人"));
  const matching = devs.filter((u) => identity(u).toLowerCase().includes(memberQuery.trim().toLowerCase()));
  const leadRequired = mode === "managed" || mode === "legacy" || !!original.leadRequiredCount;
  const disabled = leadRequired && !managers.length;
  const removed = original.members.filter((id) => !members.includes(id));
  const name = (id?: string) => users.find((u) => u.id === id)?.name || id || "未指定";
  const options = (rows: UserItem[]) => rows.map((u) => <option key={u.id} value={u.id}>{identity(u)}</option>);
  const update = (changes: Partial<ProjectItem>) => {
    setWarning("");
    setDraft({ ...draft, ...changes });
  };

  function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (preview) return onSave(draft);
    if (!draft.name.trim() || !draft.team.trim()) return setWarning("请填写项目名称和交付团队。");
    if (!members.length && mode !== "legacy") return setWarning("请勾选至少一位可接单的项目开发人员。");
    if (disabled) return setWarning("请先为项目负责人开通账号和角色。");
    setPreview(true);
  }

  return (
    <AdminDialog title={preview ? "确认项目规则" : original.isNew ? "新建接收项目" : `编辑项目 · ${original.name}`} busy={saving} onClose={onClose} wide>
      <form onSubmit={submit} className="text-xs text-slate-700">
        {!preview ? (
          <div className="p-4 sm:p-6 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-medium">
              <label>项目标识 *
                <input className={inputCls} required name="id" value={draft.id} disabled={!original.isNew}
                  maxLength={32} minLength={2} pattern="[a-z0-9][a-z0-9_\-]{1,31}" title="2 至 32 位，用小写字母或数字开头，可包含下划线或短横线"
                  placeholder="如 hr-portal" onChange={(e) => update({ id: e.target.value })} />
              </label>
              <label>项目名称 *
                <input className={inputCls} required name="name" value={draft.name} maxLength={50} onChange={(e) => update({ name: e.target.value })} />
              </label>
              <label>负责交付团队 *
                <input className={inputCls} required name="team" value={draft.team} maxLength={40} onChange={(e) => update({ team: e.target.value })} />
              </label>
              <label>标识色
                <select name="color" className={inputCls} value={draft.color} onChange={(e) => update({ color: e.target.value })}>
                  <option value="blue">蓝色</option><option value="teal">青绿色</option><option value="purple">紫色</option>
                </select>
              </label>
            </div>
            <fieldset className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <legend className="font-semibold mb-2">新单协作模式</legend>
              {(Object.keys(modes) as (keyof typeof modes)[]).map((key) => (
                <label key={key} className={`rounded-xl border p-3 cursor-pointer ${key === mode ? "border-indigo-400 bg-indigo-50/60" : "border-slate-200"}`}>
                  <span className="flex gap-2 items-center font-semibold">
                    <input name="mode" type="radio" value={key} checked={key === mode} onChange={() => update({
                      mode: key, owner: key === "legacy" || members.includes(owner) ? owner : "",
                    })} />
                    {modeLabel(key)}
                  </span>
                  <span className="block mt-1 leading-5 text-slate-600">{modes[key]}</span>
                </label>
              ))}
            </fieldset>

            <fieldset className="space-y-2">
              <legend className="font-semibold">项目开发成员 · 已选 {members.length} 人</legend>
              {mode === "legacy" && <p className="text-amber-700">旧版按团队接单。在办新模式单据仍需保留成员资格。</p>}
              <input type="search" aria-label="筛选开发成员" className={inputCls} placeholder="搜索姓名、团队或账号" value={memberQuery} onChange={(e) => setMemberQuery(e.target.value)} />
              <div className="grid sm:grid-cols-2 gap-2 max-h-36 overflow-y-auto rounded-lg border border-slate-200 p-3">
                {matching.map((u) => (
                  <label key={u.id} className="inline-flex items-center gap-2 cursor-pointer break-all">
                    <input type="checkbox" name="members" value={u.id} checked={members.includes(u.id)}
                      onChange={(e) => update({
                        members: e.target.checked ? [...members, u.id] : members.filter((id) => id !== u.id),
                        owner: !e.target.checked && owner === u.id && mode !== "legacy" ? "" : owner,
                      })} />
                    {identity(u)}
                  </label>
                ))}
                {!matching.length && <p>没有匹配的开发人员</p>}
              </div>
            </fieldset>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-medium">
              <label>{mode === "legacy" ? "默认开发人员 *" : "推荐开发人员"}
                <select className={inputCls} name="owner" required={mode === "legacy"} value={owner} onChange={(e) => update({ owner: e.target.value })}>
                  <option value="">{mode === "legacy" ? "请选择开发人员" : "不设置推荐"}</option>
                  {options(devs.filter((u) => mode === "legacy" || members.includes(u.id)))}
                </select>
              </label>
              <label>项目负责人{leadRequired ? " *" : "（可选）"}
                <select className={inputCls} name="manager" required={leadRequired} value={manager} onChange={(e) => {
                  const next = e.target.value;
                  update({ manager: next, ...(!next || next === proxy ? { proxy: "", proxyUntil: "" } : {}) });
                }}>
                  <option value="">{leadRequired ? "请选择负责人" : "无需负责人"}</option>{options(managers)}
                </select>
              </label>
              {manager && <>
                <label>代理负责人
                  <select className={inputCls} name="proxy" value={proxy} onChange={(e) => update({ proxy: e.target.value, proxyUntil: e.target.value ? proxyUntil : "" })}>
                    <option value="">不设代理</option>{options(managers.filter((u) => u.id !== manager))}
                  </select>
                </label>
                <label>代理截止日（含当天）
                  <input className={inputCls} type="date" name="proxyUntil" required={!!proxy} disabled={!proxy} value={proxyUntil}
                    min={proxy === original.proxy && proxyUntil === original.proxyUntil ? undefined : todayKey()} onChange={(e) => update({ proxyUntil: e.target.value })} />
                </label>
              </>}
              {mode !== "legacy" && (["hours", "transferHours"] as const).map((key) => (
                <label key={key}>{key === "hours" ? "接收提醒" : "交接确认时限"}（小时）
                  <input className={inputCls} type="number" name={key} required min={1} max={720} value={draft[key] || ""}
                    onChange={(e) => update({ [key]: Number(e.target.value) })} />
                </label>
              ))}
            </div>
            {disabled && <AdminError error="该模式或在办需求需要负责人。请先在用户管理开通相应角色。" />}
            {!!original.leadRequiredCount && <p className="text-amber-700">{original.leadRequiredCount} 条旧版或统筹需求仍依赖负责人，请保留负责人或指定接任者。</p>}
            {proxy && <p className="text-slate-600">代理有效期内由代理人接管负责人的权限，到期后自动归还。</p>}
            {!original.isNew && <details className="border-t border-slate-200 pt-3">
              <summary className="cursor-pointer font-semibold">发布记录 · 当前 V{original.version}</summary>
              <ol className="mt-3 space-y-2">
                {original.history?.length ? [...original.history].reverse().map((item) => (
                  <li key={item.version} className="rounded-lg bg-slate-50 px-3 py-2 leading-5 break-all">
                    <strong>V{item.version} · {modeLabel(item.mode)}</strong>　{item.at ? `${name(item.by || "")} · ${formatDt(item.at)}` : "初始配置"}
                    <p>{item.name} · {item.team}　负责人 {name(item.manager)}　推荐开发 {name(item.owner)}</p>
                    <p>开发成员 {item.members?.map(name).join("、") || "按团队"}{item.proxy && `　代理 ${name(item.proxy)} 至 ${item.proxyUntil}`}</p>
                    {item.mode !== "legacy" && <p>接收提醒 {item.hours} 小时　交接时限 {item.transferHours} 小时</p>}
                  </li>
                )) : <li>当前为迁移前的初始配置，未记录发布人和时间。</li>}
              </ol>
            </details>}
          </div>
        ) : (
          <section className="p-5 sm:p-6 space-y-4 leading-6 break-all">
            <div>
              <h3 className="text-base font-bold text-slate-900">{draft.name} · V{(original.version || 0) + 1}</h3>
              <p>{draft.id} · {draft.team}</p>
            </div>
            <div className="rounded-xl bg-indigo-50 px-4 py-3 text-indigo-900">
              <strong>{modeLabel(mode)}</strong>　{modes[mode]}
              <p>开发成员 {members.map(name).join("、") || "按团队"}　推荐开发 {name(owner)}</p>
              <p>项目负责人 {name(manager)}{proxy && `　代理 ${name(proxy)} 至 ${proxyUntil}`}</p>
              {mode !== "legacy" && <p>接收提醒 {draft.hours} 小时　交接确认 {draft.transferHours} 小时</p>}
            </div>
            {!original.isNew && <div className="rounded-xl bg-amber-50 px-4 py-3 text-amber-900">
              <p>当前有 {original.openCount || 0} 条在办需求。新模式和时限只用于新单，成员、负责人及代理权限立即更新。</p>
              {!!removed.length && <p>移除成员 {removed.map(name).join("、")}。仍有在办工作或待接手邀请时，须先完成交接。</p>}
            </div>}
          </section>
        )}
        <footer className="sticky bottom-0 bg-white p-4 border-t border-slate-100 space-y-2">
          <AdminError error={preview ? error : warning} />
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={secondary} disabled={saving} onClick={() => preview ? setPreview(false) : onClose()}>{preview ? "返回修改" : "取消"}</button>
            <button type="submit" className={primary} disabled={saving || disabled}>{saving ? "发布中…" : preview ? "确认发布" : "预览并发布"}</button>
          </div>
        </footer>
      </form>
    </AdminDialog>
  );
}
