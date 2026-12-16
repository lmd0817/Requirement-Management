import { useEffect, useRef, useState } from "react";
import { ArrowRight, FileText, Search, X } from "lucide-react";
import type { AppStateData, PageKey } from "../types/demand";
import { PAGE_META } from "./app-shell";
import { WorkStatus } from "./work-status";
import { EmptyState } from "./ui-badges";

interface CommandPaletteProps {
  open: boolean;
  data: AppStateData;
  onClose: () => void;
  onSelectRequest: (id: string) => void;
  onNavigate: (page: PageKey) => void;
}

export function CommandPalette({
  open,
  data,
  onClose,
  onSelectRequest,
  onNavigate,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  if (!open) return null;

  const q = query.trim().toLowerCase();
  const hits = data.requests
    .filter((r) => {
      const pName = data.projects.find((p) => p.id === r.project)?.name || "";
      const ownerName = data.users.find((u) => u.id === r.owner)?.name || "";
      return [r.id, r.title, pName, ownerName, r.presentation.title, r.presentation.state, r.presentation.label, r.nextStep.label].join(" ")
        .toLowerCase()
        .includes(q);
    })
    .slice(0, 10);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4">
      <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="全局搜索"
        className="relative w-full max-w-xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden z-10"
      >
        <div className="flex items-center gap-2.5 px-4 h-12 border-b border-slate-100">
          <Search className="h-4 w-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            id="global-query"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="输入单号 (如 REQ-1048)、需求名称、项目或人员..."
            className="flex-1 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="h-7 w-7 grid place-items-center rounded-md text-slate-400 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2">
          {!q && data.pages.length > 1 && (
            <div className="mb-2">
              <p className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-400">快速跳转</p>
              <div className="flex flex-wrap gap-1.5 px-2 pb-2">
                {data.pages.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      onNavigate(p);
                      onClose();
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-xs font-medium text-slate-700 cursor-pointer"
                  >
                    {PAGE_META[p]?.label || p}
                  </button>
                ))}
              </div>
            </div>
          )}

          <p className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-400">
            匹配需求 ({hits.length})
          </p>
          {hits.length ? (
            <div className="space-y-0.5">
              {hits.map((r) => {
                const proj = data.projects.find((p) => p.id === r.project)?.name || "";
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      onSelectRequest(r.id);
                      onClose();
                    }}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-slate-50 text-left transition cursor-pointer group"
                  >
                    <span className="h-8 w-8 rounded-lg bg-indigo-50 text-indigo-600 grid place-items-center shrink-0">
                      <FileText className="h-4 w-4" />
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono text-slate-400">{r.id}</span>
                        <span className="text-sm font-medium text-slate-900 truncate group-hover:text-indigo-600">
                          {r.title}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">{proj}</div>
                    </div>
                    <WorkStatus r={r} compact />
                    <ArrowRight className="h-3.5 w-3.5 text-slate-300 group-hover:text-indigo-500 shrink-0" />
                  </button>
                );
              })}
            </div>
          ) : (
            <EmptyState title="没有找到匹配的需求" desc="尝试换个关键词或单号" />
          )}
        </div>
      </div>
    </div>
  );
}
