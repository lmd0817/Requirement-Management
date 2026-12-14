import { useCallback, useEffect, useRef, useState } from "react";
import { AdminProjectsPage } from "./components/admin-projects-page";
import { AdminSettingsPage } from "./components/admin-settings-page";
import { AdminUsersPage } from "./components/admin-users-page";
import { AppOverlays } from "./components/app-overlays";
import { AppShell } from "./components/app-shell";
import { AuthPage } from "./components/auth-page";
import { BaselinesPage } from "./components/baselines-page";
import { type ModalSpec } from "./components/command-modal";
import { DashboardView } from "./components/dashboard-view";
import { ChangesPage, ProjectScopePage } from "./components/scope-pages";
import { WorkspaceBoard } from "./components/workspace-board";
import { apiRequest, fetchWorkspaceState, getToken, setToken } from "./lib/api-client";
import {
  buildHashUrl,
  countMyTodos,
  loadDesktopNotify,
  loadReadMap,
  notifyDesktopIfPermitted,
  parseHashRoute,
  saveDesktopNotify,
  saveReadMap,
} from "./lib/url-notify";
import type { AppStateData, AttachmentItem, PageKey } from "./types/demand";

export function App() {
  const [data, setData] = useState<AppStateData | null>(null);
  const [loginNotice, setLoginNotice] = useState("");
  const [booting, setBooting] = useState(true);

  const [page, setPage] = useState<PageKey>("requests");
  const [selectedProject, setSelectedProject] = useState("");
  const [viewMode, setViewMode] = useState<"list" | "kanban">("list");
  const [detailTarget, setDetailTarget] = useState<{ id: string; tab: string } | null>(null);
  const [modal, setModal] = useState<ModalSpec>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [previewFile, setPreviewFile] = useState<AttachmentItem | null>(null);
  const [toast, setToast] = useState("");
  const [desktopNotify, setDesktopNotify] = useState<boolean>(loadDesktopNotify);
  const [readMap, setReadMap] = useState<Record<string, string>>(loadReadMap);
  const prevTodoCount = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? "" : cur)), 3200);
  }, []);

  const handleUnauthorized = useCallback(() => {
    setToken("");
    setData(null);
    setDetailTarget(null);
    setModal(null);
    setLoginNotice("登录会话已失效, 请重新登录");
  }, []);

  const refreshState = useCallback(async () => {
    const fresh = await fetchWorkspaceState(handleUnauthorized);
    setData(fresh);
    prevTodoCount.current = countMyTodos(fresh);
    setSelectedProject((cur) =>
      cur && !fresh.projects.some((p) => p.id === cur) ? "" : cur,
    );
    return fresh;
  }, [handleUnauthorized]);

  const syncFromHash = useCallback(
    (state: AppStateData) => {
      const parsed = parseHashRoute(location.hash);
      if (parsed.reqId) {
        if (state.requests.some((r) => r.id === parsed.reqId)) {
          setDetailTarget({ id: parsed.reqId, tab: "summary" });
        } else {
          history.replaceState(null, "", buildHashUrl(state.home, "", "list"));
          showToast("该需求不存在或不在当前账号可见范围");
        }
        return;
      }
      setDetailTarget(null);
      const validPage = parsed.page && state.pages.includes(parsed.page) ? parsed.page : state.home;
      setPage(validPage);
      if (parsed.project !== undefined) {
        setSelectedProject(state.projects.some((p) => p.id === parsed.project) ? parsed.project : "");
      }
      if (parsed.view) setViewMode(parsed.view);
    },
    [showToast],
  );

  useEffect(() => {
    (async () => {
      try {
        if (!getToken()) {
          setBooting(false);
          return;
        }
        const state = await refreshState();
        syncFromHash(state);
      } catch {
        // 401 已处理
      } finally {
        setBooting(false);
      }
    })();
  }, [refreshState, syncFromHash]);

  useEffect(() => {
    const onHash = () => {
      if (data) syncFromHash(data);
    };
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && data && !modal) {
        e.preventDefault();
        setSearchOpen(true);
      }
      if (e.key === "Escape") {
        if (modal) setModal(null);
        else if (searchOpen) setSearchOpen(false);
        else if (inboxOpen) setInboxOpen(false);
        else if (detailTarget) {
          setDetailTarget(null);
          history.replaceState(null, "", buildHashUrl(page, selectedProject, viewMode));
        }
      }
    };
    window.addEventListener("popstate", onHash);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("popstate", onHash);
      window.removeEventListener("keydown", onKey);
    };
  }, [data, modal, searchOpen, inboxOpen, detailTarget, page, selectedProject, viewMode, syncFromHash]);

  useEffect(() => {
    if (!data) return;
    const timer = setInterval(async () => {
      if (document.hidden || modal) return;
      try {
        const fresh = await fetchWorkspaceState(handleUnauthorized);
        if (fresh.revision !== data.revision || fresh.me !== data.me) {
          const nextTodos = countMyTodos(fresh);
          if (desktopNotify && prevTodoCount.current !== null && nextTodos > prevTodoCount.current) {
            notifyDesktopIfPermitted("Flowdesk 协同提醒", `您有新的待办需求, 当前共 ${nextTodos} 项待处理`);
          }
          prevTodoCount.current = nextTodos;
          setData(fresh);
        }
      } catch {
        // 忽略临时抖动
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [data, modal, desktopNotify, handleUnauthorized]);

  function updateRouteUrl(nextPage: PageKey, nextProj: string, nextView: "list" | "kanban", push = true) {
    const hash = buildHashUrl(nextPage, nextProj, nextView);
    if (push) history.pushState(null, "", hash);
    else history.replaceState(null, "", hash);
  }

  function navigate(target: PageKey) {
    if (!data) return;
    const valid = data.pages.includes(target) ? target : data.home;
    setPage(valid);
    setDetailTarget(null);
    updateRouteUrl(valid, selectedProject, viewMode, true);
    window.scrollTo(0, 0);
  }

  function handleProjectChange(pid: string) {
    setSelectedProject(pid);
    if (!detailTarget) updateRouteUrl(page, pid, viewMode, false);
  }

  function handleViewModeChange(mode: "list" | "kanban") {
    setViewMode(mode);
    if (!detailTarget) updateRouteUrl(page, selectedProject, mode, false);
  }

  function openDetail(id: string, tab = "summary") {
    setDetailTarget({ id, tab });
    if (location.hash !== "#req/" + id) history.pushState(null, "", "#req/" + id);
  }

  async function handleDirectExecute(id: string, cmd: string, item?: number) {
    if (!data) return;
    const r = data.requests.find((x) => x.id === id);
    if (!r) return;
    try {
      await apiRequest("requests/" + id, { cmd, version: r.version, item }, handleUnauthorized);
      await refreshState();
      showToast(cmd === "start" ? "已开始开发" : cmd === "accept" ? "验收通过, 需求已完成" : "已更新");
    } catch (err) {
      await refreshState();
      showToast(err instanceof Error ? err.message : "操作失败");
    }
  }

  async function handleCopyLink(id: string) {
    const url = new URL(location.pathname, location.origin);
    url.hash = "req/" + encodeURIComponent(id);
    try {
      await navigator.clipboard.writeText(url.href);
      showToast(`已复制 ${id} 单据链接`);
    } catch {
      showToast("单据地址: " + url.href);
    }
  }

  async function handleToggleDesktopNotify() {
    if (!desktopNotify && typeof Notification !== "undefined" && Notification.permission === "default") {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        showToast("浏览器未授予桌面通知权限");
        return;
      }
    }
    const next = !desktopNotify;
    setDesktopNotify(next);
    saveDesktopNotify(next);
    showToast(next ? "已开启浏览器桌面提醒" : "已关闭浏览器桌面提醒");
  }

  async function handleLogout() {
    await apiRequest("logout", {}).catch(() => {});
    setToken("");
    setData(null);
    setSelectedProject("");
    prevTodoCount.current = null;
    history.replaceState(null, "", location.pathname + location.search);
  }

  if (booting) {
    return (
      <div className="min-h-screen grid place-items-center bg-slate-50 text-sm text-slate-500">
        正在载入 Flowdesk 工作台...
      </div>
    );
  }

  if (!data) {
    return (
      <AuthPage
        initialNotice={loginNotice}
        onSuccess={async () => {
          setLoginNotice("");
          const state = await refreshState();
          setPage(state.home);
          syncFromHash(state);
        }}
      />
    );
  }

  const unreadTodos = countMyTodos(data);
  const activeRecord = detailTarget ? data.requests.find((r) => r.id === detailTarget.id) || null : null;

  return (
    <>
      <AppShell
        data={data}
        currentPage={page}
        selectedProject={selectedProject}
        unreadCount={unreadTodos}
        onNavigate={navigate}
        onProjectChange={handleProjectChange}
        onOpenSearch={() => setSearchOpen(true)}
        onOpenInbox={() => setInboxOpen(true)}
        onOpenCreate={() => setModal({ type: "new" })}
        onOpenPassword={() => setPasswordOpen(true)}
        onLogout={handleLogout}
      >
        {(page === "requests" || page === "team" || page === "projects") && (
          <WorkspaceBoard
            data={data}
            currentPage={page}
            selectedProject={selectedProject}
            viewMode={viewMode}
            onViewModeChange={handleViewModeChange}
            onSelectRequest={openDetail}
            onQuickCommand={(id, cmd, item) => {
              if (cmd === "start") handleDirectExecute(id, cmd, item);
              else setModal({ type: "command", id, cmd, item });
            }}
          />
        )}
        {page === "home" && (
          <DashboardView data={data} selectedProject={selectedProject} onSelectRequest={openDetail} onQuickCommand={(id, cmd, item) => setModal({ type: "command", id, cmd, item })} />
        )}
        {page === "scope" && (
          <ProjectScopePage
            data={data}
            selectedProject={selectedProject}
            onSelectProject={handleProjectChange}
            onSelectRequest={openDetail}
            onQuickCommand={(id, cmd, item) => setModal({ type: "command", id, cmd, item })}
            onOpenBaselines={(pid) => {
              handleProjectChange(pid);
              navigate("baselines");
            }}
          />
        )}
        {page === "baselines" && (
          <BaselinesPage data={data} selectedProject={selectedProject} onSelectRequest={openDetail} onOpenCapture={() => setModal({ type: "capture" })} />
        )}
        {page === "changes" && (
          <ChangesPage data={data} selectedProject={selectedProject} onSelectRequest={openDetail} onQuickCommand={(id, cmd, item) => setModal({ type: "command", id, cmd, item })} />
        )}
        {page === "admin_users" && (
          <AdminUsersPage meId={data.me} onChanged={async () => { await refreshState(); }} onToast={showToast} />
        )}
        {page === "admin_projects" && (
          <AdminProjectsPage onChanged={async () => { await refreshState(); }} onToast={showToast} />
        )}
        {page === "admin_settings" && <AdminSettingsPage onToast={showToast} />}
      </AppShell>

      <AppOverlays
        data={data}
        page={page}
        selectedProject={selectedProject}
        activeRecord={activeRecord}
        detailTab={detailTarget?.tab}
        modal={modal}
        searchOpen={searchOpen}
        inboxOpen={inboxOpen}
        passwordOpen={passwordOpen}
        forcedPassword={Boolean(data.mustChangePassword)}
        previewFile={previewFile}
        desktopNotify={desktopNotify}
        readMap={readMap}
        onCloseDetail={() => setDetailTarget(null)}
        onOpenDetail={openDetail}
        onSetModal={setModal}
        onCloseSearch={() => setSearchOpen(false)}
        onCloseInbox={() => setInboxOpen(false)}
        onClosePassword={() => setPasswordOpen(false)}
        onOpenPreview={setPreviewFile}
        onClosePreview={() => setPreviewFile(null)}
        onNavigate={navigate}
        onDirectExecute={handleDirectExecute}
        onCopyLink={handleCopyLink}
        onToggleDesktopNotify={handleToggleDesktopNotify}
        onMarkRead={(rid, updated) => {
          const next = { ...readMap, [rid]: updated };
          setReadMap(next);
          saveReadMap(next);
        }}
        onMarkAllRead={() => {
          const next = { ...readMap };
          data.requests.forEach((r) => {
            next[r.id] = r.updated;
          });
          setReadMap(next);
          saveReadMap(next);
        }}
        onLogout={handleLogout}
        onUnauthorized={handleUnauthorized}
        onRefreshState={refreshState}
        onToast={showToast}
        buildBackHash={() => buildHashUrl(page, selectedProject, viewMode)}
      />

      {toast && (
        <div id="toast" role="status" className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-medium shadow-lg">
          {toast}
        </div>
      )}
    </>
  );
}
export default App;
