import React, { useState } from "react";
import {
  BarChart3,
  Bell,
  ChevronLeft,
  ChevronRight,
  FileCheck2,
  FolderKanban,
  GitBranch,
  Inbox,
  KeyRound,
  Layers,
  LogOut,
  Menu,
  Plus,
  Search,
  Settings2,
  Palette,
  SlidersHorizontal,
  Users,
  X,
} from "lucide-react";
import { getUserRoles, publicRoleLabel } from "../lib/workflow-rules";
import type { AppStateData, PageKey } from "../types/demand";
import { UserAvatar } from "./ui-badges";

export const PAGE_META: Record<PageKey, { label: string; Icon: React.ElementType }> = {
  requests: { label: "我的需求", Icon: Inbox },
  team: { label: "开发工作台", Icon: Layers },
  projects: { label: "项目工作台", Icon: FolderKanban },
  scope: { label: "项目范围", Icon: Layers },
  baselines: { label: "范围基线", Icon: FileCheck2 },
  changes: { label: "变更记录", Icon: GitBranch },
  home: { label: "统计趋势", Icon: BarChart3 },
  admin_users: { label: "用户管理", Icon: Users },
  admin_projects: { label: "项目管理", Icon: Settings2 },
  admin_display: { label: "状态与看板", Icon: Palette },
  admin_settings: { label: "运维设置", Icon: SlidersHorizontal },
};

interface AppShellProps {
  data: AppStateData;
  currentPage: PageKey;
  selectedProject: string;
  unreadCount: number;
  onNavigate: (page: PageKey) => void;
  onProjectChange: (pid: string) => void;
  onOpenSearch: () => void;
  onOpenInbox: () => void;
  onOpenCreate: () => void;
  onOpenPassword: () => void;
  onLogout: () => void;
  children: React.ReactNode;
}

export function AppShell({
  data,
  currentPage,
  selectedProject,
  unreadCount,
  onNavigate,
  onProjectChange,
  onOpenSearch,
  onOpenInbox,
  onOpenCreate,
  onOpenPassword,
  onLogout,
  children,
}: AppShellProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileMenu, setProfileMenu] = useState(false);

  const me = data.users.find((u) => u.id === data.me);
  const hasBizWork = data.pages.some((p) => !p.startsWith("admin_"));
  const navPages = data.pages;
  const pageTitle = PAGE_META[currentPage]?.label || "工作台";
  const myRolesText = getUserRoles(me).map(publicRoleLabel).join(" · ");

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200 select-none">
      {/* Brand 栏 */}
      <div className="h-14 px-4 flex items-center justify-between border-b border-slate-100 shrink-0">
        <button
          type="button"
          onClick={() => {
            onNavigate(data.home);
            setMobileOpen(false);
          }}
          className="flex items-center gap-2.5 text-left cursor-pointer min-w-0"
        >
          <img src="/mark.svg" alt="" className="h-7 w-7 shrink-0" />
          {!collapsed && (
            <div className="truncate">
              <span className="block text-sm font-bold tracking-tight text-slate-900 leading-none">
                Flowdesk
              </span>
              <span className="block text-[11px] text-slate-400 mt-1">需求交付平台</span>
            </div>
          )}
        </button>
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-label={collapsed ? "展开侧边栏" : "收起侧边栏"}
          className="hidden lg:grid h-7 w-7 place-items-center rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden h-7 w-7 grid place-items-center rounded-md text-slate-500"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* 主导航 */}
      <div className="flex-1 overflow-y-auto px-2.5 py-4 space-y-6">
        <div>
          {!collapsed && (
            <p className="px-2.5 mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              工作区
            </p>
          )}
          <nav className="space-y-1">
            {navPages.map((key) => {
              const meta = PAGE_META[key];
              if (!meta) return null;
              const active = currentPage === key;
              const Icon = meta.Icon;
              return (
                <button
                  key={key}
                  type="button"
                  data-act="nav"
                  data-val={key}
                  onClick={() => {
                    onNavigate(key);
                    setMobileOpen(false);
                  }}
                  title={collapsed ? meta.label : undefined}
                  className={`w-full flex items-center gap-2.5 px-2.5 h-9 rounded-lg text-[13px] font-medium transition cursor-pointer ${
                    active
                      ? "bg-indigo-50 text-indigo-700 font-semibold"
                      : "text-slate-600 hover:bg-slate-100/80 hover:text-slate-900"
                  }`}
                >
                  <Icon className={`h-4 w-4 shrink-0 ${active ? "text-indigo-600" : "text-slate-400"}`} />
                  {!collapsed && <span className="truncate">{meta.label}</span>}
                </button>
              );
            })}
          </nav>
        </div>

        {/* 项目快捷切换 (存在业务工作台权限时展示) */}
        {hasBizWork && !collapsed && data.projects.length > 0 && (
          <div>
            <p className="px-2.5 mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              项目视图
            </p>
            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => onProjectChange("")}
                className={`w-full flex items-center justify-between px-2.5 h-8 rounded-lg text-xs transition cursor-pointer ${
                  !selectedProject
                    ? "bg-slate-100 text-slate-900 font-semibold"
                    : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                <span className="truncate">全部项目</span>
                <span className="text-[11px] font-mono text-slate-400">{data.requests.length}</span>
              </button>
              {data.projects.map((p) => {
                const count = data.requests.filter((r) => r.project === p.id).length;
                const active = selectedProject === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onProjectChange(p.id)}
                    className={`w-full flex items-center justify-between px-2.5 h-8 rounded-lg text-xs transition cursor-pointer ${
                      active
                        ? "bg-indigo-50/70 text-indigo-700 font-semibold"
                        : "text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <span
                        className={`h-2 w-2 rounded-xs shrink-0 ${
                          p.color === "blue"
                            ? "bg-blue-500"
                            : p.color === "teal"
                              ? "bg-teal-500"
                              : "bg-indigo-500"
                        }`}
                      />
                      <span className="truncate">{p.name}</span>
                    </span>
                    <span className="text-[11px] font-mono text-slate-400">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* 底部个人卡片 */}
      <div className="p-2.5 border-t border-slate-100 relative">
        <button
          type="button"
          onClick={() => setProfileMenu((v) => !v)}
          className="w-full flex items-center gap-2.5 p-2 rounded-xl hover:bg-slate-50 transition text-left cursor-pointer"
        >
          <UserAvatar user={me} />
          {!collapsed && me && (
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-slate-900 truncate">{me.name}</div>
              <div className="text-[11px] text-slate-500 truncate">
                {myRolesText} · {me.team}
              </div>
            </div>
          )}
        </button>

        {profileMenu && me && (
          <div className="absolute bottom-16 left-2.5 right-2.5 bg-white border border-slate-200 rounded-xl shadow-lg p-3 z-40">
            <div className="text-xs font-semibold text-slate-900 flex items-center justify-between gap-2">
              <span>{me.name}</span>
              <code className="text-[10px] font-mono text-slate-400">{data.myUsername || me.id}</code>
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              {myRolesText} · {me.team}
            </div>
            <div className="mt-2.5 pt-2.5 border-t border-slate-100 space-y-1">
              <button
                type="button"
                onClick={() => {
                  setProfileMenu(false);
                  onOpenPassword();
                }}
                className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs text-slate-700 hover:bg-slate-50 font-medium cursor-pointer"
              >
                <KeyRound className="h-3.5 w-3.5 text-slate-500" />
                修改密码
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs text-rose-600 hover:bg-rose-50 font-medium cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                退出登录
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* 桌面侧栏 */}
      <aside className={`hidden lg:block shrink-0 transition-all duration-200 ${collapsed ? "w-16" : "w-56"}`}>
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* 移动端侧栏遮罩 */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/35 backdrop-blur-xs" onClick={() => setMobileOpen(false)} />
          <div className="relative w-64 max-w-[80vw] h-full z-10">{sidebarContent}</div>
        </div>
      )}

      {/* 右侧主内容区 */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 h-14 bg-white/90 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden h-8 w-8 grid place-items-center rounded-lg border border-slate-200 text-slate-600"
              aria-label="打开导航"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline">Flowdesk</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <span className="font-semibold text-slate-900 truncate">{pageTitle}</span>
              {selectedProject && (
                <span className="inline-flex items-center gap-1 text-xs bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-md font-medium">
                  <span className="max-w-[23vw] truncate lg:max-w-64">{data.projects.find((p) => p.id === selectedProject)?.name}</span>
                  <button
                    type="button"
                    onClick={() => onProjectChange("")}
                    className="hover:text-indigo-900 ml-0.5 cursor-pointer"
                    aria-label="清除项目筛选"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              )}
            </div>
          </div>

          {hasBizWork && (
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onOpenSearch}
                className="h-8 px-2.5 sm:w-52 flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 hover:bg-slate-100 text-xs text-slate-500 transition cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  <Search className="h-3.5 w-3.5 text-slate-400" />
                  <span className="hidden sm:inline">搜索单号或需求...</span>
                </span>
                <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono bg-white border border-slate-200 rounded text-slate-400">
                  Ctrl K
                </kbd>
              </button>

              <button
                type="button"
                onClick={onOpenInbox}
                aria-label="工作通知与待办"
                className="relative h-8 w-8 grid place-items-center rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 transition cursor-pointer"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-semibold grid place-items-center">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </button>

              {data.canCreate && data.projects.length > 0 && (
                <button
                  type="button"
                  data-act="new"
                  onClick={onOpenCreate}
                  className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium shadow-xs transition cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>提需求</span>
                </button>
              )}
            </div>
          )}
        </header>

        <main id="main" className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
