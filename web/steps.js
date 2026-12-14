// 主流程不随观察角色变化。内部并行任务不改变对外的跟进人。
export const closed = (r) => ["已完成", "未采纳"].includes(r.status);
export const openChange = (r) =>
  r.changes.find((x) => ["待评估", "待决策"].includes(x.status));
export const pendingChange = (r) => !!openChange(r);
export function workKind(r) {
  const change = openChange(r);
  if (closed(r)) return "closed";
  if (change) return change.status === "待评估" ? "impact" : "decide";
  return (
    {
      已提交: "intake",
      评估中: r.reviewed ? "plan" : "review",
      暂缓: "defer",
      待补充: "supplement",
      已排期: "start",
      开发中: "develop",
      待验收: "accept",
    }[r.status] || "review"
  );
}
export function handoff(r, c) {
  const kind = workKind(r),
    p = c.project(r.project);
  const map = {
    intake: ["", "指派开发人员或由团队接单"],
    review: [r.owner, "确认业务场景和完成标准"],
    plan: [p.manager, "决定是否排入本期"],
    defer: [p.manager, "暂缓安排，待重新排期"],
    supplement: [r.author, "补充所需业务资料"],
    start: [r.owner, "按约定开始开发"],
    develop: [r.owner, "完成开发并提交验收"],
    accept: [r.author, "核对交付结果并验收"],
    impact: [r.owner, "评估变更影响和预计交付日"],
    decide: [p.manager, "决定是否调整本期约定"],
    closed: ["", r.status === "已完成" ? "业务已验收通过" : "已决定不采纳"],
  };
  const [personId, instruction] = map[kind];
  const actor =
    c.user(personId)?.name ||
    (kind === "closed"
      ? "已结束"
      : kind === "decide" || kind === "plan" || kind === "defer"
        ? "项目负责人"
        : p.team);
  return { kind, personId, actor, instruction };
}
export function nextStep(r, me) {
  const can = (k) => r.actions.includes(k),
    kind = workKind(r);
  const command = (cmd, label, extra = {}) => ({ cmd, label, ...extra });
  if (kind === "impact" || kind === "decide") {
    if (can(kind))
      return command(kind, kind === "impact" ? "评估变更" : "决定变更", {
        item: openChange(r).id,
        tab: "changes",
      });
    return { tab: "changes", label: "看变更进度" };
  }
  if (kind === "supplement" && can("supplement"))
    return command("supplement", "补充资料");
  if (kind === "accept" && can("accept"))
    return command("accept", "去验收", { inspect: true });
  if (kind === "intake") {
    if (can("arrange")) return command("arrange", "指派并排期");
    if (can("take")) return command("take", "接需求");
    if (can("claim")) return command("claim", "接需求");
    if (can("assign")) return command("assign", "指派负责人");
  }
  if (kind === "plan" && can("plan")) return command("plan", "确认排期");
  if (kind === "review" && can("assess"))
    return command("assess", "确认完成标准");
  if (kind === "start" && can("start")) return command("start", "开始开发");
  if (
    can("task") &&
    r.tasks.some((t) => !t.done && (r.owner === me || t.owner === me))
  )
    return { tab: "tasks", label: "处理任务" };
  if (kind === "develop" && can("deliver"))
    return command("deliver", "提交验收");
  if (kind === "develop" && can("progress"))
    return command("progress", "更新进展");
  if (kind === "defer" && can("plan")) return command("plan", "重新排期");
  return { tab: "summary", label: closed(r) ? "查看结果" : "看详情" };
}
