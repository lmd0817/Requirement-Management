import React from "react";
import { ArrowRightLeft, X } from "lucide-react";
import { userHasRole } from "../lib/workflow-rules";
import type { RoleName, UserItem } from "../types/demand";

const ROLE_OPTIONS: { value: RoleName; label: string; hint: string }[] = [
  { value: "业务提交人", label: "业务人员", hint: "提需求、补资料、核对验收" },
  { value: "交付负责人", label: "开发人员", hint: "接单评估、拆任务、交付开发" },
  { value: "项目负责人", label: "项目负责人", hint: "指派排期、审批变更、管基线" },
  { value: "系统管理员", label: "系统管理员", hint: "管理平台用户与项目配置" },
];

export type AdminUserModal =
  | { type: "create" }
  | { type: "edit"; user: UserItem }
  | { type: "reset"; user: UserItem }
  | { type: "handover"; user: UserItem }
  | null;

export function AdminUserModalDialog({
  modal,
  users,
  selectedRoles,
  requirePwdChange,
  handoverTarget,
  err,
  saving,
  onClose,
  onToggleRole,
  onRequirePwdChange,
  onHandoverTargetChange,
  onSubmitForm,
  onConfirmHandoverAndDeactivate,
}: {
  modal: AdminUserModal;
  users: UserItem[];
  selectedRoles: RoleName[];
  requirePwdChange: boolean;
  handoverTarget: string;
  err: string;
  saving: boolean;
  onClose: () => void;
  onToggleRole: (r: RoleName) => void;
  onRequirePwdChange: (v: boolean) => void;
  onHandoverTargetChange: (uid: string) => void;
  onSubmitForm: (e: React.FormEvent<HTMLFormElement>) => void;
  onConfirmHandoverAndDeactivate: (transferFirst: boolean) => void;
}) {
  if (!modal) return null;

  const inputCls =
    "w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm focus:outline-none focus:border-indigo-500";

  const activeDevs =
    modal.type === "handover"
      ? users.filter((u) => u.id !== modal.user.id && u.active !== false && userHasRole(u, "交付负责人"))
      : [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-xs" onClick={onClose} />
      <section role="dialog" aria-modal="true" className="relative bg-white rounded-2xl border border-slate-200 shadow-2xl z-10 w-full max-w-md max-h-[90vh] flex flex-col overflow-hidden">
        <header className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
          <h2 className="text-base font-bold text-slate-900">
            {modal.type === "create"
              ? "新建平台账号"
              : modal.type === "edit"
                ? `编辑用户 · ${modal.user.name}`
                : modal.type === "reset"
                  ? `重置密码 · ${modal.user.name}`
                  : `工作交接与停用 · ${modal.user.name}`}
          </h2>
          <button type="button" onClick={onClose} className="h-8 w-8 grid place-items-center rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </header>

        {modal.type === "handover" ? (
          <div className="p-6 space-y-4 overflow-y-auto text-sm">
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-800 space-y-1">
              <p className="font-semibold flex items-center gap-1.5">
                <ArrowRightLeft className="h-3.5 w-3.5" />
                检测到 {modal.user.name} 名下仍有 {modal.user.pendingWorkCount} 项未闭环单据/任务
              </p>
              <p>建议指定一名接手人一键批量转交后再停用账号, 避免项目进度中断。</p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">批量转交给接手人</label>
              <select
                value={handoverTarget}
                onChange={(e) => onHandoverTargetChange(e.target.value)}
                className={inputCls}
              >
                <option value="">请选择已启用的开发人员</option>
                {activeDevs.map((u) => (
                  <option key={u.id} value={u.id}>{u.name} · {u.team}</option>
                ))}
              </select>
            </div>

            {err && <p className="text-xs text-rose-600 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{err}</p>}

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => onConfirmHandoverAndDeactivate(false)}
                className="h-9 px-3 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                暂不转交, 仅停用
              </button>
              <button
                type="button"
                disabled={saving || !handoverTarget}
                onClick={() => onConfirmHandoverAndDeactivate(true)}
                className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {saving ? "处理中..." : "批量转交并停用"}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={onSubmitForm} className="p-6 space-y-4 overflow-y-auto">
            {modal.type === "create" && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">登录账号 (小写字母/数字) *</label>
                <input name="username" required placeholder="例如: zhangsan" className={inputCls} />
              </div>
            )}
            {modal.type !== "reset" && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">姓名 *</label>
                  <input name="name" required defaultValue={modal.type === "edit" ? modal.user.name : ""} className={inputCls} />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">承担角色 (支持一人多角) *</label>
                  <div className="grid grid-cols-1 gap-2">
                    {ROLE_OPTIONS.map((opt) => {
                      const checked = selectedRoles.includes(opt.value);
                      return (
                        <label key={opt.value} className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition ${checked ? "bg-indigo-50/70 border-indigo-300" : "bg-white border-slate-200 hover:bg-slate-50"}`}>
                          <input type="checkbox" checked={checked} onChange={() => onToggleRole(opt.value)} className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500" />
                          <span className="text-xs">
                            <strong className="block text-slate-900">{opt.label}</strong>
                            <span className="text-slate-500">{opt.hint}</span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">所属部门 / 交付团队 *</label>
                  <input name="team" required defaultValue={modal.type === "edit" ? modal.user.team : ""} placeholder="例如: 财务部 / 数据产品组" className={inputCls} />
                </div>
              </>
            )}
            {modal.type !== "edit" && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {modal.type === "create" ? "初始密码 (至少 6 位) *" : "新密码 (至少 6 位) *"}
                  </label>
                  <input name="password" type="password" required minLength={6} className={inputCls} />
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input type="checkbox" checked={requirePwdChange} onChange={(e) => onRequirePwdChange(e.target.checked)} className="rounded border-slate-300 text-indigo-600" />
                  <span>要求该用户下次登录时必须修改密码</span>
                </label>
              </>
            )}

            {err && <p className="text-xs text-rose-600 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{err}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={onClose} className="h-9 px-4 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 cursor-pointer">
                取消
              </button>
              <button type="submit" disabled={saving} className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer">
                {saving ? "保存中..." : "确认保存"}
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
