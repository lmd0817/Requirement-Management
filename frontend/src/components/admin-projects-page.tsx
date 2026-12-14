import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, FolderKanban, Pencil, Plus, Trash2, X } from "lucide-react";
import { apiRequest } from "../lib/api-client";
import { userHasRole } from "../lib/workflow-rules";
import type { ProjectItem, UserItem } from "../types/demand";

interface AdminProjectRow extends ProjectItem {
  requestCount?: number;
  baselineCount?: number;
}

interface OverviewResponse {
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
  const [editing, setEditing] = useState<(AdminProjectRow & { isNew?: boolean }) | null>(null);
  const [deleting, setDeleting] = useState<AdminProjectRow | null>(null);
  const [confirmCascade, setConfirmCascade] = useState(false);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);

  const loadOverview = useCallback(async () => {
    const res = await apiRequest<OverviewResponse>("admin/overview");
    setOverview(res);
  }, []);

  useEffect(() => {
    loadOverview().catch(() => {});
  }, [loadOverview]);

  const users = (overview?.users || []).filter((u) => u.active !== false);
  const managers = users.filter((u) => userHasRole(u, "项目负责人"));
  const devs = users.filter((u) => userHasRole(u, "交付负责人"));
  const projects = overview?.projects || [];

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editing || saving) return;
    setSaving(true);
    setErr("");
    const fd = new FormData(e.currentTarget);
    const body = Object.fromEntries(fd.entries());
    try {
      await apiRequest("admin/projects", {
        ...body,
        id: editing.isNew ? body.id : editing.id,
      });
      onToast(editing.isNew ? "新项目已创建" : "项目配置已更新");
      setEditing(null);
      await loadOverview();
      await onChanged();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleting || saving) return;
    const hasData = (deleting.requestCount || 0) > 0 || (deleting.baselineCount || 0) > 0;
    if (hasData && !confirmCascade) {
      setErr("请先勾选确认清理该项目关联的需求与范围基线");
      return;
    }
    setSaving(true);
    setErr("");
    try {
      await apiRequest("admin/projects/delete", {
        id: deleting.id,
        force: hasData ? confirmCascade : false,
      });
      onToast(`项目「${deleting.name}」已删除`);
      setDeleting(null);
      setConfirmCascade(false);
      await loadOverview();
      await onChanged();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "删除失败");
    } finally {
      setSaving(false);
    }
  }

  const inputCls =
    "w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm focus:outline-none focus:border-indigo-500";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            项目与团队配置
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            管理平台承接项目, 支持新增、配置负责人/交付团队以及安全删除项目。
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setErr("");
            setEditing({
              id: "",
              name: "",
              color: "blue",
              team: "",
              owner: devs[0]?.id || "",
              manager: managers[0]?.id || "",
              isNew: true,
            });
          }}
          className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs cursor-pointer"
        >
          <Plus className="h-4 w-4" />新建项目
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {projects.map((p) => {
          const mgr = overview?.users.find((u) => u.id === p.manager);
          const owner = overview?.users.find((u) => u.id === p.owner);
          return (
            <article key={p.id} className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="h-10 w-10 rounded-xl bg-indigo-50 text-indigo-600 grid place-items-center shrink-0">
                    <FolderKanban className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-base font-bold text-slate-900 truncate">{p.name}</h2>
                    <span className="text-xs font-mono text-slate-400">{p.id}</span>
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
                    onClick={() => {
                      setErr("");
                      setConfirmCascade(false);
                      setDeleting(p);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-rose-200 bg-rose-50/70 hover:bg-rose-100 text-xs text-rose-700 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />删除
                  </button>
                </div>
              </div>

              <div className="space-y-2 pt-3 border-t border-slate-100 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">负责交付团队</span>
                  <span className="font-medium text-slate-800">{p.team}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">项目负责人</span>
                  <span className="font-medium text-slate-800">{mgr?.name || p.manager}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">默认开发跟进人</span>
                  <span className="font-medium text-slate-800">{owner?.name || p.owner}</span>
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

      {/* 编辑 / 新建弹窗 */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-xs" onClick={() => setEditing(null)} />
          <section role="dialog" aria-modal="true" className="relative bg-white rounded-2xl border border-slate-200 shadow-2xl z-10 w-full max-w-md overflow-hidden">
            <header className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                {editing.isNew ? "新建接收项目" : `编辑项目 · ${editing.name}`}
              </h2>
              <button type="button" onClick={() => setEditing(null)} className="h-8 w-8 grid place-items-center rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </header>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              {editing.isNew && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">项目英文标识 *</label>
                  <input name="id" required placeholder="例如: hr-portal" className={inputCls} />
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">项目名称 *</label>
                <input name="name" required defaultValue={editing.name} placeholder="例如: 人力资源数字化" className={inputCls} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">负责交付团队 *</label>
                <input name="team" required defaultValue={editing.team} placeholder="例如: 数据产品组" className={inputCls} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">项目负责人 *</label>
                <select name="manager" required defaultValue={editing.manager} className={inputCls}>
                  {managers.map((u) => (
                    <option key={u.id} value={u.id}>{u.name} · {u.team}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">默认开发负责人 *</label>
                <select name="owner" required defaultValue={editing.owner} className={inputCls}>
                  {devs.map((u) => (
                    <option key={u.id} value={u.id}>{u.name} · {u.team}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">标识色</label>
                <select name="color" defaultValue={editing.color} className={inputCls}>
                  <option value="blue">科技蓝</option>
                  <option value="teal">青绿色</option>
                  <option value="purple">靛紫色</option>
                </select>
              </div>

              {err && <p className="text-xs text-rose-600 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{err}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditing(null)} className="h-9 px-4 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 cursor-pointer">
                  取消
                </button>
                <button type="submit" disabled={saving} className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer">
                  {saving ? "保存中..." : "确认保存"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* 安全删除确认弹窗 */}
      {deleting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-xs" onClick={() => setDeleting(null)} />
          <section role="dialog" aria-modal="true" className="relative bg-white rounded-2xl border border-slate-200 shadow-2xl z-10 w-full max-w-md overflow-hidden">
            <header className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2 text-rose-700">
                <AlertTriangle className="h-4 w-4" />
                <h2 className="text-base font-bold">删除项目 · {deleting.name}</h2>
              </div>
              <button type="button" onClick={() => setDeleting(null)} className="h-8 w-8 grid place-items-center rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </header>

            <div className="p-6 space-y-4 text-sm">
              <p className="text-slate-600">
                确定要删除项目 <strong className="text-slate-900">{deleting.name}</strong> ({deleting.id}) 吗?
              </p>

              {((deleting.requestCount || 0) > 0 || (deleting.baselineCount || 0) > 0) && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 space-y-2.5 text-xs text-rose-800">
                  <p className="font-semibold">
                    风险提示: 该项目下目前存在 {deleting.requestCount || 0} 条需求单和 {deleting.baselineCount || 0} 份范围基线, 删除后不可恢复。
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
                <button type="button" onClick={() => setDeleting(null)} className="h-9 px-4 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 cursor-pointer">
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
          </section>
        </div>
      )}
    </div>
  );
}
