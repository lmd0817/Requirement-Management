import { useState } from "react";
import { Sparkles } from "lucide-react";
import { userHasRole } from "../lib/workflow-rules";
import type { AppStateData } from "../types/demand";
import { type EncodedFile, MultiFileUploader } from "./file-uploader";

const TEMPLATES = [
  {
    label: "报表导出模板",
    desc: "【业务背景】当前每月对账需要人工拼表。\n【具体诉求】希望按门店/部门维度一键导出明细。\n【数据核对】金额需与财务月结总账保持一致。",
    acc: "支持按时间范围与门店筛选导出 Excel, 汇总金额与月结表一致。",
  },
  {
    label: "流程优化模板",
    desc: "【当前痛点】现有审批流转节点过多且缺少提醒。\n【优化方案】增加自动抄送与超时提醒机制。\n【影响范围】涉及财务部与运营部日常审批。",
    acc: "审批流转耗时缩短, 节点变更后相关人员可收到通知。",
  },
];

export function NewRequestFields({
  data,
  selectedProject,
  inputCls,
  files,
  onFilesChange,
}: {
  data: AppStateData;
  selectedProject: string;
  inputCls: string;
  files: EncodedFile[];
  onFilesChange: (next: EncodedFile[]) => void;
}) {
  const [desc, setDesc] = useState("");
  const [acc, setAcc] = useState("");
  const [showOptional, setShowOptional] = useState(false);
  const workers = data.users.filter((u) => userHasRole(u, "交付负责人") && u.active !== false);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-slate-100">
        <span className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600">
          <Sparkles className="h-3.5 w-3.5" />
          快捷模板:
        </span>
        {TEMPLATES.map((tpl) => (
          <button
            key={tpl.label}
            type="button"
            onClick={() => {
              setDesc(tpl.desc);
              setAcc(tpl.acc);
              setShowOptional(true);
            }}
            className="px-2.5 py-1 rounded-md bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-medium cursor-pointer"
          >
            {tpl.label}
          </button>
        ))}
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-700 mb-1">需求名称 *</label>
        <input
          name="title"
          required
          maxLength={100}
          placeholder="例如: 按门店导出对账明细"
          className={inputCls}
        />
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-700 mb-1">接收项目 *</label>
        <select
          name="project"
          required
          defaultValue={selectedProject || data.projects[0]?.id || ""}
          className={inputCls}
        >
          <option value="">请选择接收项目</option>
          {data.projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} · {p.team}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-700 mb-1">业务问题描述 *</label>
        <textarea
          name="description"
          required
          rows={4}
          maxLength={1800}
          value={desc}
          onChange={(e) => setDesc(e.target.value)}
          placeholder="描述实际业务场景、痛点及期望解决的问题"
          className={inputCls}
        />
      </div>

      <div className="border-t border-slate-100 pt-3">
        <button
          type="button"
          onClick={() => setShowOptional((v) => !v)}
          className="text-xs font-medium text-indigo-600 hover:underline cursor-pointer"
        >
          {showOptional ? "收起选填信息" : "+ 补充期望结果、日期、优先级或附件 (选填)"}
        </button>
        {showOptional && (
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                希望得到什么结果
              </label>
              <textarea
                name="acceptance"
                rows={2}
                value={acc}
                onChange={(e) => setAcc(e.target.value)}
                placeholder="例如: 导出金额与月结表一致"
                className={inputCls}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">期望使用日期</label>
              <input name="wanted" type="date" className={inputCls} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">优先级</label>
              <select name="priority" defaultValue="普通" className={inputCls}>
                <option value="普通">普通</option>
                <option value="高">高</option>
                <option value="低">低</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">期望对接人</label>
              <select name="preferred" defaultValue="" className={inputCls}>
                <option value="">由接收团队统一安排</option>
                {workers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} · {u.team}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                相关附件 (支持拖拽多选)
              </label>
              <MultiFileUploader files={files} onChange={onFilesChange} compact />
            </div>
          </div>
        )}
      </div>
    </>
  );
}
