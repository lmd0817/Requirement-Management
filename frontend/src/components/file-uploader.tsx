import { useEffect, useState } from "react";
import { Download, Eye, Paperclip, Trash2, UploadCloud, X } from "lucide-react";
import { downloadAttachment, fetchPreviewBlobUrl } from "../lib/api-client";
import type { AttachmentItem } from "../types/demand";

export interface EncodedFile {
  name: string;
  size: number;
  content: string;
}

const IMAGE_RE = /\.(png|jpe?g|gif|webp|svg)$/i;
export const isImageFile = (name: string) => IMAGE_RE.test(name);

async function encodeFile(file: File): Promise<EncodedFile> {
  if (file.size > 2097152) {
    throw new Error(`文件「${file.name}」超过 2 MiB 上限`);
  }
  const content = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(new Error(`读取「${file.name}」失败`));
    reader.readAsDataURL(file);
  });
  return { name: file.name, size: file.size, content };
}

export function MultiFileUploader({
  files,
  onChange,
  onReadingChange,
  compact = false,
}: {
  files: EncodedFile[];
  onChange: (next: EncodedFile[]) => void;
  onReadingChange: (reading: boolean) => void;
  compact?: boolean;
}) {
  const [dragOver, setDragOver] = useState(false);
  const [reading, setReading] = useState(false);
  const [err, setErr] = useState("");

  async function addFiles(list: FileList | null) {
    if (!list?.length || reading) return;
    const added = Array.from(list);
    if (files.length + added.length > 8) {
      setErr("本次选择未添加，最多可附 8 个文件。");
      return;
    }
    if ([...files, ...added].reduce((sum, f) => sum + f.size, 0) > 12 * 1024 * 1024) {
      setErr("本次选择未添加，附件总大小不能超过 12 MiB。");
      return;
    }
    setErr("");
    setReading(true);
    onReadingChange(true);
    try {
      const encoded = await Promise.all(added.map(encodeFile));
      onChange([...files, ...encoded]);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "附件读取失败");
    } finally {
      setReading(false);
      onReadingChange(false);
    }
  }

  return (
    <div className="space-y-2">
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          addFiles(e.dataTransfer.files);
        }}
        className={`flex items-center justify-center gap-2 rounded-xl border border-dashed transition cursor-pointer ${
          compact ? "px-3 py-2 text-xs" : "px-4 py-4 text-xs"
        } ${
          dragOver
            ? "border-indigo-500 bg-indigo-50/70 text-indigo-700"
            : "border-slate-300 bg-slate-50/60 hover:border-indigo-400 text-slate-600"
        }`}
      >
        <UploadCloud className="h-4 w-4 text-indigo-500 shrink-0" />
        <span>{reading ? "正在读取附件…" : "拖拽或点击添加附件（最多 8 个，单个 2 MiB，合计 12 MiB）"}</span>
        <input
          type="file"
          multiple
          disabled={reading}
          className="hidden"
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </label>

      {err && <p role="alert" className="text-[11px] text-rose-600">{err}</p>}

      {files.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {files.map((f, idx) => (
            <li
              key={`${f.name}-${idx}`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-xs text-slate-700"
            >
              <Paperclip className="h-3 w-3 text-slate-400" />
              <span className="max-w-44 truncate">{f.name}</span>
              <span className="text-[10px] text-slate-400">({Math.max(1, Math.round(f.size / 1024))}KB)</span>
              <button
                type="button"
                disabled={reading}
                onClick={() => {
                  setErr("");
                  onChange(files.filter((_, i) => i !== idx));
                }}
                className="text-slate-400 hover:text-rose-600 cursor-pointer"
                aria-label="移除附件"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function AttachmentChips({
  items,
  onPreview,
}: {
  items: AttachmentItem[];
  onPreview: (file: AttachmentItem) => void;
}) {
  if (!items.length) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {items.map((f) => {
        const img = isImageFile(f.name);
        return (
          <div
            key={f.id}
            className="inline-flex items-center rounded-lg border border-slate-200 bg-white overflow-hidden text-xs"
          >
            <button
              type="button"
              onClick={() => (img ? onPreview(f) : downloadAttachment(f.id, f.name))}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 hover:bg-slate-50 font-medium text-slate-700 cursor-pointer"
            >
              {img ? (
                <Eye className="h-3.5 w-3.5 text-indigo-600" />
              ) : (
                <Download className="h-3.5 w-3.5 text-indigo-600" />
              )}
              <span className="max-w-48 truncate">{f.name}</span>
            </button>
            {img && (
              <button
                type="button"
                title="下载原文件"
                onClick={() => downloadAttachment(f.id, f.name)}
                className="px-2 py-1.5 border-l border-slate-200 hover:bg-slate-50 text-slate-500 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function ImagePreviewModal({
  file,
  onClose,
}: {
  file: AttachmentItem | null;
  onClose: () => void;
}) {
  const [url, setUrl] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!file) {
      setUrl("");
      return;
    }
    let active = true;
    let objectUrl = "";
    setErr("");
    fetchPreviewBlobUrl(file.id)
      .then((u) => {
        objectUrl = u;
        if (active) setUrl(u);
        else URL.revokeObjectURL(u);
      })
      .catch((e) => {
        if (active) setErr(e instanceof Error ? e.message : "预览加载失败");
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file]);

  if (!file) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-slate-900/75 backdrop-blur-xs" onClick={onClose} />
      <section role="dialog" aria-modal="true" className="relative bg-white rounded-2xl shadow-2xl z-10 max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        <header className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
          <span className="text-sm font-semibold text-slate-900 truncate">{file.name}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => downloadAttachment(file.id, file.name)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />下载
            </button>
            <button type="button" onClick={onClose} className="h-8 w-8 grid place-items-center rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer">
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>
        <div className="flex-1 overflow-auto p-6 bg-slate-100 grid place-items-center min-h-64">
          {err ? (
            <p className="text-xs text-rose-600">{err}</p>
          ) : url ? (
            <img src={url} alt={file.name} className="max-w-full max-h-[72vh] rounded-lg shadow-sm object-contain" />
          ) : (
            <p className="text-xs text-slate-500">正在加载高清图片...</p>
          )}
        </div>
      </section>
    </div>
  );
}
