import React, { useRef, useState } from "react";
import { X } from "lucide-react";
import { isBaselineCandidate } from "../lib/role-queues";
import { commandLabel, formatDt, getOpenChange, userHasRole } from "../lib/workflow-rules";
import type { AppStateData, RequestRecord } from "../types/demand";
import { DueField, HandoverFields, RequestChangeFields, ReviewDate, TermsComparison, TransferDetails } from "./command-fields";
import { ChangeDecisionFields } from "./change-decision-form";
import { type EncodedFile, MultiFileUploader } from "./file-uploader";
import { NewRequestFields, projectOptionName } from "./new-request-form";

export type ModalSpec =
  | { type: "new" }
  | { type: "capture" }
  | { type: "command"; id: string; cmd: string; item?: number }
  | null;

interface CommandModalProps {
  spec: NonNullable<ModalSpec>;
  data: AppStateData;
  selectedProject: string;
  onClose: () => void;
  onSubmitNew: (payload: Record<string, unknown>) => Promise<void>;
  onSubmitCommand: (id: string, payload: Record<string, unknown>) => Promise<void>;
  onSubmitBaseline: (payload: Record<string, unknown>) => Promise<void>;
  onSwitchCommand: (id: string, cmd: string) => void;
  onReload: () => Promise<AppStateData>;
  onOpenDetails: (id: string) => void;
}

export function CommandModal({
  spec,
  data: live,
  selectedProject,
  onClose,
  onSubmitNew,
  onSubmitCommand,
  onSubmitBaseline,
  onSwitchCommand,
  onReload,
  onOpenDetails,
}: CommandModalProps) {
  // 表单固定使用打开时的版本，必须主动核对最新记录才能继续。
  const [data, setSnapshot] = useState(live);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [reviewedLatest, setReviewedLatest] = useState(false);
  const [reading, setReading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const managed = data.projects.filter((p) => p.effectiveManager === data.me);
  const [captureProj, setCaptureProj] = useState(managed.find((p) => p.id === selectedProject)?.id || managed[0]?.id || "");
  const captureProject = managed.find((p) => p.id === captureProj);
  const captureRows = spec.type === "capture" && captureProject
    ? data.requests.filter((x) => x.project === captureProject.id && x.scope && isBaselineCandidate(x))
    : [];
  const emptyCapture = spec.type === "capture" && !captureRows.length;
  const [uploadFiles, setUploadFiles] = useState<EncodedFile[]>([]);
  const attempt = useRef<{ key: string; body: string } | null>(null);

  const r: RequestRecord | undefined =
    spec.type === "command" ? data.requests.find((x) => x.id === spec.id) : undefined;
  const proj = r ? data.projects.find((p) => p.id === r.project) : undefined;
  const modern = !!r?.mode && r.mode !== "legacy";
  const cmd = spec.type === "command" ? spec.cmd : "";
  const business = r?.bizOwner || r?.author;
  const invalidPlanner = !modern && cmd === "plan" && !!business && r?.owner === business;
  const workers = data.users.filter((u) => userHasRole(u, "交付负责人") && u.active !== false
    && u.id !== business
    && (!modern || (proj?.members.includes(u.id)
      && (!["assign", "handover"].includes(cmd) || u.id !== r?.owner))));
  const isSplitCompare = ["impact", "consent", "decide", "withdraw", "convert"].includes(cmd);
  const [item] = useState(() => spec.type === "command" ? spec.item ?? (isSplitCompare && r ? getOpenChange(r)?.id : undefined) : undefined);
  const activeChange = r?.changes.find((c) => c.id === item);
  const currentRound = r?.rounds?.at(-1);
  const [openedRound] = useState(currentRound?.at);
  const [openedTransfer] = useState(r?.transfer?.at);
  const unavailable = spec.type === "command" && (
    !r?.actions.includes(cmd)
    || (isSplitCompare && (!activeChange || (cmd === "convert"
      ? activeChange.status !== "放到下期" || activeChange.converted
      : getOpenChange(r)?.id !== item)))
    || (["accept", "return"].includes(cmd) && currentRound?.at !== openedRound)
    || (["receive", "cancel_handover"].includes(cmd) && r?.transfer?.at !== openedTransfer)
  );

  async function inspectLatest() {
    setSubmitting(true);
    try {
      const fresh = await onReload();
      setSnapshot(fresh);
      const available = spec.type === "new" || (spec.type === "command"
        ? fresh.requests.some((x) => x.id === spec.id)
        : fresh.projects.some((p) => p.id === captureProj && p.effectiveManager === fresh.me));
      setConflict(false);
      setReviewedLatest(available);
      setError(available ? "" : "当前记录已不可见，请关闭窗口后重试。");
    } catch {
      setError("加载最新内容失败，请稍后重试。");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleFormSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting || reading || conflict || unavailable || emptyCapture || invalidPlanner) return;
    setSubmitting(true);
    setError("");
    setReviewedLatest(false);

    const fd = new FormData(e.currentTarget);
    const payload: Record<string, unknown> = {};
    fd.forEach((val, key) => {
      if (key !== "attachment") payload[key] = val;
    });
    if (fd.has("policyVersion")) payload.policyVersion = Number(fd.get("policyVersion"));
    if (fd.has("begin")) payload.begin = true;
    if (fd.has("rework")) payload.rework = true;
    if (fd.has("taskIds")) payload.taskIds = fd.getAll("taskIds").map(Number);
    if (uploadFiles.length > 0) {
      payload.files = uploadFiles.map((f) => ({ name: f.name, content: f.content }));
    }

    try {
      if (spec.type === "new") {
        // 同一表单、相同内容重试复用提交键。用户修改内容或重新开单后分配新键。
        const body = JSON.stringify(payload);
        if (attempt.current?.body !== body) {
          const bytes = crypto.getRandomValues(new Uint8Array(16));
          const key = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
          attempt.current = { key, body };
        }
        await onSubmitNew({ ...payload, clientRequestId: attempt.current.key });
      } else if (spec.type === "capture") {
        if (!captureProject) throw new Error("请选择您负责的项目");
        await onSubmitBaseline({ ...payload, revision: data.revision, scopeVersion: captureProject.scopeVersion });
      } else if (spec.type === "command" && r) {
        await onSubmitCommand(r.id, { ...payload, cmd: spec.cmd, version: r.version, item });
      }
      setUploadFiles([]);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "提交失败";
      const status = (err as { status?: number })?.status;
      if (status === 409) {
        setConflict(true);
        setError(msg + "。已保留您的输入，请先核对最新内容。");
      } else {
        setError(msg);
      }
    } finally {
      setSubmitting(false);
    }
  }

  const title =
    spec.type === "new"
      ? "新建业务需求"
      : spec.type === "capture"
        ? "确认本期范围基线"
        : r ? commandLabel(spec.cmd, r, data.me) : "办理需求";

  const inputCls =
    "w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-xs" onClick={onClose} />
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`relative bg-white rounded-2xl border border-slate-200 shadow-2xl z-10 w-full max-h-[90vh] flex flex-col overflow-hidden ${
          isSplitCompare ? "max-w-4xl" : "max-w-xl"
        }`}
      >
        <header className="px-4 sm:px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900">{title}</h2>
            {r && (
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                <span className="font-mono">{r.id}</span> · {r.title}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭办理窗口"
            className="h-8 w-8 grid place-items-center rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <form id="edit-form" onSubmit={handleFormSubmit} className="min-h-0 flex-1 overflow-y-auto flex flex-col [overflow-wrap:anywhere]">
          <div className={`p-4 sm:p-6 flex-1 ${isSplitCompare ? "grid grid-cols-1 md:grid-cols-12 gap-6" : "space-y-4"}`}>
            {spec.type === "new" && (
              <NewRequestFields
                data={data}
                selectedProject={selectedProject}
                inputCls={inputCls}
                files={uploadFiles}
                onFilesChange={setUploadFiles}
                onReadingChange={setReading}
              />
            )}

            {spec.type === "capture" && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">所属项目</label>
                  <select
                    name="project"
                    required
                    value={captureProj}
                    onChange={(e) => setCaptureProj(e.target.value)}
                    className={inputCls}
                  >
                    {managed.map((p) => (
                      <option key={p.id} value={p.id}>
                        {projectOptionName(p, data.projects)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">范围基线名称</label>
                  <input name="name" required defaultValue="本期确认范围" className={inputCls} />
                </div>
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs">
                  <p className="font-semibold text-slate-700 mb-2">
                    {emptyCapture ? "当前项目暂无可建立基线的本期需求" : `将固化以下 ${captureRows.length} 条本期需求`}
                  </p>
                  <p className="mb-2 text-slate-500">基线仅包含原有流程和负责人统筹的需求。</p>
                  <ul className="space-y-1 max-h-40 overflow-y-auto text-slate-600">
                    {captureRows.map((x) => (
                        <li key={x.id}>
                          <span className="font-mono text-slate-400 mr-2">{x.id}</span>
                          {x.title}
                        </li>
                      ))}
                  </ul>
                </div>
              </>
            )}

            {isSplitCompare && r && activeChange && (
              <ChangeDecisionFields
                cmd={cmd}
                request={r}
                change={activeChange}
                data={data}
                inputCls={inputCls}
              />
            )}

            {spec.type === "command" && r && !isSplitCompare && (
              <>
                {["take", "assess"].includes(spec.cmd) && (
                  <>
                    <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs space-y-1">
                      <span className="font-semibold text-slate-500">业务问题描述</span>
                      <p className="text-slate-700 whitespace-pre-line">{r.description}</p>
                    </div>
                    {(spec.cmd === "assess" || modern) && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="assessment-note">评估说明{modern ? "（选填）" : " *"}</label>
                        <textarea id="assessment-note" name="note" required={!modern} maxLength={1800} rows={3} className={inputCls} />
                      </div>
                    )}
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="terms">建议验收条件 *</label>
                      <textarea id="terms" name="acceptance" required rows={3} maxLength={1800} defaultValue={r.acceptance} className={inputCls} />
                    </div>
                    {modern && <>
                      <DueField title="承诺交付日" value={r.wanted} modern inputCls={inputCls} />
                      <p className="text-xs text-slate-600">业务期望日 · {r.wanted || "未指定"}。若晚于期望日或调整验收条件，需由业务确认。{r.mode === "managed" && "最终由负责人排期。"}</p>
                      {r.mode !== "managed" && <label className="text-xs flex items-center gap-2">
                        <input type="checkbox" name="begin" />约定生效后直接开始开发
                      </label>}
                    </>}
                    {spec.cmd === "take" && r.actions.includes("claim") && (
                      <p className="text-xs text-slate-500">
                        完成标准暂不明确?{" "}
                        <button
                          type="button"
                          onClick={() => onSwitchCommand(r.id, "claim")}
                          className="text-indigo-600 font-medium hover:underline cursor-pointer"
                        >
                          先接单再评估
                        </button>
                      </p>
                    )}
                  </>
                )}

                {modern && ["plan", "confirm_terms", "revise_terms"].includes(cmd) &&
                  <TermsComparison r={r} data={data} />}
                {!modern && ["plan", "arrange"].includes(spec.cmd) && (
                  <>
                    {invalidPlanner && <p role="alert" className="text-xs text-rose-700">
                      业务经办人不能承担本单开发，请先重新指派其他开发人员，再确认排期。
                    </p>}
                    {spec.cmd === "arrange" && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">开发跟进人 *</label>
                        <select name="owner" required defaultValue={
                          [r.owner, r.preferred, proj?.owner].find((id) => workers.some((u) => u.id === id)) || ""
                        } className={inputCls}>
                          <option value="">{workers.length ? "请选择开发人员" : "暂无合格成员，请联系管理员"}</option>
                          {workers.map((u) => (
                            <option key={u.id} value={u.id}>{u.name} · {u.team}</option>
                          ))}
                        </select>
                      </div>
                    )}
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">本期验收条件 *</label>
                      <textarea name="acceptance" required rows={3} defaultValue={r.acceptance} className={inputCls} />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">承诺交付日 *</label>
                      <input name="due" type="date" required defaultValue={r.due} className={inputCls} />
                    </div>
                    {spec.cmd === "arrange" && (
                      <p className="text-xs text-slate-500">
                        交付日尚未确定?{" "}
                        <button
                          type="button"
                          onClick={() => onSwitchCommand(r.id, "assign")}
                          className="text-indigo-600 font-medium hover:underline cursor-pointer"
                        >
                          仅指派负责人
                        </button>
                      </p>
                    )}
                  </>
                )}

                {["assign", "handover"].includes(cmd) && <>
                  <label className="block text-xs font-semibold text-slate-700 space-y-1">
                    <span>{cmd === "handover" ? "邀请接手人" : "指派开发跟进人"} *</span>
                    <select name="owner" required defaultValue={
                      workers.find((u) => u.id === (modern ? r.preferred : r.owner || r.preferred))?.id
                      || workers.find((u) => u.id === proj?.owner)?.id || ""
                    } className={inputCls}>
                      <option value="">{workers.length ? "请选择开发人员" : "暂无合格成员，请联系管理员"}</option>
                      {workers.map((u) => (
                        <option key={u.id} value={u.id}>{u.name} · {u.team}{u.id === r.preferred ? "（业务期望）" : ""}</option>
                      ))}
                    </select>
                  </label>
                  {cmd === "handover" && <HandoverFields r={r} inputCls={inputCls} />}
                  {modern && cmd === "assign" && <p className="text-xs text-slate-600">指定后仍需开发人员本人接单。</p>}
                </>}
                {["receive", "cancel_handover"].includes(cmd) && <TransferDetails r={r} data={data} />}
                {cmd === "receive" && <p className="text-xs text-slate-700">{r.due ? `接手后继续按 ${r.due} 的承诺办理。` : "接手后需重新评估交付约定。"}</p>}
                {cmd === "resume" && <p className="text-xs text-slate-700">
                  暂缓前为「{r.pausedFrom}」，{r.review} 复核。{r.resumeDev && "开发已同意恢复。"}{r.resumeBiz && "业务已同意恢复。"}全部确认后恢复办理。
                </p>}
                {["decline", "release", "cancel_handover", "revise_terms", "confirm_terms", "resume"].includes(cmd) &&
                  <label className="block text-xs font-semibold text-slate-700 space-y-1">
                    <span>{["confirm_terms", "resume"].includes(cmd) ? "确认说明（选填）" : title + "原因 *"}</span>
                    <textarea name="note" required={!["confirm_terms", "resume"].includes(cmd)} rows={3} maxLength={1800} className={inputCls} />
                  </label>}

                {spec.cmd === "progress" && (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">进展说明 *</label>
                      <textarea name="note" required rows={3} placeholder="已完成哪些工作? 是否有延期风险?" className={inputCls} />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">开发预计交付日 (选填)</label>
                      <input name="forecastDue" type="date" defaultValue={r.forecastDue || ""} className={inputCls} />
                    </div>
                  </>
                )}

                {spec.cmd === "add_task" && (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">子任务名称 *</label>
                      <input name="title" required maxLength={100} className={inputCls} />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">执行人 *</label>
                      <select name="owner" required defaultValue={workers.some((u) => u.id === r.owner) ? r.owner : ""} className={inputCls}>
                        <option value="">{workers.length ? "请选择执行人" : "暂无合格成员，请联系管理员"}</option>
                        {workers.map((u) => (
                          <option key={u.id} value={u.id}>{u.name} · {u.team}</option>
                        ))}
                      </select>
                    </div>
                  </>
                )}

                {spec.cmd === "request_change" && <RequestChangeFields r={r} inputCls={inputCls} />}

                {spec.cmd === "link" && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">关联到原需求 *</label>
                    <select name="related" required defaultValue={r.related} className={inputCls}>
                      <option value="">请选择原需求</option>
                      {data.requests.filter((x) => x.id !== r.id).map((x) => (
                        <option key={x.id} value={x.id}>{x.id} · {x.title}</option>
                      ))}
                    </select>
                  </div>
                )}

                {["accept", "return", "deliver"].includes(cmd) && <section className="text-xs text-slate-700 rounded-xl bg-slate-50 p-3 space-y-1">
                  <strong>当前验收条件 · {r.due || "日期未记录"}</strong>
                  <p className="whitespace-pre-wrap">{r.acceptance || "未记录验收条件"}</p>
                  {cmd !== "deliver" && (currentRound ? <>
                    <strong className="block pt-2">第 {r.rounds?.length} 轮交付 · {data.users.find((u) => u.id === currentRound.who)?.name || "未记录"} · {formatDt(currentRound.at)}</strong>
                    <p className="whitespace-pre-wrap">{currentRound.text}</p>
                  </> : <p>历史交付未分轮记录，请先核对办理记录与附件。</p>)}
                  {cmd === "accept" && <p className="text-emerald-800">确认通过后本单将结束。{r.transfer && "待确认的交接也将关闭。"}</p>}
                </section>}
                {cmd === "accept" && <label className="block text-xs font-semibold text-slate-700 space-y-1">
                  <span>验收意见（选填）</span>
                  <textarea name="note" rows={3} maxLength={1800} className={inputCls} />
                </label>}
                {modern && cmd === "defer" && <ReviewDate inputCls={inputCls} />}
                {cmd === "scope" && <p className="text-sm">{r.scope ? "将本单移出本期范围" : "将本单纳入本期范围"}</p>}
                {cmd === "reject" && <p className="text-xs text-rose-700">确认后需求将终止。若只需推迟办理，请选择暂缓。</p>}
                {["ask", "supplement", "return", "defer", "reject", "deliver", "scope"].includes(spec.cmd) && (
                  <>
                    {spec.cmd === "supplement" && r.note && (
                      <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs">
                        <span className="font-semibold text-amber-800">开发需要补充的资料:</span>
                        <p className="text-slate-700 mt-1">{r.note}</p>
                      </div>
                    )}
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {spec.cmd === "deliver" ? "交付内容与核对说明 *" : spec.cmd === "return" ? "不符合验收条件的地方 *" : "说明 *"}
                      </label>
                      <textarea name="note" required rows={3} placeholder="请写明具体信息以便对方操作" className={inputCls} />
                    </div>
                    {["supplement", "deliver"].includes(spec.cmd) && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                          {spec.cmd === "deliver" ? "交付附件 (支持拖拽多选)" : "补充附件 (支持拖拽多选)"}
                        </label>
                        <MultiFileUploader files={uploadFiles} onChange={setUploadFiles} onReadingChange={setReading} compact />
                      </div>
                    )}
                  </>
                )}

                {["start", "claim"].includes(spec.cmd) && (
                  <p className="text-sm text-slate-600">
                    {spec.cmd === "claim" ? "确认接单后，您将负责评估该需求。" : "确认开始开发并按当前约定交付。"}
                  </p>
                )}
              </>
            )}

            {unavailable && <p role="alert" className="col-span-full text-xs text-rose-700">办理权限或目标记录已变化，请关闭窗口后查看最新单据。</p>}
            {error && (
              <div role="alert" className="col-span-full text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-2">
                <span>{error}</span>
                {conflict && (
                  <button type="button" onClick={inspectLatest} disabled={submitting} className="font-semibold underline shrink-0 cursor-pointer">
                    {spec.type === "capture" ? "刷新范围" : spec.type === "new" ? "刷新项目规则" : "查看最新原单"}
                  </button>
                )}
              </div>
            )}
            {reviewedLatest && (
              <div role="status" className="col-span-full rounded-xl bg-indigo-50 border border-indigo-200 px-3.5 py-3 text-xs text-indigo-900 space-y-1.5">
                {r ? (
                  <>
                    <strong>最新原单 · {r.id} · {r.presentation.label}</strong>
                    <p>跟进人　{data.users.find((u) => u.id === r.owner)?.name || "待指派"}　承诺交付日　{r.due || "待排期"}</p>
                    <p>验收条件　{r.acceptance || "待确认"}</p>
                    <p>最近办理　{r.events.at(-1)?.text || "暂无记录"}</p>
                    <p>{unavailable ? "此操作已不可用，请查看当前办理状态。" : "请核对保留的输入，确认后重新提交。"}</p>
                    <button type="button" className="underline cursor-pointer" onClick={() => onOpenDetails(r.id)}>
                      放弃输入并查看完整单据
                    </button>
                  </>
                ) : spec.type === "new" ? "项目规则已刷新，请核对项目与接单人后再提交。" : "范围已刷新，请核对上方清单后重新确认。"}
              </div>
            )}
          </div>

          <footer className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5 shrink-0">
            <button type="button" onClick={onClose} className="h-9 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer">
              取消
            </button>
            <button type="submit" disabled={submitting || reading || conflict || unavailable || emptyCapture || invalidPlanner || (spec.type === "new" && !data.projects.length)} className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold shadow-xs cursor-pointer">
              {submitting ? "处理中..." : reading ? "读取附件中…" : spec.type === "new" ? "提交需求" : cmd === "accept" ? "确认验收通过" : "确认提交"}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}
