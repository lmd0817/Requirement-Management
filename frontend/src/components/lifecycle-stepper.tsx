import { Check, PauseCircle, XCircle } from "lucide-react";

const STAGES = [
  { key: "已提交", label: "业务提交" },
  { key: "评估中", label: "需求评估" },
  { key: "已排期", label: "确认排期" },
  { key: "开发中", label: "开发交付" },
  { key: "待验收", label: "业务验收" },
  { key: "已完成", label: "已闭环" },
];

export function LifecycleStepper({ status }: { status: string }) {
  const isDeferred = status === "暂缓";
  const isRejected = status === "未采纳";
  const isSupplement = status === "待补充";

  let activeIdx = STAGES.findIndex((s) => s.key === status);
  if (isSupplement) activeIdx = 1;
  if (isDeferred) activeIdx = 1;
  if (isRejected) activeIdx = 1;

  return (
    <div className="px-5 py-3 bg-slate-50/70 border-b border-slate-200 overflow-x-auto">
      <div className="flex items-center justify-between min-w-[540px] gap-1">
        {STAGES.map((stage, idx) => {
          const done = !isRejected && (idx < activeIdx || (status === "已完成" && idx === 5));
          const current = !isRejected && idx === activeIdx && status !== "已完成";
          const blockedHere = current && (isSupplement || isDeferred);

          return (
            <div key={stage.key} className="flex items-center flex-1 last:flex-none">
              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={`h-5 w-5 rounded-full text-[11px] font-semibold grid place-items-center transition ${
                    done
                      ? "bg-emerald-500 text-white"
                      : blockedHere
                        ? "bg-amber-500 text-white"
                        : current
                          ? "bg-indigo-600 text-white ring-4 ring-indigo-100"
                          : "bg-slate-200 text-slate-500"
                  }`}
                >
                  {done ? <Check className="h-3 w-3" /> : idx + 1}
                </span>
                <span
                  className={`text-xs whitespace-nowrap ${
                    current
                      ? "font-semibold text-slate-900"
                      : done
                        ? "font-medium text-slate-700"
                        : "text-slate-400"
                  }`}
                >
                  {current && isSupplement
                    ? "待补充资料"
                    : current && isDeferred
                      ? "暂缓安排"
                      : stage.label}
                </span>
              </div>
              {idx < STAGES.length - 1 && (
                <div
                  className={`h-px flex-1 mx-2.5 ${
                    done ? "bg-emerald-300" : "bg-slate-200"
                  }`}
                />
              )}
            </div>
          );
        })}

        {isRejected && (
          <span className="ml-3 inline-flex items-center gap-1 text-xs font-medium text-rose-600 shrink-0">
            <XCircle className="h-3.5 w-3.5" />
            已决定不采纳
          </span>
        )}
        {isDeferred && (
          <span className="ml-3 inline-flex items-center gap-1 text-xs font-medium text-amber-600 shrink-0">
            <PauseCircle className="h-3.5 w-3.5" />
            暂缓中
          </span>
        )}
      </div>
    </div>
  );
}
