import type {
  AppStateData,
  ChangeRecord,
  ProjectItem,
  RequestRecord,
  UserItem,
} from "../types/demand";

/** 状态徽标配色方案 (方案 A: 清爽高对比现代风) */
export const STATUS_TONE: Record<
  string,
  { bg: string; text: string; dot: string; border: string }
> = {
  已提交: { bg: "bg-slate-100", text: "text-slate-700", dot: "bg-slate-500", border: "border-slate-200" },
  评估中: { bg: "bg-indigo-50", text: "text-indigo-700", dot: "bg-indigo-500", border: "border-indigo-200" },
  待补充: { bg: "bg-amber-50", text: "text-amber-700", dot: "bg-amber-500", border: "border-amber-200" },
  已排期: { bg: "bg-sky-50", text: "text-sky-700", dot: "bg-sky-500", border: "border-sky-200" },
  开发中: { bg: "bg-blue-50", text: "text-blue-700", dot: "bg-blue-600", border: "border-blue-200" },
  待验收: { bg: "bg-orange-50", text: "text-orange-700", dot: "bg-orange-500", border: "border-orange-200" },
  已完成: { bg: "bg-emerald-50", text: "text-emerald-700", dot: "bg-emerald-500", border: "border-emerald-200" },
  暂缓: { bg: "bg-zinc-100", text: "text-zinc-600", dot: "bg-zinc-400", border: "border-zinc-200" },
  未采纳: { bg: "bg-rose-50", text: "text-rose-700", dot: "bg-rose-500", border: "border-rose-200" },
  待评估: { bg: "bg-indigo-50", text: "text-indigo-700", dot: "bg-indigo-500", border: "border-indigo-200" },
  待决策: { bg: "bg-amber-50", text: "text-amber-700", dot: "bg-amber-500", border: "border-amber-200" },
  本期增加: { bg: "bg-emerald-50", text: "text-emerald-700", dot: "bg-emerald-500", border: "border-emerald-200" },
  放到下期: { bg: "bg-sky-50", text: "text-sky-700", dot: "bg-sky-500", border: "border-sky-200" },
  维持原约定: { bg: "bg-slate-100", text: "text-slate-700", dot: "bg-slate-500", border: "border-slate-200" },
};

export const COMMAND_LABELS: Record<string, string> = {
  take: "接单并确认标准",
  arrange: "指派并排期",
  claim: "先接单评估",
  assign: "指派开发人员",
  decline: "拒绝接单",
  release: "退回认领池",
  handover: "发起交接",
  receive: "确认接手",
  cancel_handover: "取消交接",
  confirm_terms: "确认交付差异",
  revise_terms: "退回复评",
  consent: "确认变更",
  withdraw: "撤回变更",
  resume: "确认恢复",
  convert: "转为下期需求",
  assess: "提交评估意见",
  ask: "请求补充",
  supplement: "补充资料",
  plan: "确认排期",
  defer: "暂缓安排",
  reject: "暂不采纳",
  start: "开始开发",
  progress: "更新进展",
  deliver: "提交验收",
  accept: "验收通过",
  return: "退回处理",
  add_task: "拆分任务",
  task: "更新任务",
  request_change: "申请变更",
  impact: "评估影响",
  decide: "决定变更",
  scope: "调整本期范围",
  link: "关联同类需求",
};

export function commandLabel(cmd: string, r: RequestRecord, me: string): string {
  if (cmd === "cancel_handover" && r.transfer?.to === me) return "拒绝接手";
  if (cmd === "deliver" && r.rounds?.some((x) => x.result)) return "重新交付";
  if (r.mode && r.mode !== "legacy") {
    if (cmd === "take") return "接单并承诺";
    if (cmd === "claim") return r.mode === "pool" ? "认领需求" : "接单评估";
    if (cmd === "assess" && r.mode !== "managed") return "评估并承诺";
    if (cmd === "assign" && (r.owner || r.mode === "direct")) return "重新指定开发";
    if (cmd === "reject" && r.mode !== "managed") return "撤销需求";
    if (cmd === "decide" && r.mode !== "managed") return "确认变更决定";
  }
  return COMMAND_LABELS[cmd] || cmd;
}

export const publicRoleLabel = (role: string): string =>
  ({ 业务提交人: "业务人员", 交付负责人: "开发人员" })[role] || role;

export function getUserRoles(user?: UserItem): string[] {
  if (!user) return [];
  if (Array.isArray(user.roles) && user.roles.length > 0) return user.roles;
  return user.role ? [user.role] : [];
}

export function userHasRole(user: UserItem | undefined, role: string): boolean {
  return getUserRoles(user).includes(role);
}

export const isClosed = (r: RequestRecord): boolean =>
  r.presentation.ended;

export const getOpenChange = (r: RequestRecord): ChangeRecord | undefined =>
  r.changes.find((x) => ["待评估", "待业务确认", "待决策"].includes(x.status));

export function todayKey(d = new Date()): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(d);
}

export function formatDt(s?: string): string {
  return s ? s.slice(0, 16).replace("T", " ") : "—";
}

export function getWorkKind(r: RequestRecord): string {
  const ch = getOpenChange(r);
  if (isClosed(r)) return "closed";
  if (r.transfer) return "receive";
  if (r.recovery) return "recovery";
  if (ch) return ch.status === "待评估" ? "impact" : ch.status === "待业务确认" ? "consent" : "decide";
  if (r.nextStep.action === "confirm_terms" || r.nextStep.action === "resume") return r.nextStep.action;
  const map: Record<string, string> = {
    已提交: "intake",
    评估中: r.reviewed ? "plan" : "review",
    暂缓: "defer",
    待补充: "supplement",
    已排期: "start",
    开发中: "develop",
    待验收: "accept",
  };
  return map[r.status] || "review";
}

export interface HandoffInfo {
  kind: string;
  personId: string;
  actor: string;
  instruction: string;
}

export function getHandoff(
  r: RequestRecord,
  users: UserItem[],
  projects: ProjectItem[],
): HandoffInfo {
  const kind = getWorkKind(r);
  const p = projects.find((x) => x.id === r.project);
  const { actor: personId, label: instruction } = r.nextStep;
  const actor = users.find((u) => u.id === personId)?.name ||
    (kind === "closed" ? "已结束" : r.recovery || !r.nextStep.action ? "系统管理员" : p?.team || "接收团队");
  return { kind, personId, actor, instruction };
}

export interface StepAction {
  cmd?: string;
  label: string;
  tab?: string;
  item?: number;
  inspect?: boolean;
}

export function getNextStep(r: RequestRecord, me: string): StepAction {
  const can = (k: string) => r.actions.includes(k);
  const kind = getWorkKind(r);
  if (r.nextStep.action === "assign" && r.owner && can("assign") && r.nextStep.actor === me) {
    return { cmd: "assign", label: r.nextStep.label };
  }
  if (r.mode && r.mode !== "legacy") {
    const { action, actor } = r.nextStep;
    const item = getOpenChange(r)?.id;
    if (action === "accept" && can("accept")) return { cmd: "accept", label: "去验收", inspect: true };
    if (action && action !== "task" && can(action) && (!actor || actor === me)) {
      const step = { cmd: action, label: commandLabel(action, r, me) };
      return ["impact", "consent", "decide"].includes(action) ? { ...step, item, tab: "changes" } : step;
    }
    if (can("task") && r.tasks.some((t) => !t.done && (r.owner === me || t.owner === me))) {
      return { tab: "tasks", label: "处理任务" };
    }
    if (item) return { tab: "changes", label: "看变更进度" };
    return { tab: "summary", label: isClosed(r) ? "查看结果" : "看详情" };
  }
  if (kind === "impact" || kind === "decide") {
    const ch = getOpenChange(r);
    if (can(kind) && ch) {
      return {
        cmd: kind,
        label: kind === "impact" ? "评估变更" : "决定变更",
        item: ch.id,
        tab: "changes",
      };
    }
    return { tab: "changes", label: "看变更进度" };
  }
  if (kind === "supplement" && can("supplement")) return { cmd: "supplement", label: "补充资料" };
  if (kind === "accept" && can("accept")) return { cmd: "accept", label: "去验收", inspect: true };
  if (kind === "intake") {
    if (can("arrange")) return { cmd: "arrange", label: "指派并排期" };
    if (can("take")) return { cmd: "take", label: "接需求" };
    if (can("claim")) return { cmd: "claim", label: "接需求" };
    if (can("assign")) return { cmd: "assign", label: "指派负责人" };
  }
  if (kind === "plan" && can("plan")) return { cmd: "plan", label: "确认排期" };
  if (kind === "review" && can("assess")) return { cmd: "assess", label: "确认完成标准" };
  if (kind === "start" && can("start")) return { cmd: "start", label: "开始开发" };
  if (can("task") && r.tasks.some((t) => !t.done && (r.owner === me || t.owner === me))) {
    return { tab: "tasks", label: "处理任务" };
  }
  if (kind === "develop" && can("deliver")) return { cmd: "deliver", label: "提交验收" };
  if (kind === "develop" && can("progress")) return { cmd: "progress", label: "更新进展" };
  if (kind === "defer" && can("plan")) return { cmd: "plan", label: "重新排期" };
  return { tab: "summary", label: isClosed(r) ? "查看结果" : "看详情" };
}

export function isRiskRequest(r: RequestRecord): boolean {
  return r.presentation.flags.some((flag) => flag.tone === "red" || ["near", "rework"].includes(flag.key));
}

/** 导出当前可见需求清单为 UTF-8 BOM CSV 文件 */
export function exportRequestsCsv(rows: RequestRecord[], data: AppStateData): void {
  const userName = (id: string) => data.users.find((u) => u.id === id)?.name || "";
  const projName = (id: string) => data.projects.find((p) => p.id === id)?.name || id;
  const headers = ["单号", "需求标题", "所属项目", "当前阶段", "办理状态", "原始状态", "风险与提醒", "下一步", "优先级", "提交人", "业务经办人", "开发人员", "期望日期", "承诺交付日", "预计交付日", "纳入本期", "更新时间"];
  const escapeCsv = (val: string) => `"${String(val ?? "").replace(/"/g, '""')}"`;
  const lines = [
    headers.map(escapeCsv).join(","),
    ...rows.map((r) =>
      [
        r.id,
        r.title,
        projName(r.project),
        r.presentation.title,
        r.presentation.label,
        r.presentation.state,
        r.presentation.flags.map((x) => x.label).join(" / "),
        r.nextStep.label,
        r.priority,
        userName(r.author),
        userName(r.bizOwner || r.author),
        userName(r.owner),
        r.wanted || "",
        r.due || "",
        r.forecastDue || "",
        r.scope ? "是" : "否",
        formatDt(r.updated),
      ]
        .map(escapeCsv)
        .join(","),
    ),
  ];
  const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Flowdesk_需求清单_${todayKey()}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

export function exportChangesCsv(
  items: { r: RequestRecord; x: ChangeRecord }[],
  data: AppStateData,
): void {
  const userName = (id?: string) => data.users.find((u) => u.id === id)?.name || "";
  const projName = (id: string) => data.projects.find((p) => p.id === id)?.name || id;
  const headers = ["需求单号", "需求标题", "所属项目", "变更号", "变更状态", "申请人", "申请内容", "申请原因", "开发评估", "决策人", "决策依据", "申请时间"];
  const escapeCsv = (val: string) => `"${String(val ?? "").replace(/"/g, '""')}"`;
  const lines = [
    headers.map(escapeCsv).join(","),
    ...items.map(({ r, x }) =>
      [
        r.id,
        r.title,
        projName(r.project),
        `CR-${String(x.id).padStart(2, "0")}`,
        x.status,
        userName(x.author),
        x.proposal,
        x.reason,
        x.impact || "",
        userName(x.decider),
        x.decisionNote || "",
        formatDt(x.at),
      ]
        .map(escapeCsv)
        .join(","),
    ),
  ];
  const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Flowdesk_变更台账_${todayKey()}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
