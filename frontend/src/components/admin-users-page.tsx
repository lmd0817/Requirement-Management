import { useCallback, useEffect, useState } from "react";
import { KeyRound, Plus, RefreshCw, Search, Shield, UserCheck, UserX } from "lucide-react";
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
  const [loadError, setLoadError] = useState(false);
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [modal, setModal] = useState<AdminUserModal | null>(null);
  const [filter, setFilter] = useState("");

  const loadOverview = useCallback(async () => {
    setLoadError(false);
    try {
      setOverview(await apiRequest<OverviewResponse>("admin/overview"));
    } catch {
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const users = overview?.users || [];
  const filtered = users.filter((u) => {
    if (roleFilter && !userHasRole(u, roleFilter)) return false;
    if (filter === "active" && u.active === false) return false;
    if (filter === "disabled" && u.active !== false) return false;
    if (filter === "reset" && !u.mustChangePassword) return false;
    if (filter === "recovery" && !u.recoveryRequests?.length) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    const roleText = getUserRoles(u).map(publicRoleLabel).join(" ");
    return `${u.name} ${u.username || ""} ${u.team} ${roleText}`.toLowerCase().includes(q);
  });

  async function refresh() {
    await loadOverview();
    await onChanged();
  }

  const recoveryCount = users.reduce((count, u) => count + (u.recoveryRequests?.length || 0), 0);

  if (loadError && !overview) return (
    <p role="alert" className="text-sm text-slate-600">
      用户列表加载失败。<button className="text-indigo-600 underline" onClick={loadOverview}>重试</button>
    </p>
  );
  if (!overview) return <p role="status" className="text-sm text-slate-500">正在加载用户列表…</p>;

  return (
    <div className="space-y-5">
      {loadError && <p role="alert" className="text-sm text-amber-700">
        列表刷新失败，当前显示上次加载的资料。
        <button className="underline" onClick={loadOverview}>重新加载</button>
      </p>}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            用户与权限管理
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            设置账号与角色，按项目交接业务和开发工作。
          </p>
        </div>
        <button
          type="button"
          onClick={() => setModal({ type: "create" })}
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

      {!!recoveryCount && (
        <div className="flex flex-wrap justify-between items-center gap-2 rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-900">
          <span>有 {recoveryCount} 条暂停办理的需求，需指定接手人或等待确认。</span>
          <button type="button" className="text-xs underline cursor-pointer" onClick={() => {
            setRoleFilter(""); setQuery(""); setFilter("recovery");
          }}>查看待恢复账号</button>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="p-3.5 border-b border-slate-100 flex flex-wrap items-center gap-2.5">
          <div className="relative w-full sm:w-64">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              aria-label="搜索用户"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索姓名、账号或部门..."
              className="w-full h-8 pl-8 pr-3 rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white text-xs"
            />
          </div>
          <select
            aria-label="筛选角色"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
          >
            <option value="">全部角色</option>
            {["业务提交人", "交付负责人", "项目负责人", "系统管理员"].map((r) => (
              <option key={r} value={r}>{publicRoleLabel(r)}</option>
            ))}
          </select>
          <select aria-label="筛选账号状态" value={filter} onChange={(e) => setFilter(e.target.value)} className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700">
            <option value="">全部状态</option><option value="active">已启用</option><option value="disabled">已停用</option>
            <option value="reset">待改密</option><option value="recovery">待恢复</option>
          </select>
          <button type="button" onClick={loadOverview} className="ml-auto inline-flex items-center gap-1.5 h-8 px-2 text-xs text-slate-600 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
            <RefreshCw className="size-3" />刷新列表
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse max-lg:block">
            <thead className="max-lg:sr-only">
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
            <tbody className="divide-y divide-slate-100 text-sm max-lg:block">
              {filtered.map((u) => {
                const active = u.active !== false;
                const isSelf = u.id === meId;
                const hasWork = !!u.workloads?.length;
                const paused = !!u.recoveryRequests?.length;
                const roles = getUserRoles(u);
                return (
                  <tr key={u.id} className="hover:bg-slate-50/80 max-lg:block max-lg:p-3 max-lg:break-all max-lg:[&>td]:block max-lg:[&>td]:p-1">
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
                    <td className="py-3 px-3 text-xs tabular-nums text-slate-600 whitespace-nowrap">
                      {paused ? <span className="text-amber-700">待恢复 {u.recoveryRequests?.length}</span> : hasWork
                        ? <span>业务 {u.businessCount || 0} · 开发 {u.pendingWorkCount || 0}</span>
                        : <span><span className="lg:hidden">在办工作 </span>—</span>}
                    </td>
                    <td className="py-3 px-3 text-xs tabular-nums text-slate-500"><span className="lg:hidden">在线会话 </span>{u.activeSessions || 0}</td>
                    <td className="py-3 pl-3 pr-4">
                      <div className="flex flex-wrap justify-start lg:justify-end gap-1.5 text-xs whitespace-nowrap [&>button]:cursor-pointer [&>button]:px-2 [&>button]:py-1.5 [&>button]:rounded-md">
                        {!paused && <button type="button" className="border border-slate-200 hover:bg-slate-50"
                          onClick={() => setModal({ type: "edit", user: u })}>编辑</button>}
                        {!isSelf && active && <button type="button" className="inline-flex items-center gap-1 border border-slate-200 hover:bg-slate-50"
                          onClick={() => setModal({ type: "reset", user: u })}><KeyRound className="size-3" />改密</button>}
                        {hasWork && <button type="button" className="bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
                          onClick={() => setModal({ type: "handover", user: u })}>工作交接</button>}
                        {paused && <button type="button" className="bg-amber-50 text-amber-800 hover:bg-amber-100"
                          onClick={() => setModal({ type: "recover", user: u })}>恢复办理</button>}
                        {active && !isSelf && !!u.pendingWorkCount && <button type="button" className="bg-rose-50 text-rose-700 hover:bg-rose-100"
                          onClick={() => setModal({ type: "suspend", user: u })}>紧急停用</button>}
                        {!isSelf && !paused && !hasWork && (
                          <button type="button" onClick={() => setModal({ type: "toggle", user: u })}
                            className={`inline-flex items-center gap-1 ${active ? "bg-rose-50 text-rose-700 hover:bg-rose-100" : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"}`}>
                            {active ? <><UserX className="size-3" />停用</> : <><UserCheck className="size-3" />启用</>}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!filtered.length && <p role="status" className="p-6 text-center text-sm text-slate-600">未找到匹配的用户，请修改筛选条件。</p>}
        </div>
      </div>

      {modal && <AdminUserModalDialog modal={modal} users={users} projects={overview.projects} meId={meId}
        onClose={() => setModal(null)} onRefresh={refresh} onToast={onToast} />}
    </div>
  );
}
