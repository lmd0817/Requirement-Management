import { useState, type FormEvent } from "react";
import { formatDt, todayKey, userHasRole } from "../lib/workflow-rules";
import type { ProjectItem, UserItem } from "../types/demand";
import { AdminError, danger, identity, inputCls, primary, secondary } from "./admin-dialog";

export type WorkAction = "handover" | "recover" | "suspend" | "toggle";
export type SaveUserAction = (path: string, body: Record<string, unknown>, message: string) => Promise<void>;

export function AdminUserWork({ action, user, projects, users, isSelf, saving, error, save, onClose }: {
  action: WorkAction;
  user: UserItem;
  projects: ProjectItem[];
  users: UserItem[];
  isSelf: boolean;
  saving: boolean;
  error: string;
  save: SaveUserAction;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState(0);
  const [deactivate, setDeactivate] = useState(false);
  const groups = user.workloads || [];
  const recoveries = user.recoveryRequests || [];
  const workload = groups[selected];
  const request = recoveries[selected];
  const project = (pid: string) => projects.find((p) => p.id === pid);
  const projectName = (pid: string) => project(pid)?.name || pid;
  const targetOptions = (list: UserItem[]) => list.map((u) => <option key={u.id} value={u.id}>{identity(u)}</option>);
  const transfer = action === "handover";
  const recover = action === "recover";
  const suspend = action === "suspend";
  const stop = action === "toggle" && user.active !== false;
  const targets = transfer
    ? users.filter((u) => workload?.targets.includes(u.id))
    : users.filter((u) => request && project(request.project)?.members.includes(u.id) &&
        u.active !== false && userHasRole(u, "交付负责人"));
  const involved = projects.filter((p) => p.manager === user.id || (p.proxy === user.id && p.proxyUntil >= todayKey()) ||
    (p.owner === user.id && (!suspend || p.mode === "legacy")));
  const canStop = !isSelf && groups.length === 1 && !involved.length;
  const blocked = (transfer && (!workload || !targets.length)) || (recover && (!request || !!request.to || !targets.length)) ||
    ((stop || suspend) && !!involved.length) || (suspend && !!user.businessCount);

  const label = transfer ? (deactivate ? "批量转交并停用" : "确认转交")
    : recover ? "发出接手邀请" : suspend ? "确认紧急停用" : stop ? "确认停用" : "确认启用";

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving || blocked) return;
    const { toUser, reason } = Object.fromEntries(new FormData(e.currentTarget));
    const account = { id: user.id, version: user.version };
    if (transfer) {
      const { role, project, requestIds } = workload;
      void save("handover", { fromUser: user.id, version: user.version, role, project, requestIds, toUser, deactivate },
        `已转交 ${requestIds.length} 条${role === "dev" ? "开发" : "业务"}工作${deactivate ? "，原账号已停用" : ""}`);
    } else if (recover) {
      void save("recover", { id: user.id, request: request.id, version: request.version, toUser }, "已发出接手邀请，等待本人确认");
    } else if (suspend) {
      void save("suspend", { ...account, reason }, "账号已紧急停用，请逐单指定接手人");
    } else {
      void save("update", { ...account, name: user.name, team: user.team, roles: user.roles, role: user.role, active: !stop },
        stop ? "账号已停用，在线会话已结束" : "账号已启用，请按需重新分配项目成员资格");
    }
  }

  return (
    <form onSubmit={submit} className="p-4 sm:p-6 space-y-4 text-sm leading-6 text-slate-700">
      <p className="text-xs text-slate-600 break-all">{identity(user)}</p>
      {transfer && workload && <>
        <label className="block">选择项目和职责
          <select className={inputCls} name="workload" value={selected} onChange={(e) => setSelected(Number(e.target.value))}>
            {groups.map((group, index) => (
              <option key={index} value={index}>
                {projectName(group.project)} · {group.role === "dev" ? "开发" : "业务"} · {group.requestIds.length} 条
              </option>
            ))}
          </select>
        </label>
        <p className="max-h-24 overflow-y-auto rounded-lg bg-slate-50 p-3 font-mono text-xs leading-5 break-all">{workload.requestIds.join("、")}</p>
        <p className="text-xs leading-5">{workload.role === "dev" ? "转交选中组的开发工作和未完任务。" : "转交选中组的业务办理和验收权，原提交人保留署名。"}相关待确认交接将取消，未决事项可能需要重新评估。</p>
        {groups.length > 1 && <p className="text-xs text-amber-700">请逐组交接，最后一组可同步停用账号。</p>}
      </>}
      {recover && request && <>
        <label className="block">待恢复需求
          <select className={inputCls} name="request" value={request.id} onChange={(e) => setSelected(e.target.selectedIndex)}>
            {recoveries.map((item) => <option key={item.id} value={item.id}>{item.id} · {projectName(item.project)} · {item.to ? "等待接手" : "待指定"}</option>)}
          </select>
        </label>
        <p className="text-xs leading-5 break-all">停用原因　{request.reason}</p>
        <p className="rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-800">
          {request.to
            ? `等待 ${users.find((u) => u.id === request.to)?.name || request.to} 确认，截止 ${formatDt(request.expires)}。若已超时，请关闭弹窗并刷新列表。`
            : "请从项目开发成员中指定接手人，不能选择本单业务经办人。候选人本人确认后才会恢复办理。"}
        </p>
      </>}
      {(transfer || (recover && !request?.to)) && (
        targets.length ? <label className="block">接手人
          <select required key={selected} id="handover-target" name="toUser" defaultValue="" className={inputCls}>
            <option value="" disabled>请选择接手人</option>
            {targetOptions(targets)}
          </select>
        </label> : <AdminError error="没有符合该组条件的接手人，请先检查账号角色和项目成员。" />
      )}
      {transfer && canStop && <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={deactivate} onChange={(e) => setDeactivate(e.target.checked)} />
        同时停用原账号并结束全部会话
      </label>}
      {suspend && <>
        <p className="rounded-lg bg-rose-50 p-3 text-rose-800">
          停用后将立即结束 {user.activeSessions || 0} 个会话，暂停该成员负责的新模式需求并撤销相关交接。请在停用后逐单指定接手人。
        </p>
        <p className="text-xs leading-5">涉及 {user.pendingWorkCount || 0} 条开发工作。请先交接旧版需求、业务工作及未完成的内部任务，并确保项目仍有合格成员。成员资格和新模式推荐人配置将同步更新。</p>
        {!!user.businessCount && <AdminError error="请先完成业务工作交接。" />}
        <label className="block">紧急停用原因 *
          <textarea name="reason" required maxLength={150} className={inputCls + " min-h-20 py-2"} placeholder="限 150 字，仅管理员可见" />
        </label>
      </>}
      {action === "toggle" && <p>{stop
        ? `停用后会立即结束 ${user.activeSessions || 0} 个会话，移除项目成员资格，并保留历史署名。`
        : "启用后可重新登录，原项目成员资格需另行配置。"}</p>}
      {(suspend || stop || transfer) && !!involved.length && <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
        停用前请在项目管理中更换负责人、有效代理或推荐开发人员。涉及项目 {involved.map((p) => p.name).join("、")}。
      </p>}
      <AdminError error={error} />
      <div className="flex justify-end gap-2">
        <button type="button" className={secondary} disabled={saving} onClick={onClose}>取消</button>
        <button type="submit" className={stop || suspend || deactivate ? danger : primary} disabled={saving || blocked}>{saving ? "处理中…" : label}</button>
      </div>
    </form>
  );
}
