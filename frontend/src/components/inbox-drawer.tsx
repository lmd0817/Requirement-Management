import { ArrowRight, Bell, BellRing, CheckCheck, CheckCircle2, X } from "lucide-react";
import { formatDt, getNextStep } from "../lib/workflow-rules";
import type { AppStateData } from "../types/demand";
import { RiskFlags, WorkStatus } from "./work-status";
import { EmptyState } from "./ui-badges";

interface InboxDrawerProps {
  open: boolean;
  data: AppStateData;
  desktopEnabled: boolean;
  readMap: Record<string, string>;
  onToggleDesktop: () => void;
  onMarkRead: (rid: string, updated: string) => void;
  onMarkAllRead: () => void;
  onClose: () => void;
  onSelectRequest: (id: string, tab?: string) => void;
}

export function InboxDrawer({
  open,
  data,
  desktopEnabled,
  readMap,
  onToggleDesktop,
  onMarkRead,
  onMarkAllRead,
  onClose,
  onSelectRequest,
}: InboxDrawerProps) {
  if (!open) return null;

  const todos = data.requests.filter((r) => {
    const step = getNextStep(r, data.me);
    return !!step.cmd || step.tab === "tasks";
  });

  const updates = data.requests
    .filter(
      (r) =>
        r.author === data.me || r.bizOwner === data.me || r.nextStep.actor === data.me || r.transfer?.who === data.me ||
        r.owner === data.me ||
        r.actions.includes("plan") ||
        r.actions.includes("assign"),
    )
    .sort((a, b) => b.updated.localeCompare(a.updated))
    .slice(0, 15);

  const unreadUpdates = updates.filter((r) => readMap[r.id] !== r.updated).length;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-slate-900/35 backdrop-blur-xs" onClick={onClose} />
      <section
        role="dialog"
        aria-modal="true"
        aria-label="通知与待办"
        className="relative w-full max-w-md bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col z-10"
      >
        <div className="px-5 h-14 border-b border-slate-200 flex items-center justify-between shrink-0">
                      <div className="flex flex-wrap items-center gap-2">
            <Bell className="h-4 w-4 text-indigo-600" />
            <h2 className="text-sm font-semibold text-slate-900">待办与动态</h2>
            {todos.length > 0 && (
              <span className="px-1.5 py-0.5 text-[11px] font-semibold bg-rose-50 text-rose-600 rounded-md">
                {todos.length} 待办
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleDesktop}
              title={desktopEnabled ? "已开启浏览器桌面提醒" : "开启浏览器桌面提醒"}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border cursor-pointer ${
                desktopEnabled
                  ? "bg-indigo-50 border-indigo-200 text-indigo-700"
                  : "bg-white border-slate-200 text-slate-500 hover:bg-slate-50"
              }`}
            >
              <BellRing className="h-3 w-3" />
              {desktopEnabled ? "桌面提醒开" : "开启提醒"}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="h-7 w-7 grid place-items-center rounded-md text-slate-400 hover:bg-slate-100 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-6">
          <p className="text-xs leading-5 text-slate-500">桌面提醒仅在本页可见并自动刷新时发送。离开后请回到这里核对待办。</p>
          <div>
            <h3 className="text-xs font-semibold text-slate-500 mb-2.5 flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-indigo-500" />
              当前需要我办理 ({todos.length})
            </h3>
            {todos.length ? (
              <div className="space-y-2">
                {todos.map((r) => {
                  const step = getNextStep(r, data.me);
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => {
                        onMarkRead(r.id, r.updated);
                        onSelectRequest(r.id, step.tab || "summary");
                        onClose();
                      }}
                      className="w-full p-3 rounded-xl border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/30 text-left transition cursor-pointer flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[11px] font-mono text-slate-400">{r.id}</span>
                          <WorkStatus r={r} compact />
                        </div>
                        <p className="text-xs font-semibold text-slate-900 mt-1 truncate">
                          {r.title}
                        </p>
                        <RiskFlags r={r} />
                      </div>
                      <span className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-[11px] font-medium">
                        {step.label}
                        <ArrowRight className="h-3 w-3" />
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-slate-400 py-3">当前所有待办已处理完毕</p>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-2.5">
              <h3 className="text-xs font-semibold text-slate-500">
                近期协同动态 {unreadUpdates > 0 && <span className="text-indigo-600">({unreadUpdates} 未读)</span>}
              </h3>
              {unreadUpdates > 0 && (
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 hover:underline cursor-pointer"
                >
                  <CheckCheck className="h-3 w-3" />全部已读
                </button>
              )}
            </div>

            {updates.length ? (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {updates.map((r) => {
                  const isUnread = readMap[r.id] !== r.updated;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => {
                        onMarkRead(r.id, r.updated);
                        onSelectRequest(r.id);
                        onClose();
                      }}
                      className={`w-full p-3 text-left transition cursor-pointer ${
                        isUnread ? "bg-indigo-50/35 hover:bg-indigo-50/60" : "bg-white hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-slate-900 truncate flex items-center gap-1.5">
                          {isUnread && <span className="h-1.5 w-1.5 rounded-full bg-indigo-600 shrink-0" />}
                          {r.title}
                        </span>
                        <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                          {formatDt(r.updated)}
                        </span>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <WorkStatus r={r} compact />
                        <RiskFlags r={r} />
                      </div>
                      <p className="text-xs text-slate-500 mt-1 line-clamp-2">
                        {r.events[r.events.length - 1]?.text || "暂无最新进展"}
                      </p>
                    </button>
                  );
                })}
              </div>
            ) : (
              <EmptyState title="暂无动态" />
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
