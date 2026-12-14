import { AlertCircle } from "lucide-react";
import { isClosed, isRiskRequest } from "../lib/workflow-rules";
import type { AttachmentItem, RequestRecord } from "../types/demand";
import { AttachmentChips } from "./file-uploader";
import { StatusBadge } from "./ui-badges";

export function RequestSummaryTab({
  request: r,
  onSelectRequest,
  onPreviewImage,
}: {
  request: RequestRecord;
  onSelectRequest: (id: string) => void;
  onPreviewImage: (file: AttachmentItem) => void;
}) {
  const ended = isClosed(r);
  const risk = isRiskRequest(r);
  const deliveryMemo =
    [...r.events]
      .reverse()
      .find((e) => e.text.startsWith("提交业务验收 · "))
      ?.text.slice("提交业务验收 · ".length) || "";

  return (
    <>
      <section className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            当前交付约定
          </h3>
          <span className="text-xs font-medium text-indigo-600">
            {r.due ? "已确认承诺" : r.reviewed ? "待项目排期" : "待确认"}
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div>
            <span className="block text-xs text-slate-500">承诺交付日</span>
            <span className="block font-semibold text-slate-900 tabular-nums mt-0.5">
              {r.due || "待项目负责人排期"}
            </span>
          </div>
          {r.forecastDue && (
            <div>
              <span className="block text-xs text-slate-500">
                {ended ? "末次开发预计日" : "开发预计交付日"}
              </span>
              <span
                className={`inline-flex items-center gap-1 font-semibold tabular-nums mt-0.5 ${
                  risk ? "text-rose-600" : "text-slate-900"
                }`}
              >
                {r.forecastDue}
                {risk && <AlertCircle className="h-3.5 w-3.5" />}
              </span>
            </div>
          )}
          <div className="sm:col-span-2">
            <span className="block text-xs text-slate-500">验收条件</span>
            <p className="text-sm text-slate-800 mt-1 whitespace-pre-line leading-relaxed">
              {r.due || r.reviewed ? r.acceptance || "未记录验收条件" : "接单评估后与业务共同确认"}
            </p>
          </div>
        </div>
      </section>

      {["待验收", "已完成"].includes(r.status) && deliveryMemo && (
        <section className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
          <h3 className="text-xs font-semibold text-emerald-800 mb-1.5">交付说明</h3>
          <p className="text-sm text-slate-800 whitespace-pre-line leading-relaxed">
            {deliveryMemo}
          </p>
        </section>
      )}

      {r.note && r.note !== deliveryMemo && (
        <section className="rounded-xl border border-amber-200 bg-amber-50/40 p-4">
          <h3 className="text-xs font-semibold text-amber-800 mb-1.5">
            {r.status === "待补充"
              ? "需要补充的资料"
              : r.status === "暂缓"
                ? "暂缓原因"
                : r.status === "未采纳"
                  ? "未采纳原因"
                  : "最近办理说明"}
          </h3>
          <p className="text-sm text-slate-800 whitespace-pre-line leading-relaxed">{r.note}</p>
        </section>
      )}

      <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
          原始业务诉求
        </h3>
        <div>
          <span className="text-xs text-slate-400">业务问题描述</span>
          <p className="text-sm text-slate-800 mt-1 whitespace-pre-line leading-relaxed">
            {r.description}
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
          <div>
            <span className="text-xs text-slate-400">原始期望结果</span>
            <p className="text-xs text-slate-700 mt-1 whitespace-pre-line">
              {"originalExpectation" in r
                ? r.originalExpectation || "提交时未填写"
                : "历史未单独记录"}
            </p>
          </div>
          <div>
            <span className="text-xs text-slate-400">期望使用日期</span>
            <p className="text-xs font-medium text-slate-700 mt-1 tabular-nums">
              {r.wanted || "未指定"}
            </p>
          </div>
        </div>
      </section>

      {r.attachments.length > 0 && (
        <section>
          <h3 className="text-xs font-semibold text-slate-500 mb-2">
            相关附件 ({r.attachments.length})
          </h3>
          <AttachmentChips items={r.attachments} onPreview={onPreviewImage} />
        </section>
      )}

      {r.relatedProgress && (
        <section className="rounded-xl border border-slate-200 p-3.5 flex items-center justify-between">
          <span className="text-xs text-slate-600">关联需求进展</span>
          <div className="flex items-center gap-2">
            <StatusBadge status={r.relatedProgress.status} />
            <span className="text-xs text-slate-500 tabular-nums">
              承诺 {r.relatedProgress.due || "待排期"}
            </span>
          </div>
        </section>
      )}
      {r.related && (
        <section className="rounded-xl border border-slate-200 p-3.5 flex items-center justify-between">
          <span className="text-xs text-slate-600">关联原单</span>
          <button
            type="button"
            onClick={() => onSelectRequest(r.related)}
            className="text-xs font-medium text-indigo-600 hover:underline cursor-pointer"
          >
            查看 {r.related}
          </button>
        </section>
      )}
    </>
  );
}
