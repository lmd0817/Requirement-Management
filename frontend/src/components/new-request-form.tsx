import { useState } from "react";
import { Sparkles } from "lucide-react";
import { userHasRole } from "../lib/workflow-rules";
import type { AppStateData, ProjectItem } from "../types/demand";
import { type EncodedFile, MultiFileUploader } from "./file-uploader";
import { modeLabel } from "./work-status";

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

export function projectOptionName(project: ProjectItem, projects: ProjectItem[]) {
  return projects.some((p) => p.id !== project.id && p.name === project.name)
    ? `${project.name} · ${project.id}` : project.name;
}

// 新建与下期转单均使用当前发布的版本，转单仍按原单的业务经办人校验。
export function IntakeFields({ data, project, business, inputCls }: {
  data: AppStateData;
  project: ProjectItem;
  business: string;
  inputCls: string;
}) {
  const { mode, members, owner, effectiveManager, version } = project;
  const modern = !!mode && mode !== "legacy";
  const direct = mode === "direct";
  const workers = data.users.filter((u) => userHasRole(u, "交付负责人") && u.active !== false
    && u.id !== business && (!modern || members.includes(u.id)));
  const recommended = workers.find((u) => u.id === owner);
  const manager = data.users.find((u) => u.id === effectiveManager);
  const problem = modern && !workers.length ? "当前项目没有合格的开发人员，请联系管理员补充成员。"
    : mode === "managed" && !manager ? "项目负责人暂不可用，请联系管理员。"
      : mode === "managed" && [project.manager, effectiveManager].includes(business)
        ? "业务经办人不能同时负责本单的派单与决策，请联系管理员调整项目任命。" : "";
  return (
    <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-3 space-y-2 text-xs">
      <input type="hidden" name="policyVersion" value={version} />
      <div className="flex flex-wrap items-center justify-between gap-1">
        <strong className="text-indigo-800">{modeLabel(mode)}</strong>
        {modern && <span className="text-slate-500">规则 v{version} · {project.hours} 小时后提醒</span>}
      </div>
      {problem ? <p role="alert" className="text-rose-700">{problem}</p> : (
        <p className="text-slate-600">
          {direct ? "仅指定的开发人员可以接单。拒接后由业务重新指定。"
            : mode === "pool" ? "进入项目公共队列，由一名开发人员认领。"
              : mode === "managed" ? `由${manager?.name}派单并确认排期。`
                : "可由接收团队接单或项目负责人指派。"}
        </p>
      )}
      <label htmlFor="request-preferred" className="block font-semibold text-slate-700">
        {direct ? "指定开发人员 *" : "期望对接人（选填，仅供参考）"}
      </label>
      <select id="request-preferred" name="preferred" className={inputCls} required={direct || !!problem}
        defaultValue={direct ? recommended?.id || (workers.length === 1 ? workers[0].id : "") : ""}>
        <option value="">{problem ? "请更换项目或联系管理员" : direct ? "请选择接单人" : "不指定期望人选"}</option>
        {!problem && workers.map((u) => (
          <option key={u.id} value={u.id}>
            {u.name} · {u.team}{direct && u.id === owner ? "（推荐）" : ""}
          </option>
        ))}
      </select>
    </div>
  );
}

export function NewRequestFields({
  data,
  selectedProject,
  inputCls,
  files,
  onFilesChange,
  onReadingChange,
}: {
  data: AppStateData;
  selectedProject: string;
  inputCls: string;
  files: EncodedFile[];
  onFilesChange: (next: EncodedFile[]) => void;
  onReadingChange: (reading: boolean) => void;
}) {
  const [desc, setDesc] = useState("");
  const [acc, setAcc] = useState("");
  const [showOptional, setShowOptional] = useState(false);
  const [projectId, setProjectId] = useState(selectedProject || data.projects[0]?.id || "");
  const project = data.projects.find((p) => p.id === projectId);
  const modern = !!project?.mode && project.mode !== "legacy";

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-slate-100">
        <span className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600">
          <Sparkles className="h-3.5 w-3.5" />
          快捷模板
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
        <label htmlFor="request-title" className="block text-xs font-semibold text-slate-700 mb-1">需求名称 *</label>
        <input
          id="request-title"
          name="title"
          required
          maxLength={100}
          placeholder="例如: 按门店导出对账明细"
          className={inputCls}
        />
      </div>

      <div>
        <label htmlFor="request-project" className="block text-xs font-semibold text-slate-700 mb-1">接收项目 *</label>
        <select
          id="request-project"
          name="project"
          required
          value={project?.id || ""}
          onChange={(event) => setProjectId(event.target.value)}
          className={inputCls}
        >
          <option value="">请选择接收项目</option>
          {data.projects.map((p) => (
            <option key={p.id} value={p.id}>
              {projectOptionName(p, data.projects)} · {p.team}
            </option>
          ))}
        </select>
        {!data.projects.length && <p role="alert" className="mt-2 text-xs text-amber-800">尚无可用项目，请联系管理员创建项目。</p>}
      </div>
      {project && <IntakeFields key={project.id + ":" + project.version} data={data} project={project} business={data.me} inputCls={inputCls} />}

      <div>
        <label htmlFor="request-description" className="block text-xs font-semibold text-slate-700 mb-1">业务问题描述 *</label>
        <textarea
          id="request-description"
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
        {!modern && <button
          type="button"
          onClick={() => setShowOptional((v) => !v)}
          aria-expanded={showOptional}
          aria-controls="request-optional"
          className="text-xs font-medium text-indigo-600 hover:underline cursor-pointer"
        >
          {showOptional ? "收起选填信息" : "+ 补充期望结果、日期、优先级或附件 (选填)"}
        </button>}
        <div id="request-optional" hidden={!modern && !showOptional}>
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="sm:col-span-2">
              <label htmlFor="request-expectation" className="block text-xs font-semibold text-slate-700 mb-1">
                希望得到什么结果
              </label>
              <textarea
                id="request-expectation"
                name="acceptance"
                maxLength={1800}
                rows={2}
                value={acc}
                onChange={(e) => setAcc(e.target.value)}
                placeholder="例如: 导出金额与月结表一致"
                className={inputCls}
              />
            </div>
            <div>
              <label htmlFor="request-wanted" className="block text-xs font-semibold text-slate-700 mb-1">期望使用日期</label>
              <input id="request-wanted" name="wanted" type="date" className={inputCls} />
            </div>
            <div>
              <label htmlFor="request-priority" className="block text-xs font-semibold text-slate-700 mb-1">优先级</label>
              <select id="request-priority" name="priority" defaultValue="普通" className={inputCls}>
                <option value="普通">普通</option>
                <option value="高">高</option>
                <option value="低">低</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <p className="block text-xs font-semibold text-slate-700 mb-1.5">
                相关附件 (支持拖拽多选)
              </p>
              <MultiFileUploader files={files} onChange={onFilesChange} onReadingChange={onReadingChange} compact />
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
