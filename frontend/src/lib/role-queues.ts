import { getNextStep, getWorkKind, isClosed, isRiskRequest } from "./workflow-rules";
import type { AppStateData, PageKey, RequestRecord } from "../types/demand";

export interface QueueGroup {
  key: string;
  label: string;
  hint: string;
  test: (r: RequestRecord) => boolean;
}

export function computeBaselineDelta(
  base: { project: string; items: { id: string; title: string; acceptance: string; due: string; description?: string }[] },
  all: RequestRecord[],
) {
  const orig = new Map(base.items.map((x) => [x.id, x]));
  const live = all.filter((r) => r.project === base.project && r.scope);
  const result: {
    r: { id: string; title: string; acceptance: string; due: string };
    kind: "新增" | "移出" | "已调整";
    before?: { acceptance?: string; due?: string };
    after?: { acceptance?: string; due?: string };
  }[] = [];

  for (const r of live) {
    const b = orig.get(r.id);
    if (!b) result.push({ r, kind: "新增", after: r });
    else if (
      b.acceptance !== r.acceptance ||
      b.due !== r.due ||
      b.title !== r.title ||
      (b.description || "") !== (r.description || "")
    ) {
      result.push({ r, kind: "已调整", before: b, after: r });
    }
    orig.delete(r.id);
  }
  for (const b of orig.values()) {
    const liveRow = all.find((x) => x.id === b.id) || b;
    result.push({ r: liveRow, kind: "移出", before: b });
  }
  return result;
}

export function buildRoleGroups(data: AppStateData, currentPage: PageKey): {
  title: string;
  subtitle: string;
  groups: QueueGroup[];
  defaultKey: string;
} {
  const me = data.me;
  if (currentPage === "requests") {
    const awaiting = (r: RequestRecord) =>
      ["supplement", "accept"].includes(getWorkKind(r)) && !!getNextStep(r, me).cmd;
    return {
      title: "我的需求",
      subtitle: "集中查看您发起的需求进度, 优先处理补充资料与交付验收。",
      defaultKey: "attention",
      groups: [
        { key: "intake", label: "待接单", hint: "接收团队尚未接单", test: (r) => getWorkKind(r) === "intake" },
        {
          key: "following",
          label: "团队跟进中",
          hint: "开发与项目正在评估、开发或变更",
          test: (r) => !isClosed(r) && getWorkKind(r) !== "intake" && !awaiting(r),
        },
        { key: "attention", label: "待我处理", hint: "需要您补充资料或验收", test: awaiting },
        { key: "closed", label: "已结束", hint: "已完成或未采纳", test: isClosed },
      ],
    };
  }
  if (currentPage === "team") {
    const mine = (r: RequestRecord) =>
      r.owner === me || r.tasks.some((t) => t.owner === me);
    const working = (r: RequestRecord) => {
      const s = getNextStep(r, me);
      return mine(r) && !isClosed(r) && (!!s.cmd || s.tab === "tasks");
    };
    return {
      title: "开发工作台",
      subtitle: "接手团队新需求, 推进手头开发任务与变更影响评估。",
      defaultKey: "working",
      groups: [
        {
          key: "pick",
          label: "可接需求",
          hint: "团队队列待认领",
          test: (r) =>
            getWorkKind(r) === "intake" &&
            (r.actions.includes("take") || r.actions.includes("claim")),
        },
        { key: "working", label: "我在处理", hint: "当前可由您直接办理", test: working },
        {
          key: "waiting",
          label: "等待他人",
          hint: "您参与但当前轮到其他角色",
          test: (r) => mine(r) && !isClosed(r) && !working(r),
        },
        { key: "finished", label: "已结束", hint: "您曾参与且已闭环", test: (r) => mine(r) && isClosed(r) },
      ],
    };
  }
  return {
    title: "项目工作台",
    subtitle: "统筹项目需求指派、排期承诺、变更审批与延期风险预警。",
    defaultKey: "decision",
    groups: [
      { key: "unassigned", label: "待指派", hint: "尚未指定跟进人", test: (r) => r.actions.includes("assign") && !r.owner },
      {
        key: "decision",
        label: "待我决定",
        hint: "排期确认或变更决策",
        test: (r) => ["plan", "decide"].includes(getWorkKind(r)) && !!getNextStep(r, "").cmd,
      },
      {
        key: "active",
        label: "交付中",
        hint: "已排期、开发中或待验收",
        test: (r) => ["已排期", "开发中", "待验收"].includes(r.status),
      },
      { key: "late", label: "交付风险", hint: "已逾期或预计晚于承诺", test: isRiskRequest },
    ],
  };
}
