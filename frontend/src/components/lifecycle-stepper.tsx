import { Check, XCircle } from "lucide-react";
import type { DisplaySettings, RequestRecord } from "../types/demand";
import { PhaseBadge } from "./work-status";

export function LifecycleStepper({ request, display }: { request: RequestRecord; display: DisplaySettings }) {
  const { phase, stopped, ended, label } = request.presentation;
  return (
    <ol aria-label="办理进度" className="grid grid-cols-3 sm:grid-cols-6 gap-y-2 px-2 sm:px-4 py-2.5 bg-slate-50/70 border-b border-slate-200 shrink-0">
      {display.titles.map((title, index) => {
        const current = index === phase;
        const done = index < phase || (current && ended && !stopped);
        return (
          <li key={title} aria-current={current ? "step" : undefined}
            className="flex items-center gap-1.5 text-xs justify-center sm:justify-start last:sm:justify-end">
            {current && !stopped ? <PhaseBadge style={display.prefs.phases[index]} title={title} /> : (
              <span className={`inline-flex items-center gap-1 ${done ? "text-emerald-800" : current ? "text-rose-700" : "text-slate-500"}`}>
                {done ? <Check className="size-4" aria-label="已完成" /> : current ? <XCircle className="size-4" aria-label={label} /> : index + 1}
                {title}
              </span>
            )}
            {index < display.titles.length - 1 && <span className={`hidden sm:block flex-1 h-px mr-2 ${done ? "bg-emerald-300" : "bg-slate-200"}`} />}
          </li>
        );
      })}
    </ol>
  );
}
