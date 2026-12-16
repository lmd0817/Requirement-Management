import React, { useState } from "react";
import { MessageSquare, Send } from "lucide-react";
import { formatDt, publicRoleLabel } from "../lib/workflow-rules";
import type { AppStateData, AttachmentItem, RequestRecord } from "../types/demand";
import { AttachmentChips, type EncodedFile, MultiFileUploader } from "./file-uploader";
import { EmptyState, UserAvatar } from "./ui-badges";

export function RequestCommentsTab({
  request: r,
  data,
  onSubmitComment,
  onPreviewImage,
}: {
  request: RequestRecord;
  data: AppStateData;
  onSubmitComment: (rid: string, text: string, files: EncodedFile[]) => Promise<void>;
  onPreviewImage: (file: AttachmentItem) => void;
}) {
  const [text, setText] = useState("");
  const [files, setFiles] = useState<EncodedFile[]>([]);
  const [reading, setReading] = useState(false);
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState("");

  const comments = r.comments || [];

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (sending || reading) return;
    if (!text.trim() && !files.length) {
      setErr("请输入讨论内容或添加附件");
      return;
    }
    setSending(true);
    setErr("");
    try {
      await onSubmitComment(r.id, text, files);
      setText("");
      setFiles([]);
    } catch (error) {
      setErr(error instanceof Error ? error.message : "发送失败");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="rounded-xl bg-indigo-50/50 border border-indigo-100 px-3.5 py-2.5 text-xs text-indigo-800 flex items-center gap-2">
        <MessageSquare className="h-3.5 w-3.5 shrink-0" />
        <span>轻量讨论区用于细节确认与沟通补充, 不会改变当前需求状态或打回流程。</span>
      </div>

      {comments.length ? (
        <div className="space-y-3.5">
          {comments.map((c) => {
            const u = data.users.find((x) => x.id === c.author);
            const isMine = c.author === data.me;
            return (
              <article
                key={c.id}
                className={`rounded-xl border p-3.5 space-y-2 ${
                  isMine ? "bg-indigo-50/30 border-indigo-200/80" : "bg-white border-slate-200"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <UserAvatar user={u} size="sm" />
                    <span className="text-xs font-semibold text-slate-900">{u?.name || c.author}</span>
                    {u && (
                      <span className="text-[11px] text-slate-400">
                        {publicRoleLabel(u.role)}
                      </span>
                    )}
                  </div>
                  <time className="text-[11px] text-slate-400 tabular-nums">{formatDt(c.at)}</time>
                </div>

                {c.text && (
                  <p className="text-sm text-slate-800 whitespace-pre-line leading-relaxed">
                    {c.text}
                  </p>
                )}

                {c.files && c.files.length > 0 && (
                  <div className="pt-1">
                    <AttachmentChips items={c.files} onPreview={onPreviewImage} />
                  </div>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <EmptyState title="暂无讨论消息" desc="有需求细节需要三方沟通? 直接在下方发起讨论" />
      )}

      <form onSubmit={handleSend} className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={3}
          maxLength={1800}
          placeholder="输入讨论内容, 或补充截图与说明文件..."
          className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50/50 focus:bg-white text-sm focus:outline-none focus:border-indigo-500"
        />
        <MultiFileUploader files={files} onChange={setFiles} onReadingChange={setReading} compact />
        {err && <p className="text-xs text-rose-600">{err}</p>}
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={sending || reading}
            className="h-8 px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
          >
            <Send className="h-3.5 w-3.5" />
            {sending ? "发送中..." : "发送讨论"}
          </button>
        </div>
      </form>
    </div>
  );
}
