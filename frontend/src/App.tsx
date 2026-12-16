import { useCallback, useEffect, useRef, useState } from "react";
import { AdminDisplayPage } from "./components/admin-display-page";
import { AdminProjectsPage } from "./components/admin-projects-page";
import { AdminSettingsPage } from "./components/admin-settings-page";
import { AdminUsersPage } from "./components/admin-users-page";
import { AppOverlays } from "./components/app-overlays";
import { AppShell } from "./components/app-shell";
import { AuthPage } from "./components/auth-page";
import { BaselinesPage } from "./components/baselines-page";
import { type ModalSpec } from "./components/command-modal";
import { DashboardView } from "./components/dashboard-view";
import { PasswordModal } from "./components/password-modal";
import { ChangesPage, ProjectScopePage } from "./components/scope-pages";
import { WorkspaceBoard } from "./components/workspace-board";
import { apiRequest, fetchWorkspaceState, getToken, pollWorkspaceState, setToken } from "./lib/api-client";
import {
  buildHashUrl,
  todoKeys,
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
  const currentWorkspace = useRef<AppStateData | null>(null);
  const [demo, setDemo] = useState(false);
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
  const [readMap, setReadMap] = useState<Record<string, string>>({});

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? "" : cur)), 3200);
  }, []);

  const clearSession = useCallback(() => {
    setToken("");
    currentWorkspace.current = null;
    setData(null);
    setDetailTarget(null);
    setModal(null);
    setSelectedProject("");
    setSearchOpen(false);
    setInboxOpen(false);
    setPasswordOpen(false);
    setPreviewFile(null);
    setToast("");
  }, []);

  const handleUnauthorized = useCallback(() => {
    clearSession();
    setLoginNotice("登录会话已失效, 请重新登录");
  }, [clearSession]);

  const applyWorkspace = useCallback((fresh: AppStateData) => {
    const current = currentWorkspace.current;
    if (current?.me === fresh.me && current.revision > fresh.revision) return current;
    if (current?.me !== fresh.me) setReadMap(loadReadMap(fresh.me));
    currentWorkspace.current = fresh;
    setData(fresh);
    setPage((cur) => fresh.pages.includes(cur) ? cur : fresh.home);
    setSelectedProject((cur) =>
      cur && !fresh.projects.some((p) => p.id === cur) ? "" : cur,
    );
    return fresh;
  }, []);

  const refreshState = useCallback(async () => {
    return applyWorkspace(await fetchWorkspaceState(handleUnauthorized));
  }, [applyWorkspace, handleUnauthorized]);

  const syncFromHash = useCallback(
    (state: AppStateData) => {
      if (state.mustChangePassword) return;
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
    let active = true;
    (async () => {
      try {
        const config = await apiRequest<{ demo: boolean }>("config").catch(() => null);
        if (!active) return;
        setDemo(config?.demo === true);
        if (!getToken()) return;
        const state = await fetchWorkspaceState(handleUnauthorized);
        if (active) syncFromHash(applyWorkspace(state));
      } catch {
        if (active && getToken()) setLoginNotice("工作台加载失败，请重试登录。");
      } finally {
        if (active) setBooting(false);
      }
    })();
    return () => { active = false; };
  }, [applyWorkspace, handleUnauthorized, syncFromHash]);

  useEffect(() => {
    if (!data || data.mustChangePassword) return;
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
    if (!data || data.mustChangePassword || modal) return;
    let active = true;
    let pending = false;
    const timer = setInterval(async () => {
      if (document.hidden || pending) return;
      pending = true;
      try {
        const fresh = await pollWorkspaceState(data.revision, handleUnauthorized, data.clock);
        if (active && fresh && currentWorkspace.current === data && (fresh.revision > data.revision || fresh.clock !== data.clock)) {
          if (desktopNotify && fresh.me === data.me) {
            const before = todoKeys(data);
            const added = [...todoKeys(fresh)].filter((key) => !before.has(key));
            if (added.length) notifyDesktopIfPermitted("Flowdesk 协同提醒", `新增 ${added.length} 项待办，请打开工作台查看`);
          }
          applyWorkspace(fresh);
        }
      } catch {
        // 忽略临时抖动
      } finally {
        pending = false;
      }
    }, 5000);
    return () => { active = false; clearInterval(timer); };
  }, [data, modal, desktopNotify, applyWorkspace, handleUnauthorized]);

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
      if (!getToken()) return;
      await refreshState().catch(() => {});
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
    if (typeof Notification === "undefined") {
      showToast("当前浏览器或页面不支持桌面通知，请使用站内待办");
      return;
    }
    const next = !desktopNotify || Notification.permission !== "granted";
    if (next) {
      try {
        if (Notification.permission === "default") await Notification.requestPermission();
      } catch {
        showToast("通知授权失败，请检查浏览器的站点权限");
        return;
      }
      if (Notification.permission !== "granted") {
        saveDesktopNotify(false);
        setDesktopNotify(false);
        showToast("请在浏览器的站点权限中允许通知后重试");
        return;
      }
    }
    setDesktopNotify(next);
    saveDesktopNotify(next);
    showToast(next ? "已开启浏览器桌面提醒" : "已关闭浏览器桌面提醒");
  }

  function handleLogout() {
    void apiRequest("logout", {}).catch(() => {});
    clearSession();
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
        demo={demo}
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

  if (data.mustChangePassword) {
    return (
      <PasswordModal
        forced
        onClose={handleLogout}
        onUnauthorized={handleUnauthorized}
        onSuccess={async () => {
          const fresh = await refreshState();
          setPage(fresh.home);
          syncFromHash(fresh);
        }}
      />
    );
  }

  const unreadTodos = todoKeys(data).size;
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
          <DashboardView key={selectedProject} data={data} selectedProject={selectedProject} onSelectRequest={openDetail} onQuickCommand={(id, cmd, item) => setModal({ type: "command", id, cmd, item })} />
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
        {page === "admin_display" && (
          <AdminDisplayPage data={data} onChanged={async () => { await refreshState(); }} onToast={showToast} />
        )}
        {page === "admin_settings" && <AdminSettingsPage demo={demo} onToast={showToast} />}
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
        previewFile={previewFile}
        desktopNotify={desktopNotify && typeof Notification !== "undefined" && Notification.permission === "granted"}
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
          saveReadMap(data.me, next);
        }}
        onMarkAllRead={() => {
          const next = { ...readMap };
          data.requests.forEach((r) => {
            next[r.id] = r.updated;
          });
          setReadMap(next);
          saveReadMap(data.me, next);
        }}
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
