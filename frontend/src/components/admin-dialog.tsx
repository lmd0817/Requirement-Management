import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import type { UserItem } from "../types/demand";

export const inputCls = "mt-1 block w-full min-w-0 h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-sm font-normal text-slate-900 focus:border-indigo-500 disabled:bg-slate-50 disabled:text-slate-500";
export const secondary = "inline-flex items-center justify-center gap-1.5 px-3 h-9 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer";
export const primary = "px-4 h-9 rounded-lg text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 cursor-pointer";
export const danger = "px-4 h-9 rounded-lg text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 cursor-pointer";

export function identity(user: UserItem) {
  return `${user.name} · ${user.team}（${user.username || user.id}）`;
}

export function AdminDialog({ title, busy, onClose, children, wide = false }: {
  title: string;
  busy: boolean;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={heading}
      onCancel={(e) => { e.preventDefault(); if (!busy) onClose(); }}
      onKeyDown={(e) => e.stopPropagation()}
      className={`m-auto w-[calc(100%_-_1.5rem)] max-h-[92dvh] rounded-2xl bg-white shadow-2xl backdrop:bg-slate-900/45 backdrop:backdrop-blur-xs ${wide ? "max-w-2xl" : "max-w-lg"}`}
    >
      <header className="sticky top-0 z-10 bg-white px-4 sm:px-6 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
        <h2 id={heading} className="text-base font-bold text-slate-900 break-all">{title}</h2>
        <button type="button" aria-label="关闭" disabled={busy} onClick={onClose}
          className="size-8 grid shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer">
          <X className="size-4" />
        </button>
      </header>
      {children}
    </dialog>
  );
}

export function AdminError({ error }: { error: string }) {
  return error ? <p role="alert" className="rounded-lg bg-rose-50 p-3 text-xs leading-5 text-rose-700">{error}</p> : null;
}
