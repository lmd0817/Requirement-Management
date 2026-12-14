import React, { useEffect, useState } from "react";
import { X } from "lucide-react";
import { COMMAND_LABELS, userHasRole } from "../lib/workflow-rules";
import type { AppStateData, RequestRecord } from "../types/demand";
import { ChangeDecisionFields } from "./change-decision-form";
import { type EncodedFile, MultiFileUploader } from "./file-uploader";
import { NewRequestFields } from "./new-request-form";

export type ModalSpec =
  | { type: "new" }
  | { type: "capture" }
  | { type: "command"; id: string; cmd: string; item?: number }
  | null;

interface CommandModalProps {
  spec: ModalSpec;
  data: AppStateData;
  selectedProject: string;
  onClose: () => void;
  onSubmitNew: (payload: Record<string, unknown>) => Promise<void>;
  onSubmitCommand: (id: string, payload: Record<string, unknown>) => Promise<void>;
  onSubmitBaseline: (payload: Record<string, unknown>) => Promise<void>;
  onSwitchCommand: (id: string, cmd: string) => void;
  onInspectLatest?: (id: string) => void;
}

export function CommandModal({
  spec,
  data,
  selectedProject,
  onClose,
  onSubmitNew,
  onSubmitCommand,
  onSubmitBaseline,
  onSwitchCommand,
  onInspectLatest,
}: CommandModalProps) {
  const [error, setError] = useState("");
  const [conflictId, setConflictId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [captureProj, setCaptureProj] = useState(selectedProject || data.projects[0]?.id || "");
  const [uploadFiles, setUploadFiles] = useState<EncodedFile[]>([]);

  useEffect(() => {
    setError("");
    setConflictId("");
    setUploadFiles([]);
  }, [spec]);

  if (!spec) return null;

  const r: RequestRecord | undefined =
    spec.type === "command" ? data.requests.find((x) => x.id === spec.id) : undefined;
  const proj = r ? data.projects.find((p) => p.id === r.project) : undefined;
  const workers = data.users.filter((u) => userHasRole(u, "交付负责人") && u.active !== false);
  const isSplitCompare =
    spec.type === "command" && (spec.cmd === "impact" || spec.cmd === "decide");

  async function handleFormSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting || !spec) return;
    setSubmitting(true);
    setError("");
    setConflictId("");

    const fd = new FormData(e.currentTarget);
    const payload: Record<string, unknown> = {};
    fd.forEach((val, key) => {
      if (key !== "attachment") payload[key] = val;
    });
    if (uploadFiles.length > 0) {
      payload.files = uploadFiles.map((f) => ({ name: f.name, content: f.content }));
    }

    try {
      if (spec.type === "new") await onSubmitNew(payload);
      else if (spec.type === "capture") await onSubmitBaseline({ ...payload, revision: data.revision });
      else if (spec.type === "command" && r) {
        await onSubmitCommand(r.id, { ...payload, cmd: spec.cmd, version: r.version, item: spec.item });
      }
      setUploadFiles([]);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "提交失败";
      const status = (err as { status?: number })?.status;
      if (status === 409 && r) {
        setConflictId(r.id);
        setError(msg + "。当前表单保留了您的输入, 请查看最新单据后重试。");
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
        : COMMAND_LABELS[spec.cmd] || "办理需求";

  const activeChange =
    spec.type === "command" && r
      ? r.changes.find((c) => String(c.id) === String(spec.item)) ||
        r.changes.find((c) => c.status === (spec.cmd === "impact" ? "待评估" : "待决策"))
      : undefined;

  const inputCls =
    "w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-xs" onClick={onClose} />
      <section
        role="dialog"
        aria-modal="true"
        className={`relative bg-white rounded-2xl border border-slate-200 shadow-2xl z-10 w-full max-h-[90vh] flex flex-col overflow-hidden ${
          isSplitCompare ? "max-w-4xl" : "max-w-xl"
        }`}
      >
        <header className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-base font-bold text-slate-900">{title}</h2>
            {r && (
              <p className="text-xs text-slate-500 mt-0.5">
                <span className="font-mono">{r.id}</span> · {r.title}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 grid place-items-center rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <form id="edit-form" onSubmit={handleFormSubmit} className="flex-1 overflow-y-auto flex flex-col">
          <div className={`p-6 flex-1 ${isSplitCompare ? "grid grid-cols-1 md:grid-cols-12 gap-6" : "space-y-4"}`}>
            {spec.type === "new" && (
              <NewRequestFields
                data={data}
                selectedProject={selectedProject}
                inputCls={inputCls}
                files={uploadFiles}
                onFilesChange={setUploadFiles}
              />
            )}

            {spec.type === "capture" && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">所属项目</label>
                  <select
                    name="project"
                    value={captureProj}
                    onChange={(e) => setCaptureProj(e.target.value)}
                    className={inputCls}
                  >
                    {data.projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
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
                    将固化以下 {data.requests.filter((x) => x.project === captureProj && x.scope).length} 条已纳入本期范围的需求:
                  </p>
                  <ul className="space-y-1 max-h-40 overflow-y-auto text-slate-600">
                    {data.requests
                      .filter((x) => x.project === captureProj && x.scope)
                      .map((x) => (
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
                cmd={spec.cmd}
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
                    {spec.cmd === "assess" && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">评估说明 *</label>
                        <textarea name="note" required rows={3} className={inputCls} />
                      </div>
                    )}
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">建议验收条件 *</label>
                      <textarea name="acceptance" required rows={3} defaultValue={r.acceptance} className={inputCls} />
                    </div>
                    {spec.cmd === "take" && (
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

                {["plan", "arrange"].includes(spec.cmd) && (
                  <>
                    {spec.cmd === "arrange" && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">开发跟进人 *</label>
                        <select name="owner" required defaultValue={r.owner || r.preferred || proj?.owner || ""} className={inputCls}>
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

                {spec.cmd === "assign" && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">指派开发跟进人 *</label>
                    <select name="owner" required defaultValue={r.owner || r.preferred || proj?.owner || ""} className={inputCls}>
                      {workers.map((u) => (
                        <option key={u.id} value={u.id}>{u.name} · {u.team}</option>
                      ))}
                    </select>
                  </div>
                )}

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
                      <select name="owner" required defaultValue={r.owner} className={inputCls}>
                        {workers.map((u) => (
                          <option key={u.id} value={u.id}>{u.name} · {u.team}</option>
                        ))}
                      </select>
                    </div>
                  </>
                )}

                {spec.cmd === "request_change" && (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">希望调整什么 *</label>
                      <textarea name="proposal" required rows={2} className={inputCls} />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">变更原因 *</label>
                      <textarea name="reason" required rows={2} className={inputCls} />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">建议新验收条件 *</label>
                      <textarea name="acceptance" required rows={2} defaultValue={r.acceptance} className={inputCls} />
                    </div>
                  </>
                )}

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
                        <MultiFileUploader files={uploadFiles} onChange={setUploadFiles} compact />
                      </div>
                    )}
                  </>
                )}

                {["accept", "start", "claim"].includes(spec.cmd) && (
                  <p className="text-sm text-slate-600">
                    确认执行「{COMMAND_LABELS[spec.cmd]}」操作并同步状态给相关协作人员?
                  </p>
                )}
              </>
            )}

            {error && (
              <div role="alert" className="col-span-full text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-2">
                <span>{error}</span>
                {conflictId && onInspectLatest && (
                  <button type="button" onClick={() => onInspectLatest(conflictId)} className="font-semibold underline shrink-0 cursor-pointer">
                    查看最新原单
                  </button>
                )}
              </div>
            )}
          </div>

          <footer className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5 shrink-0">
            <button type="button" onClick={onClose} className="h-9 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer">
              取消
            </button>
            <button type="submit" disabled={submitting} className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold shadow-xs cursor-pointer">
              {submitting ? "正在保存..." : spec.type === "new" ? "提交需求" : "确认提交"}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}
