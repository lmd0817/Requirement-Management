import { useEffect, useRef } from "react";
import { ArrowRight, ChevronLeft, ChevronRight, X } from "lucide-react";
import { formatDt, getHandoff, getNextStep, getOpenChange } from "../lib/workflow-rules";
import type { AppStateData, RequestRecord } from "../types/demand";
import { TicketMeta } from "./request-table";
import { RiskFlags, WorkStatus } from "./work-status";

interface PreviewProps {
  data: AppStateData;
  rows: RequestRecord[];
  index: number;
  onPreview: (id: string) => void;
  onClose: () => void;
  onSelect: (id: string, tab?: string) => void;
  onQuickCommand: (id: string, cmd: string, item?: number) => void;
}

export function BoardPreview({ data, rows, index, onPreview, onClose, onSelect, onQuickCommand }: PreviewProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const r = rows[index];
  const flow = getHandoff(r, data.users, data.projects);
  const step = getNextStep(r, data.me);
  const change = getOpenChange(r);
  const round = r.rounds?.at(-1);
  const result = round?.result;
  const event = r.events.at(-1);
  const pendingTasks = r.tasks.filter(t => !t.done).length;
  const command = step.cmd && r.actions.includes(step.cmd) && !step.inspect ? step.cmd : undefined;
  const user = (id?: string) => data.users.find(u => u.id === id)?.name || "未记录";
  const entry = (label: string, who?: string, at?: string, text?: string) => (
    <div className="border-t border-slate-100 pt-3">
      <h3 className="text-sm font-semibold text-slate-900">{label}</h3>
      <p className="mt-1 text-xs text-slate-500">{user(who)} · {formatDt(at)}</p>
      {text && <p className="mt-1 line-clamp-4 whitespace-pre-wrap">{text}</p>}
    </div>
  );
  const move = (delta: number) => onPreview(rows[(index + delta + rows.length) % rows.length].id);

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => { content.current?.scrollTo(0, 0); }, [r.id]);

  return (
    <dialog ref={dialog} aria-label="需求预览" data-preview={r.id}
      onCancel={e => { e.preventDefault(); onClose(); }}
      onKeyDown={e => {
        e.stopPropagation();
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          move(e.key === "ArrowLeft" ? -1 : 1);
        }
      }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
      className="m-auto max-h-none w-[min(34rem,96vw)] max-w-none overflow-hidden rounded-xl bg-white text-slate-900 shadow-xl backdrop:bg-slate-900/30">
      <div className="flex max-h-[93dvh] flex-col">
        <div className="flex items-center justify-between gap-1 border-b border-slate-200 px-3 py-2 text-xs text-slate-600">
          <span>需求预览</span>
          <div className="flex items-center gap-1 tabular-nums">
            <button type="button" aria-label="上一条" disabled={rows.length < 2}
              onClick={() => move(-1)} className="grid size-8 cursor-pointer place-items-center rounded-md hover:bg-slate-100 disabled:opacity-40">
              <ChevronLeft className="size-4" />
            </button>
            <span aria-live="polite">{index + 1} / {rows.length}</span>
            <button type="button" aria-label="下一条" disabled={rows.length < 2}
              onClick={() => move(1)} className="grid size-8 cursor-pointer place-items-center rounded-md hover:bg-slate-100 disabled:opacity-40">
              <ChevronRight className="size-4" />
            </button>
          </div>
          <button type="button" aria-label="关闭预览" onClick={onClose}
            className="grid size-8 cursor-pointer place-items-center rounded-md hover:bg-slate-100">
            <X className="size-4" />
          </button>
        </div>
        <div ref={content} className="min-h-0 space-y-4 overflow-y-auto overscroll-contain p-4 text-[13px] leading-relaxed text-slate-700 wrap-anywhere sm:p-5">
          <div>
            <h2 className="text-lg font-semibold text-slate-950" aria-live="polite">{r.title}</h2>
            <TicketMeta r={r} data={data} />
            <div className="mt-3 flex flex-wrap items-center gap-2"><WorkStatus r={r} compact /><RiskFlags r={r} /></div>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="font-semibold text-slate-900">
              {r.presentation.ended ? "办理结果" : "下一步"} · {flow.instruction}
            </p>
            {!r.presentation.ended && <p className="mt-1">经办人　{flow.actor}</p>}
            {r.transfer && <p>接手截止　{formatDt(r.transfer.expires)}</p>}
            {r.review && <p>复核日期　{r.review}</p>}
            {change && <p className="mt-1 text-xs text-amber-800">变更尚未决定，暂不能提交交付或通过验收。</p>}
            {!!pendingTasks && <p className="mt-1 text-xs">还有 {pendingTasks} 项内部任务未完成。</p>}
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 [&_dt]:text-slate-500">
            <dt>提交人</dt><dd>{user(r.author)}</dd>
            {r.bizOwner && r.bizOwner !== r.author && <><dt>业务经办人</dt><dd>{user(r.bizOwner)}</dd></>}
            {r.origin && r.events[0]?.actor !== r.author && <><dt>代建人</dt><dd>{user(r.events[0]?.actor)}</dd></>}
            <dt>开发跟进人</dt><dd>{r.owner ? user(r.owner) : "尚未指定"}</dd>
            {data.display.prefs.showDates && <>
              <dt>承诺交付日</dt><dd>{r.due || "尚未承诺"}</dd>
              <dt>开发预计</dt><dd>{r.forecastDue || "未填写"}</dd>
            </>}
          </dl>
          {change && entry("变更 · " + change.status, change.author, change.at, change.proposal)}
          {change?.impact && entry("开发评估", change.assessor, change.assessed, change.impact)}
          {r.acceptance && <div><h3 className="font-semibold">{r.due ? "约定验收条件" : "期望结果"}</h3>
            <p className="mt-1 line-clamp-4 whitespace-pre-wrap">{r.acceptance}</p></div>}
          {round && entry(`第 ${r.rounds!.length} 轮 · 开发交付`, round.who, round.at, round.text)}
          {!!round?.files?.length && <p>本轮附件　{round.files.map(f => f.name).join("、")}</p>}
          {result && entry(result.changed ? "变更决定 · 重新交付" : result.pass === true ? "业务验收 · 通过"
            : result.pass === false ? "业务验收 · 退回" : "本轮处理记录", result.who, result.at, result.text)}
          <div><h3 className="font-semibold">原始业务问题</h3>
            <p className="mt-1 line-clamp-4 whitespace-pre-wrap">{r.description}</p></div>
          {event && entry("最近办理", event.actor, event.at, event.text)}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 p-3 text-xs">
          <button type="button" onClick={() => onSelect(r.id, "summary")}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 hover:bg-slate-50">
            完整详情 <ArrowRight className="size-3" />
          </button>
          {(command || step.inspect || step.tab === "tasks" || step.tab === "changes") && (
            <button type="button" data-cmd={command}
              onClick={() => command ? onQuickCommand(r.id, command, step.item) : onSelect(r.id, step.tab || "summary")}
              className="cursor-pointer rounded-lg bg-indigo-600 px-3 py-2 font-medium text-white hover:bg-indigo-700">
              {step.label}
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}
