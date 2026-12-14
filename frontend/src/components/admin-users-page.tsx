import React, { useCallback, useEffect, useState } from "react";
import { KeyRound, Plus, Search, Shield, UserCheck, UserX } from "lucide-react";
import { apiRequest } from "../lib/api-client";
import { getUserRoles, publicRoleLabel, userHasRole } from "../lib/workflow-rules";
import type { ProjectItem, RoleName, UserItem } from "../types/demand";
import { type AdminUserModal, AdminUserModalDialog } from "./admin-user-modals";
import { UserAvatar } from "./ui-badges";

interface OverviewResponse {
  users: UserItem[];
  projects: (ProjectItem & { requestCount?: number })[];
  roles: RoleName[];
}

export function AdminUsersPage({
  meId,
  onChanged,
  onToast,
}: {
  meId: string;
  onChanged: () => Promise<void>;
  onToast: (msg: string) => void;
}) {
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [modal, setModal] = useState<AdminUserModal>(null);
  const [selectedRoles, setSelectedRoles] = useState<RoleName[]>(["业务提交人"]);
  const [requirePwdChange, setRequirePwdChange] = useState(true);
  const [handoverTarget, setHandoverTarget] = useState("");
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);

  const loadOverview = useCallback(async () => {
    const res = await apiRequest<OverviewResponse>("admin/overview");
    setOverview(res);
  }, []);

  useEffect(() => {
    loadOverview().catch(() => {});
  }, [loadOverview]);

  const users = overview?.users || [];
  const filtered = users.filter((u) => {
    if (roleFilter && !userHasRole(u, roleFilter)) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    const roleText = getUserRoles(u).join(" ");
    return `${u.name} ${u.username || ""} ${u.team} ${roleText}`.toLowerCase().includes(q);
  });

  function toggleRole(r: RoleName) {
    setSelectedRoles((prev) =>
      prev.includes(r) ? prev.filter((x) => x !== r) : [...prev, r],
    );
  }

  async function deactivateUser(u: UserItem) {
    await apiRequest("admin/users/update", {
      id: u.id,
      name: u.name,
      roles: getUserRoles(u),
      team: u.team,
      active: false,
    });
  }

  async function handleToggleActiveClick(u: UserItem) {
    if (u.active === false) {
      try {
        await apiRequest("admin/users/update", {
          id: u.id,
          name: u.name,
          roles: getUserRoles(u),
          team: u.team,
          active: true,
        });
        await loadOverview();
        await onChanged();
        onToast(`已重新启用 ${u.name}`);
      } catch (e) {
        onToast(e instanceof Error ? e.message : "操作失败");
      }
      return;
    }

    if ((u.pendingWorkCount || 0) > 0) {
      const firstDev = users.find((x) => x.id !== u.id && x.active !== false && userHasRole(x, "交付负责人"));
      setHandoverTarget(firstDev?.id || "");
      setErr("");
      setModal({ type: "handover", user: u });
      return;
    }

    try {
      await deactivateUser(u);
      await loadOverview();
      await onChanged();
      onToast(`已停用 ${u.name} 并清理在线会话`);
    } catch (e) {
      onToast(e instanceof Error ? e.message : "操作失败");
    }
  }

  async function confirmHandoverAndDeactivate(transferFirst: boolean) {
    if (modal?.type !== "handover" || saving) return;
    setSaving(true);
    setErr("");
    try {
      let msg = `已停用 ${modal.user.name}`;
      if (transferFirst) {
        const res = await apiRequest<{ transferredRequests: number }>("admin/users/handover", {
          fromUser: modal.user.id,
          toUser: handoverTarget,
        });
        msg = `已将 ${res.transferredRequests} 条在办单据转交并停用 ${modal.user.name}`;
      }
      await deactivateUser(modal.user);
      setModal(null);
      await loadOverview();
      await onChanged();
      onToast(msg);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "交接停用失败");
    } finally {
      setSaving(false);
    }
  }

  async function submitModal(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!modal || modal.type === "handover" || saving) return;
    if (modal.type !== "reset" && selectedRoles.length === 0) {
      setErr("请至少选择一个平台角色");
      return;
    }
    setSaving(true);
    setErr("");
    const fd = new FormData(e.currentTarget);
    const body = Object.fromEntries(fd.entries());
    try {
      if (modal.type === "create") {
        await apiRequest("admin/users", { ...body, roles: selectedRoles, mustChangePassword: requirePwdChange });
        onToast("新账号已创建");
      } else if (modal.type === "edit") {
        await apiRequest("admin/users/update", {
          ...body,
          id: modal.user.id,
          roles: selectedRoles,
          active: modal.user.active !== false,
        });
        onToast("用户信息与多角色已更新");
      } else if (modal.type === "reset") {
        await apiRequest("admin/users/reset-password", {
          id: modal.user.id,
          password: body.password,
          mustChangePassword: requirePwdChange,
        });
        onToast(`已重置 ${modal.user.name} 的密码`);
      }
      setModal(null);
      await loadOverview();
      await onChanged();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            用户与权限管理
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            支持一人多角、首次登录强制改密, 停用成员时可一键批量转交名下在办单据。
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setErr("");
            setSelectedRoles(["业务提交人"]);
            setRequirePwdChange(true);
            setModal({ type: "create" });
          }}
          className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs cursor-pointer"
        >
          <Plus className="h-4 w-4" />新建账号
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <span className="text-xs text-slate-500">账号总数</span>
          <strong className="block text-2xl font-bold text-slate-900 tabular-nums mt-1">{users.length}</strong>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <span className="text-xs text-slate-500">已启用</span>
          <strong className="block text-2xl font-bold text-emerald-600 tabular-nums mt-1">
            {users.filter((u) => u.active !== false).length}
          </strong>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <span className="text-xs text-slate-500">已停用</span>
          <strong className="block text-2xl font-bold text-slate-400 tabular-nums mt-1">
            {users.filter((u) => u.active === false).length}
          </strong>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <span className="text-xs text-slate-500">当前活跃会话</span>
          <strong className="block text-2xl font-bold text-indigo-600 tabular-nums mt-1">
            {users.reduce((n, u) => n + (u.activeSessions || 0), 0)}
          </strong>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="p-3.5 border-b border-slate-100 flex flex-wrap items-center gap-2.5">
          <div className="relative w-full sm:w-64">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索姓名、账号或部门..."
              className="w-full h-8 pl-8 pr-3 rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white text-xs"
            />
          </div>
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
          >
            <option value="">全部角色</option>
            {["业务提交人", "交付负责人", "项目负责人", "系统管理员"].map((r) => (
              <option key={r} value={r}>{publicRoleLabel(r)}</option>
            ))}
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-2.5 pl-4 pr-3">姓名 / 登录账号</th>
                <th className="py-2.5 px-3">承担角色</th>
                <th className="py-2.5 px-3">部门 / 团队</th>
                <th className="py-2.5 px-3">状态</th>
                <th className="py-2.5 px-3">在办单据</th>
                <th className="py-2.5 px-3">在线</th>
                <th className="py-2.5 pl-3 pr-4 text-right">管理操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.map((u) => {
                const active = u.active !== false;
                const isSelf = u.id === meId;
                const roles = getUserRoles(u);
                return (
                  <tr key={u.id} className="hover:bg-slate-50/80">
                    <td className="py-3 pl-4 pr-3">
                      <div className="flex items-center gap-2.5">
                        <UserAvatar user={u} />
                        <div>
                          <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                            {u.name}
                            {isSelf && <span className="px-1.5 py-0.5 text-[10px] rounded bg-indigo-50 text-indigo-600">当前</span>}
                            {u.mustChangePassword && <span className="px-1.5 py-0.5 text-[10px] rounded bg-amber-50 text-amber-700">待改密</span>}
                          </div>
                          <div className="text-[11px] font-mono text-slate-400">{u.username || u.id}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex flex-wrap gap-1">
                        {roles.map((role) => (
                          <span key={role} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-medium">
                            {role === "系统管理员" && <Shield className="h-3 w-3 text-indigo-600" />}
                            {publicRoleLabel(role)}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-xs text-slate-600">{u.team}</td>
                    <td className="py-3 px-3 text-xs">
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${active ? "bg-emerald-500" : "bg-slate-400"}`} />
                        {active ? "启用" : "停用"}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-xs tabular-nums text-slate-600">{u.pendingWorkCount || 0}</td>
                    <td className="py-3 px-3 text-xs tabular-nums text-slate-500">{u.activeSessions || 0}</td>
                    <td className="py-3 pl-3 pr-4 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => {
                          setErr("");
                          setSelectedRoles(getUserRoles(u) as RoleName[]);
                          setModal({ type: "edit", user: u });
                        }}
                        className="px-2.5 py-1 rounded-md border border-slate-200 hover:bg-slate-50 text-xs text-slate-700 cursor-pointer"
                      >
                        编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => { setErr(""); setRequirePwdChange(true); setModal({ type: "reset", user: u }); }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 hover:bg-slate-50 text-xs text-slate-700 cursor-pointer"
                      >
                        <KeyRound className="h-3 w-3" />改密
                      </button>
                      {!isSelf && (
                        <button
                          type="button"
                          onClick={() => handleToggleActiveClick(u)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${active ? "bg-rose-50 text-rose-700 hover:bg-rose-100" : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"}`}
                        >
                          {active ? <><UserX className="h-3 w-3" />停用</> : <><UserCheck className="h-3 w-3" />启用</>}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <AdminUserModalDialog
        modal={modal}
        users={users}
        selectedRoles={selectedRoles}
        requirePwdChange={requirePwdChange}
        handoverTarget={handoverTarget}
        err={err}
        saving={saving}
        onClose={() => setModal(null)}
        onToggleRole={toggleRole}
        onRequirePwdChange={setRequirePwdChange}
        onHandoverTargetChange={setHandoverTarget}
        onSubmitForm={submitModal}
        onConfirmHandoverAndDeactivate={confirmHandoverAndDeactivate}
      />
    </div>
  );
}
