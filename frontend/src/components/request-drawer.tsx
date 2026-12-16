import { useState } from "react";
import {
  Activity,
  Check,
  CheckCircle2,
  Ban,
  FileText,
  GitBranch,
  History,
  Link2,
  ListChecks,
  MessageSquare,
  MoreHorizontal,
  X,
} from "lucide-react";
import {
  commandLabel,
  formatDt,
  getHandoff,
  getNextStep,
  getOpenChange,
  isClosed,
  userHasRole,
} from "../lib/workflow-rules";
import type { AppStateData, AttachmentItem, RequestRecord } from "../types/demand";
import type { EncodedFile } from "./file-uploader";
import { LifecycleStepper } from "./lifecycle-stepper";
import { RequestChangesTab } from "./request-changes-tab";
import { RequestCommentsTab } from "./request-comments-tab";
import { RequestSummaryTab } from "./request-summary-tab";
import { WorkStatus, RiskFlags, modeLabel } from "./work-status";
import { EmptyState, PriorityTag, UserAvatar } from "./ui-badges";

interface RequestDrawerProps {
  request: RequestRecord | null;
  data: AppStateData;
  initialTab?: string;
  onClose: () => void;
  onOpenCommand: (id: string, cmd: string, item?: number) => void;
  onDirectExecute: (id: string, cmd: string, item?: number) => Promise<void>;
  onSubmitComment: (rid: string, text: string, files: EncodedFile[]) => Promise<void>;
  onPreviewImage: (file: AttachmentItem) => void;
  onCopyLink: (id: string) => void;
  onSelectRequest: (id: string) => void;
}

export function RequestDrawer({
  request: r,
  data,
  initialTab = "summary",
  onClose,
  onOpenCommand,
  onDirectExecute,
  onSubmitComment,
  onPreviewImage,
  onCopyLink,
  onSelectRequest,
}: RequestDrawerProps) {
  const [tab, setTab] = useState(initialTab);
  const [moreOpen, setMoreOpen] = useState(false);

  if (!r) return null;

  const proj = data.projects.find((p) => p.id === r.project);
  const author = data.users.find((u) => u.id === r.author);
  const owner = data.users.find((u) => u.id === r.owner);
  const meUser = data.users.find((u) => u.id === data.me);
  const isInternalRole = userHasRole(meUser, "交付负责人") || userHasRole(meUser, "项目负责人");

  const step = getNextStep(r, data.me);
  const turn = getHandoff(r, data.users, data.projects);
  const lockedChange = Boolean(getOpenChange(r));
  const ended = isClosed(r);
  const byMe = turn.personId === data.me || !!step.cmd;
  const stopped = r.presentation.stopped;
  const selfDelivery = (!r.mode || r.mode === "legacy") && r.status === "待验收"
    && r.rounds?.at(-1)?.who === (r.bizOwner || r.author);

  const tabs = [
    { key: "summary", label: "需求单据", Icon: FileText },
    { key: "comments", label: `讨论评论 (${r.comments?.length || 0})`, Icon: MessageSquare },
    ...(isInternalRole && (r.tasks.length > 0 || r.actions.includes("add_task"))
      ? [{ key: "tasks", label: `交付任务 (${r.tasks.length})`, Icon: ListChecks }]
      : []),
    ...(r.changes.length > 0 || r.actions.includes("request_change")
      ? [{ key: "changes", label: `变更记录 (${r.changes.length})`, Icon: GitBranch }]
      : []),
    { key: "history", label: `办理记录 (${r.events.length})`, Icon: History },
  ];

  const activeTab = tabs.some((t) => t.key === tab) ? tab : "summary";
  const activeChange = getOpenChange(r);
  const inChanges = activeTab === "changes";
  const changeActions = ["impact", "consent", "decide", "convert", "withdraw", "request_change"];
  const primary = step.cmd && r.actions.includes(step.cmd) && !(inChanges && changeActions.includes(step.cmd)) ? step.cmd : "";
  const secondary = r.actions.filter((cmd) => ["return", "decline", "cancel_handover", "revise_terms", "take", "accept"].includes(cmd)
    && cmd !== primary);
  const extraActions = r.actions.filter((cmd) => cmd !== primary && !secondary.includes(cmd) &&
    !["task", "add_task", "convert"].includes(cmd) && !(inChanges && changeActions.includes(cmd)));
  const userName = (id?: string, fallback = "未记录") =>
    data.users.find((u) => u.id === id)?.name || fallback;

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs" onClick={onClose} />
      <section
        role="dialog"
        aria-modal="true"
        aria-label="需求详情"
        className="relative w-full max-w-5xl bg-white h-full shadow-2xl [overflow-wrap:anywhere] border-l border-slate-200 flex flex-col z-10 overflow-hidden"
      >
        <header className="detail-head px-3 sm:px-6 py-3 border-b border-slate-200 flex items-start justify-between gap-2 shrink-0 bg-white">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="code font-mono text-xs font-semibold text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
                {r.id}
              </span>
              <WorkStatus r={r} compact />
              <PriorityTag priority={r.priority} />
              <span className="text-xs text-slate-400">·</span>
              <span className="text-xs font-medium text-slate-600">{proj?.name}</span>
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 mt-2 max-h-[15vh] overflow-y-auto leading-snug break-words">
              {r.title}
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              aria-label="复制单据链接"
              onClick={() => onCopyLink(r.id)}
              className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-600 cursor-pointer"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">复制单据链接</span>
            </button>
            <button
              type="button"
              data-act="close"
              onClick={onClose}
              aria-label="关闭"
              className="h-8 w-8 grid place-items-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <LifecycleStepper request={r} display={data.display} />

        <div className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-12 overflow-y-auto lg:overflow-hidden">
          <div className="min-w-0 shrink-0 lg:col-span-8 flex flex-col lg:min-h-0 lg:border-r border-slate-200">
            <nav aria-label="单据内容" className="px-3 sm:px-5 border-b border-slate-200 flex items-center gap-4 overflow-x-auto shrink-0 bg-white">
              {tabs.map(({ key, label, Icon }) => {
                const active = activeTab === key;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setTab(key)}
                    className={`py-3 inline-flex items-center gap-1.5 text-xs font-medium border-b-2 transition whitespace-nowrap cursor-pointer ${
                      active
                        ? "border-indigo-600 text-indigo-600 font-semibold"
                        : "border-transparent text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {label}
                  </button>
                );
              })}
            </nav>

            <div className="flex-1 lg:overflow-y-auto p-3 sm:p-5 space-y-4">
              {activeTab === "summary" && (
                <RequestSummaryTab
                  request={r}
                  data={data}
                  onSelectRequest={onSelectRequest}
                  onPreviewImage={onPreviewImage}
                />
              )}

              {activeTab === "comments" && (
                <RequestCommentsTab
                  request={r}
                  data={data}
                  onSubmitComment={onSubmitComment}
                  onPreviewImage={onPreviewImage}
                />
              )}

              {activeTab === "tasks" && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-slate-900">内部交付拆解</h3>
                    {r.actions.includes("add_task") && (
                      <button
                        type="button"
                        onClick={() => onOpenCommand(r.id, "add_task")}
                        className="px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-medium cursor-pointer"
                      >
                        + 拆分任务
                      </button>
                    )}
                  </div>
                  {r.tasks.length ? (
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                      {r.tasks.map((t) => {
                        const permitted =
                          r.actions.includes("task") && [r.owner, t.owner].includes(data.me);
                        return (
                          <div key={t.id} className="flex items-center justify-between px-4 py-3 bg-white">
                            <div className="flex items-center gap-3 min-w-0">
                              <button
                                type="button"
                                aria-label={`${t.done ? "重新打开" : "完成"}任务 ${t.title}`}
                                disabled={!permitted}
                                onClick={() => onDirectExecute(r.id, "task", t.id)}
                                className={`h-5 w-5 rounded border grid place-items-center transition cursor-pointer disabled:opacity-40 ${
                                  t.done
                                    ? "bg-emerald-500 border-emerald-500 text-white"
                                    : "border-slate-300 bg-white hover:border-indigo-500"
                                }`}
                              >
                                {t.done && <Check className="h-3 w-3" />}
                              </button>
                              <span
                                className={`text-sm truncate ${
                                  t.done ? "line-through text-slate-400" : "text-slate-800"
                                }`}
                              >
                                {t.title}
                              </span>
                            </div>
                            <span className="text-xs text-slate-500 shrink-0 ml-3">{userName(t.owner)}</span>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <EmptyState title="尚未拆分内部任务" desc="开发中可根据需要拆分给团队成员" />
                  )}
                </div>
              )}

              {activeTab === "changes" && (
                <RequestChangesTab
                  request={r}
                  data={data}
                  lockedChange={lockedChange}
                  onSelectRequest={onSelectRequest}
                  onOpenCommand={onOpenCommand}
                />
              )}

              {activeTab === "history" && (
                <ol className="relative border-l border-slate-200 ml-2.5 space-y-5 pl-5">
                  {[...r.events].reverse().map((ev, i) => (
                    <li key={i} className="relative">
                      <span className="absolute -left-[25px] top-1 h-2.5 w-2.5 rounded-full bg-indigo-500 ring-4 ring-white" />
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900">{userName(ev.actor)}</span>
                        <time className="text-[11px] text-slate-400 tabular-nums">{formatDt(ev.at)}</time>
                      </div>
                      <p className="text-xs text-slate-600 mt-1 whitespace-pre-line leading-relaxed">{ev.text}</p>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>

          <aside className="min-w-0 shrink-0 lg:col-span-4 bg-slate-50/60 p-3 sm:p-5 flex flex-col gap-4 lg:overflow-y-auto">
            <div className="space-y-5">
              <div
                className={`rounded-xl p-4 border ${
                  stopped ? "bg-slate-100 border-slate-200" : ended
                    ? "bg-emerald-50/70 border-emerald-200"
                    : byMe
                      ? "bg-indigo-50/80 border-indigo-200"
                      : "bg-white border-slate-200"
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 mb-1.5">
                  {stopped ? <Ban className="h-3.5 w-3.5 text-slate-600" /> : ended ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> : <Activity className="h-3.5 w-3.5 text-indigo-600" />}
                  <span>{ended ? "办理结果" : "当前轮到谁"}</span>
                </div>
                <div className="text-sm font-bold text-slate-900" data-handoff-actor>
                  {ended ? r.presentation.label : selfDelivery && !lockedChange ? "系统管理员" : turn.actor}
                </div>
                <p className="text-xs text-slate-600 mt-1" data-handoff-instruction>{ended
                    ? r.status === "已完成" ? "业务验收通过" : "流程已终止，未计入正常完成"
                    : selfDelivery && !lockedChange ? "交接业务经办人" : turn.instruction}</p>
                {selfDelivery && <p role="alert" className="text-xs text-amber-900 mt-2">
                  业务经办人也是本轮交付人，不能自行验收。请联系系统管理员，在用户管理中将业务工作交接给其他业务人员。
                </p>}
                {!ended && lockedChange && <p className="text-xs text-amber-800 mt-2">变更未决，暂不能交付或验收通过。</p>}
                {!ended && r.presentation.flags.length > 0 && <div className="mt-2"><RiskFlags r={r} /></div>}
              </div>


            </div>

            {(primary || secondary.length > 0 || extraActions.length > 0 || (!inChanges && r.actions.includes("convert"))) && (
              <div className="pt-4 border-t border-slate-200 space-y-2.5">
                {primary && (
                  <button
                    type="button"
                    data-cmd={primary}
                    onClick={() => {
                      if (primary === "start") onDirectExecute(r.id, primary);
                      else onOpenCommand(r.id, primary, step.item);
                    }}
                    className="w-full h-9 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs transition cursor-pointer"
                  >
                    {commandLabel(primary, r, data.me)}
                  </button>
                )}

                {secondary.map((cmd) => (
                  <button key={cmd} type="button" data-cmd={cmd} onClick={() => onOpenCommand(r.id, cmd)}
                    className={`w-full h-9 rounded-lg border text-xs font-medium cursor-pointer ${cmd === "accept" || cmd === "take"
                      ? "border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800"
                      : "border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700"}`}>
                    {commandLabel(cmd, r, data.me)}
                  </button>
                ))}
                {!inChanges && r.actions.includes("convert") && (
                  <button type="button" onClick={() => setTab("changes")} className="w-full h-9 rounded-lg border border-indigo-200 bg-white text-indigo-700 text-xs font-medium cursor-pointer">
                    查看可转单的下期变更
                  </button>
                )}

                {extraActions.length > 0 && (
                  <div className="relative">
                    <button
                      type="button"
                      aria-expanded={moreOpen}
                      onClick={() => setMoreOpen((v) => !v)}
                      className="w-full h-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-xs font-medium inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <MoreHorizontal className="h-3.5 w-3.5" />更多操作
                    </button>
                    {moreOpen && (
                      <div className="mt-1.5 bg-white border border-slate-200 rounded-xl shadow-lg p-1.5 space-y-0.5">
                        {extraActions.map((cmd) => (
                          <button
                            key={cmd}
                            type="button"
                            data-cmd={cmd}
                            onClick={() => {
                              setMoreOpen(false);
                              onOpenCommand(r.id, cmd, changeActions.includes(cmd) ? activeChange?.id : undefined);
                            }}
                            className="w-full text-left px-3 py-1.5 rounded-lg text-xs text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 cursor-pointer"
                          >
                            {commandLabel(cmd, r, data.me)}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
              <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">协作模式</span>
                  <strong>{modeLabel(r.mode)}{r.policyVersion ? ` · v${r.policyVersion}` : ""}</strong>
                </div>
                {r.mode === "managed" && <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">{proj?.proxy && proj.proxy === proj.effectiveManager ? "当前代理人" : "项目负责人"}</span>
                  <span>{userName(proj?.effectiveManager)}</span>
                </div>}
                {r.bizOwner && r.bizOwner !== r.author && <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">业务经办人</span>
                  <span>{userName(r.bizOwner)}</span>
                </div>}
                {r.preferred && !r.owner && !ended && <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">期望对接人（参考）</span>
                  <span>{userName(r.preferred)}</span>
                </div>}
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">提交人</span>
                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                    <UserAvatar user={author} size="sm" />{author?.name || "未知"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">开发跟进人</span>
                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                    <UserAvatar user={owner} size="sm" />{owner?.name || "尚未接单"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">接收团队</span>
                  <span className="font-medium text-slate-800">{proj?.team}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">本期范围</span>
                  <span className={r.scope ? "text-emerald-600 font-semibold" : "text-slate-500"}>
                    {r.scope ? "已纳入本期" : "未纳入"}
                  </span>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                  <span className="text-slate-500">最后更新</span>
                  <span className="text-slate-600 tabular-nums">{formatDt(r.updated)}</span>
                </div>
              </div>
          </aside>
        </div>
      </section>
    </div>
  );
}
