import { useCallback, useEffect, useState } from "react";
import { FolderKanban, Pencil, Plus, Trash2 } from "lucide-react";
import { ApiError, apiRequest } from "../lib/api-client";
import { todayKey, userHasRole } from "../lib/workflow-rules";
import type { ProjectItem, UserItem } from "../types/demand";
import { modeLabel } from "./work-status";
import { AdminDialog } from "./admin-dialog";
import { AdminProjectEditor } from "./admin-project-editor";

interface AdminProjectRow extends ProjectItem {
  requestCount?: number;
  baselineCount?: number;
}

interface OverviewResponse {
  allowCascade: boolean;
  users: UserItem[];
  projects: AdminProjectRow[];
}

export function AdminProjectsPage({
  onChanged,
  onToast,
}: {
  onChanged: () => Promise<void>;
  onToast: (msg: string) => void;
}) {
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [editing, setEditing] = useState<(AdminProjectRow & { isNew?: boolean }) | null>(null);
  const [deleting, setDeleting] = useState<AdminProjectRow | null>(null);
  const [confirmCascade, setConfirmCascade] = useState(false);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);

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

  const users = (overview?.users || []).filter((u) => u.active !== false);
  const devs = users.filter((u) => userHasRole(u, "交付负责人"));
  const projects = overview?.projects || [];
  const canAssign = devs.length > 0;
  const allowCascade = overview?.allowCascade === true;

  async function handleSubmit(draft: ProjectItem) {
    if (!editing || saving) return;
    setSaving(true);
    setErr("");
    const { id, name, color, team, owner, manager, proxy, proxyUntil, mode, members, hours, transferHours } = draft;
    try {
      await apiRequest("admin/projects", {
        id, name, color, team, owner, manager, proxy, proxyUntil, mode, members, hours, transferHours,
        version: editing.isNew ? undefined : editing.version,
      });
      onToast(editing.isNew ? "新项目已创建" : "项目规则已发布");
      setEditing(null);
      await loadOverview();
      await onChanged().catch(() => onToast("发布成功，请刷新工作台查看最新配置。"));
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) await loadOverview();
      setErr(error instanceof Error ? error.message : "发布失败，请重试");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleting || saving) return;
    const hasData = (deleting.requestCount || 0) > 0 || (deleting.baselineCount || 0) > 0;
    if (hasData && !allowCascade) return;
    if (hasData && !confirmCascade) {
      setErr("请先勾选确认清理该项目关联的需求与范围基线");
      return;
    }
    setSaving(true);
    setErr("");
    try {
      await apiRequest("admin/projects/delete", {
        id: deleting.id,
        version: deleting.version,
        force: hasData ? confirmCascade : false,
      });
      onToast(`项目「${deleting.name}」已删除`);
      setDeleting(null);
      setConfirmCascade(false);
      await loadOverview();
      await onChanged().catch(() => onToast("删除成功，请刷新工作台查看最新配置。"));
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setDeleting(null);
        onToast(error.message);
        void loadOverview();
        return;
      }
      setErr(error instanceof Error ? error.message : "删除失败");
    } finally {
      setSaving(false);
    }
  }

  if (loadError) return (
    <p role="alert" className="text-sm text-slate-600">
      项目列表加载失败。<button className="text-indigo-600 underline" onClick={loadOverview}>重试</button>
    </p>
  );
  if (!overview) return <p role="status" className="text-sm text-slate-500">正在加载项目列表…</p>;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            项目与团队配置
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            按项目选择协作模式与接单成员。{!allowCascade && "仅可删除没有需求和基线的空项目。"}
          </p>
        </div>
        <button
          type="button"
          disabled={!canAssign}
          onClick={() => {
            setErr("");
            setEditing({
              id: "",
              name: "",
              color: "blue",
              team: "",
              owner: "",
              manager: "",
              mode: "direct",
              members: devs.length === 1 ? [devs[0].id] : [],
              hours: 24,
              transferHours: 24,
              proxy: "",
              proxyUntil: "",
              effectiveManager: "",
              isNew: true,
            });
          }}
          className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold shadow-xs cursor-pointer"
        >
          <Plus className="h-4 w-4" />新建项目
        </button>
      </div>

      {(!canAssign || !projects.length) && (
        <p className="p-5 text-sm text-slate-600 bg-white rounded-xl border border-slate-200">
          {canAssign ? "暂无接收项目。新建项目后，业务人员即可向该项目提交需求。" : "请先在用户管理中配置已启用的开发人员，再新建项目。"}
        </p>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {projects.map((p) => {
          const mgr = overview?.users.find((u) => u.id === p.manager);
          const proxy = overview.users.find((u) => u.id === p.proxy);
          const owner = overview?.users.find((u) => u.id === p.owner);
          const protectedProject = !allowCascade && Boolean(p.requestCount || p.baselineCount);
          return (
            <article key={p.id} className="min-w-0 bg-white rounded-xl border border-slate-200 p-4 space-y-4 break-all">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="size-10 rounded-xl bg-indigo-50 text-indigo-600 hidden sm:grid place-items-center shrink-0">
                    <FolderKanban className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <h2 title={p.name} className="text-base font-bold text-slate-900 truncate">{p.name}</h2>
                    <span className="text-xs font-mono text-slate-500">{p.id}</span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setErr("");
                      setEditing(p);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs text-slate-600 cursor-pointer"
                  >
                    <Pencil className="h-3 w-3" />配置
                  </button>
                  <button
                    type="button"
                    aria-label={`删除项目 ${p.name}`}
                    disabled={protectedProject}
                    title={protectedProject ? "项目已有需求或基线，无法删除" : "删除项目"}
                    onClick={() => {
                      setErr("");
                      setConfirmCascade(false);
                      setDeleting(p);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-rose-200 bg-rose-50/70 hover:bg-rose-100 disabled:opacity-50 disabled:cursor-not-allowed text-xs text-rose-700 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />删除
                  </button>
                </div>
              </div>

              <div className="space-y-2 pt-3 border-t border-slate-100 text-xs">
                <div className="flex justify-between">
                  <span className="text-indigo-700 font-semibold">{modeLabel(p.mode)} · V{p.version}</span>
                  <span className="text-slate-600">{p.openCount || 0} 条在办</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">负责交付团队</span>
                  <span className="font-medium text-slate-800">{p.team}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">项目负责人</span>
                  <span className="font-medium text-slate-800">{mgr?.name || p.manager || "未指定"}</span>
                </div>
                {proxy && <div className="flex justify-between gap-2 text-amber-700">
                  <span>{p.proxyUntil < todayKey() ? "代理已过期" : "代理至 " + p.proxyUntil}</span>
                  <span>{proxy.name}</span>
                </div>}
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">{p.mode === "legacy" ? "默认开发人员" : `${p.members.length} 位成员 · 推荐开发`}</span>
                  <span className="font-medium text-slate-800">{owner?.name || p.owner || "未指定"}</span>
                </div>
                <div className="flex justify-between pt-2 border-t border-slate-100">
                  <span className="text-slate-500">关联需求 / 基线</span>
                  <span className="font-semibold text-indigo-600 tabular-nums">
                    {p.requestCount || 0} 条 · {p.baselineCount || 0} 份
                  </span>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {editing && <AdminProjectEditor original={editing} users={overview.users} error={err} saving={saving}
        onSave={handleSubmit} onClose={() => setEditing(null)} />}

      {deleting && (
        <AdminDialog title={`删除项目 · ${deleting.name}`} busy={saving} onClose={() => setDeleting(null)}>
            <div className="p-6 space-y-4 text-sm">
              <p className="text-slate-600">
                确定要删除项目 <strong className="text-slate-900">{deleting.name}</strong> （{deleting.id}）吗？
              </p>

              {allowCascade && ((deleting.requestCount || 0) > 0 || (deleting.baselineCount || 0) > 0) && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 space-y-2.5 text-xs text-rose-800">
                  <p className="font-semibold">
                    该项目下目前存在 {deleting.requestCount || 0} 条需求单和 {deleting.baselineCount || 0} 份范围基线，删除后不可恢复。
                  </p>
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmCascade}
                      onChange={(e) => setConfirmCascade(e.target.checked)}
                      className="mt-0.5 rounded border-rose-300 text-rose-600 focus:ring-rose-500"
                    />
                    <span>我确认连同关联的所有需求、基线及孤立附件一并删除</span>
                  </label>
                </div>
              )}

              {err && <p className="text-xs text-rose-600 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{err}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" disabled={saving} onClick={() => setDeleting(null)} className="h-9 px-4 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 cursor-pointer">
                  取消
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleDelete}
                  className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                >
                  {saving ? "删除中..." : "确认删除"}
                </button>
              </div>
            </div>
        </AdminDialog>
      )}
    </div>
  );
}
