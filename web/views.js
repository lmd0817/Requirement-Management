import {
  icon,
  esc,
  badge,
  mini,
  avatar,
  btn,
  empty,
  field,
  area,
  input,
  sel,
  options,
  dt,
  dayKey,
} from "./ui.js";
import { handoff, nextStep } from "./steps.js";
import { table } from "./dashboard.js";
const group = (head, body) =>
  '<section class="detail-section"><h3>' + head + "</h3>" + body + "</section>";
const kv = (k, v) =>
  '<div class="kv"><span>' + k + "</span><strong>" + v + "</strong></div>";
export function nextPerson(r, c) {
  return handoff(r, c).actor;
}
const TABS = {
  requests: [
    ["all", "全部需求"],
    ["mine", "我提的"],
    ["info", "待我补充"],
    ["verify", "待我验收"],
  ],
  team: [
    ["all", "全部队列"],
    ["unowned", "无人接单"],
    ["review", "待评估"],
    ["building", "开发中"],
    ["near", "即将到期"],
  ],
};
function matchTab(r, tab, c) {
  if (tab === "near")
    return (
      !!r.due &&
      r.due <= dayKey(new Date(Date.now() + 7 * 86400000)) &&
      !["已完成", "未采纳"].includes(r.status)
    );
  return (
    {
      mine: r.author === c.data.me,
      info: r.author === c.data.me && r.status === "待补充",
      verify: r.author === c.data.me && r.status === "待验收",
      owned: r.owner === c.data.me,
      assigned: r.tasks.some((t) => t.owner === c.data.me),
      unowned: !r.owner,
      review: r.status === "评估中",
      building: r.status === "开发中",
      active: ["已排期", "开发中"].includes(r.status),
      accept: r.status === "待验收",
      done: r.status === "已完成",
    }[tab] ?? true
  );
}
export function listPage(c) {
  const ui = c.ui,
    tabs =
      ui.tab === "active"
        ? [...TABS[c.page], ["active", "进行中"]]
        : c.page === "team" && c.user(c.data.me).role === "交付负责人"
          ? [
              ["all", "可见需求"],
              ["unowned", "等待接单"],
              ["owned", "我负责的"],
              ["assigned", "我的任务"],
              ["near", "即将到期"],
            ]
          : TABS[c.page];
  const base = c.rows.filter((r) => matchTab(r, ui.tab, c));
  const filtered = base.filter(
    (r) =>
      (!ui.status || r.status === ui.status) &&
      (!ui.priority || r.priority === ui.priority) &&
      (!ui.query ||
        (r.title + " " + r.id + " " + (c.user(r.owner)?.name || ""))
          .toLowerCase()
          .includes(ui.query.toLowerCase())),
  );
  let cur = Math.min(ui.pageNum, Math.max(1, Math.ceil(filtered.length / 10)));
  const team = c.page === "team";
  const queueIcons = {
    all: "layers",
    owned: "user",
    assigned: "clipboard",
    unowned: "inbox",
    review: "clipboard",
    building: "activity",
    near: "clock",
  };
  const tabButtons = tabs
    .map(([key, label]) => {
      const n = c.rows.filter((r) => matchTab(r, key, c)).length;
      return `<button data-act="tab" data-val="${key}" class="${ui.tab === key ? "on" : ""}" aria-pressed="${ui.tab === key}">
      ${team ? icon(queueIcons[key], 18) : ""}<span>${label}</span><em>${n}</em></button>`;
    })
    .join("");
  const tabBar = `<div class="${team ? "queue-filters" : "tabs"}" aria-label="需求筛选">${tabButtons}</div>`;
  return (
    (team ? tabBar : "") +
    '<section class="panel request-list">' +
    (team ? "" : tabBar) +
    '<div class="filter-line"><label class="searchfield">' +
    icon("search", 16) +
    '<input id="list-query" aria-label="搜索需求" placeholder="搜索需求名称、单号或负责人" value="' +
    esc(ui.query) +
    '"></label><select id="status" aria-label="按状态筛选">' +
    options([["", "全部状态"], ...c.data.statuses], ui.status) +
    '</select><select id="priority" aria-label="按优先级筛选">' +
    options([["", "全部优先级"], "高", "普通", "低"], ui.priority) +
    "</select></div>" +
    table(filtered.slice((cur - 1) * 10, cur * 10), c) +
    '<div class="pager"><span>共 ' +
    filtered.length +
    " 条需求</span><div>" +
    btn(
      "page",
      icon("left", 15),
      "icon-btn",
      'aria-label="上一页" data-val="' +
        (cur - 1) +
        '" ' +
        (cur === 1 ? "disabled" : ""),
    ) +
    " <b>" +
    cur +
    "</b> / " +
    Math.max(1, Math.ceil(filtered.length / 10)) +
    " " +
    btn(
      "page",
      icon("right", 15),
      "icon-btn",
      'aria-label="下一页" data-val="' +
        (cur + 1) +
        '" ' +
        (cur * 10 >= filtered.length ? "disabled" : ""),
    ) +
    "</div></div></section>"
  );
}
export function delta(base, all) {
  const orig = new Map(base.items.map((x) => [x.id, x])),
    live = all.filter((r) => r.project === base.project && r.scope);
  let result = [];
  for (const r of live) {
    const b = orig.get(r.id);
    if (!b) result.push({ r, kind: "新增", before: null, after: r });
    else if (
      ["acceptance", "due", "title", "description"].some((k) => b[k] !== r[k])
    )
      result.push({ r, kind: "已调整", before: b, after: r });
    orig.delete(r.id);
  }
  for (const b of orig.values())
    result.push({
      r: all.find((x) => x.id === b.id) || b,
      kind: "移出",
      before: b,
      after: null,
    });
  return result;
}
export function projects(c) {
  const ps = c.data.projects.filter(
    (p) => !c.ui.project || p.id === c.ui.project,
  );
  return (
    '<div class="project-grid">' +
    ps
      .map((p) => {
        const rr = c.data.requests.filter((r) => r.project === p.id),
          scope = rr.filter((r) => r.scope),
          done = scope.filter((r) => r.status === "已完成").length;
        const pct = scope.length ? Math.round((done / scope.length) * 100) : 0;
        return (
          '<article class="panel project-card ' +
          p.color +
          '">' +
          mini("folder", p.color) +
          "<h2>" +
          esc(p.name) +
          "</h2><p>" +
          p.team +
          " · " +
          c.user(p.owner).name +
          ' 跟进</p><div class="bar-label"><span>本期交付进度</span><b>' +
          pct +
          '%</b></div><div class="bar"><i style="width:' +
          pct +
          '%"></i></div><div class="project-counts"><span><b>' +
          rr.length +
          "</b>全部需求</span><span><b>" +
          scope.length +
          "</b>确认范围</span><span><b>" +
          done +
          '</b>范围内完成</span></div><div class="actions">' +
          btn("project-list", "查看需求", "", 'data-val="' + p.id + '"') +
          btn("project-base", "查看基线", "text", 'data-val="' + p.id + '"') +
          "</div></article>"
        );
      })
      .join("") +
    "</div>" +
    projectScope(c)
  );
}
function projectScope(c) {
  const current = c.rows;
  const changed = new Set();
  for (const p of c.data.projects) {
    const latest = c.data.baselines
      .filter((b) => b.project === p.id)
      .sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id))[0];
    if (!latest) continue;
    for (const row of delta(
      latest,
      current.filter((r) => r.project === p.id),
    ))
      changed.add(row.r.id);
    for (const r of current.filter((r) => r.project === p.id)) {
      if (
        r.changes.some(
          (ch) => ch.status === "本期增加" && ch.decided > latest.at,
        ) ||
        r.events.some((event) => event.scopeChanged && event.at > latest.at)
      )
        changed.add(r.id);
    }
  }
  const tabs = [
    ["scope", "本期范围", (r) => r.scope],
    ["dev", "开发中", (r) => r.status === "开发中"],
    ["wait", "待验收", (r) => r.status === "待验收"],
    ["done", "已完成", (r) => r.status === "已完成"],
    ["later", "暂缓", (r) => r.status === "暂缓"],
    ["changed", "基线后有变更", (r) => changed.has(r.id)],
  ];
  const selected = tabs.find((t) => t[0] === c.ui.projectTab) || tabs[0];
  return (
    '<section class="panel project-scope"><div class="panel-head"><h2>项目需求</h2></div><div class="tabs">' +
    tabs
      .map(
        ([key, label, match]) =>
          '<button data-act="project-tab" data-val="' +
          key +
          '" class="' +
          (key === selected[0] ? "on" : "") +
          '">' +
          label +
          " <em>" +
          current.filter(match).length +
          "</em></button>",
      )
      .join("") +
    "</div>" +
    table(current.filter(selected[2]), c) +
    "</section>"
  );
}
const waitingChange = (x) => ["待评估", "待决策"].includes(x.status);
const personName = (c, id, fallback = "未记录") => c.user(id)?.name || fallback;
const when = (s) =>
  s ? '<time datetime="' + esc(s) + '">' + esc(dt(s)) + "</time>" : "";
function changePath(r, x, c) {
  const current = x.status === "待评估" ? 1 : x.status === "待决策" ? 2 : 3;
  const steps = [
    ["提出调整", personName(c, x.author), x.at],
    [
      "开发评估",
      personName(
        c,
        x.assessor || (current === 1 ? r.owner : ""),
        current === 1 ? "跟进开发" : "未记录",
      ),
      x.assessed,
    ],
    [
      "项目决定",
      personName(c, x.decider || c.project(r.project).manager, "项目负责人"),
      x.decided,
    ],
  ];
  return (
    '<ol class="change-path" aria-label="变更办理顺序">' +
    steps
      .map(
        ([label, person, time], i) =>
          '<li class="' +
          (i === current ? "current" : i < current ? "finished" : "upcoming") +
          '" ' +
          (i === current ? 'aria-current="step"' : "") +
          '><i aria-hidden="true">' +
          (i < current ? icon("check", 10) : i + 1) +
          "</i><div><b>" +
          label +
          "</b><span>" +
          esc(person) +
          "</span>" +
          when(time) +
          "</div></li>",
      )
      .join("") +
    "</ol>"
  );
}
function changeComparison(x) {
  const before = x.before || {},
    applied = x.status === "本期增加";
  const approved = applied && x.after ? x.after : x;
  const side = (label, acceptance, due, missing) =>
    "<div><h4>" +
    label +
    "</h4><p>" +
    esc(acceptance || "未记录验收条件") +
    "</p><small>交付日　" +
    esc(due || missing) +
    "</small></div>";
  return (
    '<div class="change-comparison">' +
    side(
      x.decided && !x.decisionBefore ? "历史留存的约定" : "申请时的约定",
      before.acceptance,
      before.due,
      "未承诺",
    ) +
    side(
      applied ? "决定后的约定" : "申请的调整",
      approved.acceptance,
      approved.due,
      "待开发评估",
    ) +
    "</div>"
  );
}
const outcome = {
  待评估: "等待开发评估工作量和交付日，原约定仍有效。",
  待决策: "评估已完成，原约定在项目负责人决定前仍有效。",
  本期增加: "已纳入本期，按决定后的约定交付。",
  放到下期: "本期沿用原约定，下期是否排期另行确认。",
  维持原约定: "本期继续按原约定交付。",
};
export function changeCards(c, rr) {
  const cc = rr
    .flatMap((r) => r.changes.map((x) => ({ r, x })))
    .sort((a, b) => b.x.at.localeCompare(a.x.at));
  if (!cc.length)
    return empty(
      "还没有变更",
      "需要调整已约定的范围或日期时，可以在原单提出。",
    );
  return cc
    .map(({ r, x }) => {
      const cmd =
        x.status === "待评估"
          ? "impact"
          : x.status === "待决策"
            ? "decide"
            : null;
      const decision = x.decider
        ? '<div class="decision-note"><b>决定依据</b><p>' +
          esc(x.decisionNote || "这次决定未单独保存理由。") +
          "</p></div>"
        : "";
      return (
        '<article class="change-card record-change"><div class="change-heading"><small class="code">' +
        esc(r.id) +
        " / CR-" +
        esc(String(x.id).padStart(2, "0")) +
        "</small>" +
        badge(x.status) +
        "</div><h3>" +
        esc(x.proposal) +
        '</h3><p class="change-reason">' +
        esc(x.reason) +
        "</p>" +
        changePath(r, x, c) +
        changeComparison(x) +
        (x.impact
          ? '<div class="decision-note"><b>开发评估</b><p>' +
            esc(x.impact) +
            "</p></div>"
          : "") +
        decision +
        '<p class="applied-outcome">' +
        esc(outcome[x.status] || x.status) +
        '</p><div class="actions">' +
        (c.detail
          ? ""
          : btn(
              "detail",
              esc(r.title),
              "text",
              'data-id="' + esc(r.id) + '" data-tab="changes"',
            )) +
        (!c.detail && cmd && r.actions.includes(cmd)
          ? cmdBtn(r, cmd, x.id)
          : "") +
        "</div></article>"
      );
    })
    .join("");
}
function scopeComparison(previous, current) {
  const earlier = previous.acceptance || "";
  const later = current.acceptance || "";
  let updated = esc(later);
  if (later !== earlier) {
    const kept = later.startsWith(earlier) ? earlier.length : 0;
    updated =
      esc(later.slice(0, kept)) + "<mark>" + esc(later.slice(kept)) + "</mark>";
  }
  const column = (
    label,
    row,
    criteria,
    revised,
  ) => `<div><small>${label}</small><p>${criteria}</p>
    <time class="${revised && current.due !== previous.due ? "date-changed" : ""}">${icon("calendar", 13)}交付日 ${esc(row.due || "待定")}</time></div>`;
  return `<div class="compare">${column("确认时", previous, esc(earlier), false)}${column("当前约定", current, updated, true)}</div>`;
}
export function baselines(c) {
  const versions = c.data.baselines
    .filter((b) => !c.ui.project || b.project === c.ui.project)
    .sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
  const selected = versions.find((b) => b.id === c.ui.baseline) || versions[0];
  if (!selected)
    return (
      '<section class="panel">' + empty("当前项目尚未确认范围") + "</section>"
    );
  const changes = delta(selected, c.data.requests);
  const stats = [
    ["原定需求", selected.items.length, "purple"],
    ...[
      ["新增", "green"],
      ["移出", "rose"],
      ["已调整", "amber"],
    ].map(([label, color]) => [
      label,
      changes.filter((x) => x.kind === label).length,
      color,
    ]),
  ];
  const directory = versions
    .map(
      (
        b,
      ) => `<button class="version-item" data-act="select-baseline" data-val="${esc(b.id)}"
    aria-current="${b.id === selected.id}" aria-label="${esc(c.project(b.project).name + " " + b.name + " " + b.id)}">
    <span class="version-code">${icon("baseline", 14)}${esc(b.id)}</span><b>${esc(c.project(b.project).name)}</b>
    <small>${esc(b.name)} · ${b.items.length} 条需求</small></button>`,
    )
    .join("");
  const snapshot = c.ui.baseTab === "snapshot";
  const original = () =>
    selected.items
      .map(
        (row) => `<article class="base-item"><div>
    <small class="code">${esc(row.id)}</small><h3>${esc(row.title)}</h3><p>${esc(row.acceptance)}</p>
    <time>${icon("calendar", 13)}原交付日 ${esc(row.due || "待定")}</time></div>
    ${btn("detail", "查看原单", "text", 'data-id="' + esc(row.id) + '"')}</article>`,
      )
      .join("");
  const differences = () =>
    changes.length
      ? changes
          .map(
            (x) => `<article class="base-item"><div>
    <div class="entry-meta"><span class="badge ${{ 新增: "green", 移出: "rose", 已调整: "amber" }[x.kind]}">${x.kind}</span><small class="code">${esc(x.r.id)}</small>
    ${btn("detail", "查看依据 " + icon("right", 13), "text", 'data-tab="history" data-id="' + esc(x.r.id) + '"')}</div>
    <h3>${esc(x.r.title)}</h3>${x.before && x.after ? scopeComparison(x.before, x.after) : "<p>" + esc((x.before || x.after).acceptance) + "</p>"}</div></article>`,
          )
          .join("")
      : `<div class="aligned-scope">${mini("checkCircle", "green")}<b>当前范围与基线一致</b>${btn("base-tab", "查看原始范围", "text", 'data-val="snapshot"')}</div>`;
  return `<div class="baseline-layout"><aside class="panel version-directory" aria-label="基线版本">
    <div class="panel-head"><h2>版本目录 <em>${versions.length}</em></h2></div>
    <div class="versions">${directory}</div><select id="select-base" aria-label="选择项目基线">
    ${options(
      versions.map((b) => [
        b.id,
        c.project(b.project).name + " · " + b.name + " · " + b.id,
      ]),
      selected.id,
    )}</select></aside>
    <section class="panel baseline"><div class="baseline-summary"><div class="baseline-title panel-head">
    ${mini("layers", "purple")}<div><small class="code">${esc(selected.id)} · ${esc(c.project(selected.project).name)}</small><h2>${esc(selected.name)}</h2></div></div>
    <p class="base-meta">${avatar(c.user(selected.owner), true)}${esc(c.user(selected.owner).name)} 确认于 <time>${dt(selected.at)}</time></p></div>
    <div class="scope-stats">${stats.map(([label, n, color]) => `<div class="${color}"><span><i></i>${label}</span><strong>${n}</strong></div>`).join("")}</div>
    <div class="tabs"><button data-act="base-tab" data-val="diff" class="${snapshot ? "" : "on"}">范围差异 <em>${changes.length}</em></button>
    <button data-act="base-tab" data-val="snapshot" class="${snapshot ? "on" : ""}">原始范围 <em>${selected.items.length}</em></button></div>
    ${snapshot ? original() : differences()}</section></div>`;
}
export const COMMANDS = {
  take: "接单并确认标准",
  arrange: "指派并排期",
  claim: "先接单评估",
  assign: "指派负责人",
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
function cmdBtn(r, cmd, item = "", kind = "") {
  return btn(
    "command",
    COMMANDS[cmd],
    kind,
    'data-id="' + r.id + '" data-cmd="' + cmd + '" data-item="' + item + '"',
  );
}
function currentTerms(r) {
  const committed = Boolean(r.due);
  const criteria =
    committed || r.reviewed
      ? r.acceptance || "未记录验收条件"
      : "接单后由开发与业务确认。";
  const ended = ["已完成", "未采纳"].includes(r.status);
  const slipped = !ended && r.forecastDue && committed && r.forecastDue > r.due;
  return (
    '<section class="record-terms"><header><h3>交付约定</h3><span>' +
    (committed ? "已确认" : r.reviewed ? "等待排期" : "尚未确认") +
    "</span></header>" +
    '<dl class="record-facts"><div><dt>承诺交付日</dt><dd class="record-date">' +
    esc(r.due || "待项目排期") +
    "</dd></div>" +
    (r.forecastDue
      ? "<div><dt>" +
        (ended ? "末次开发预计日" : "开发预计交付日") +
        '</dt><dd class="record-date ' +
        (slipped ? "risk-text" : "") +
        '">' +
        esc(r.forecastDue) +
        (slipped ? " · 有延期风险" : "") +
        "</dd></div>"
      : "") +
    "<div><dt>" +
    (committed ? "验收条件" : r.reviewed ? "已评估的验收条件" : "验收条件") +
    "</dt><dd>" +
    esc(criteria) +
    "</dd></div></dl></section>"
  );
}
function originalRequest(r, c, p) {
  const original = Object.hasOwn(r, "originalExpectation")
    ? r.originalExpectation || "提交时未填写"
    : "历史未单独记录";
  return (
    '<details class="record-original"' +
    (!r.due ? " open" : "") +
    '><summary>原始业务诉求</summary><dl class="record-facts">' +
    "<div><dt>提交人</dt><dd>" +
    esc(personName(c, r.author)) +
    " · " +
    esc(p.name) +
    "</dd></div>" +
    "<div><dt>业务问题</dt><dd>" +
    esc(r.description) +
    "</dd></div><div><dt>期望结果</dt><dd>" +
    esc(original) +
    "</dd></div>" +
    "<div><dt>期望使用日期</dt><dd>" +
    esc(r.wanted || "未指定") +
    "</dd></div></dl></details>"
  );
}
function deliveryMemo(r) {
  const prefix = "提交业务验收 · ";
  const event = [...r.events].reverse().find((e) => e.text.startsWith(prefix));
  return event ? event.text.slice(prefix.length) : "";
}
function detailSummary(r, c, p) {
  const delivery = ["待验收", "已完成"].includes(r.status)
    ? deliveryMemo(r)
    : "";
  const attachments = r.attachments.length
    ? group(
        "附件",
        '<div class="record-files">' +
          r.attachments
            .map((f) =>
              btn(
                "file",
                icon("file", 15) + esc(f.name),
                "",
                'data-id="' + esc(f.id) + '"',
              ),
            )
            .join("") +
          "</div>",
      )
    : "";
  let body =
    currentTerms(r) +
    (delivery
      ? group("交付说明", '<p class="record-note">' + esc(delivery) + "</p>")
      : "") +
    (r.note && r.note !== delivery
      ? group(
          r.status === "待补充"
            ? "需要补充的资料"
            : r.status === "暂缓"
              ? "暂缓原因"
              : r.status === "未采纳"
                ? "未采纳原因"
                : "最近办理说明",
          '<p class="record-note">' + esc(r.note) + "</p>",
        )
      : "") +
    attachments +
    originalRequest(r, c, p);
  if (r.relatedProgress)
    body += group(
      "关联需求进展",
      badge(r.relatedProgress.status) +
        "<p>承诺交付日　" +
        esc(r.relatedProgress.due || "待排期") +
        "</p>",
    );
  if (r.related) {
    const rel = c.data.requests.find((x) => x.id === r.related);
    if (rel)
      body += group(
        "关联原单",
        btn(
          "detail",
          esc(rel.title) + " · " + esc(rel.status),
          "text",
          'data-id="' + esc(rel.id) + '"',
        ) +
          "<p>" +
          esc(rel.events.at(-1)?.text) +
          "</p>",
      );
  }
  return (
    body +
    '<details class="record-original"><summary>接收团队与优先级</summary><div class="info-grid">' +
    kv("接收团队", esc(p.team)) +
    kv("期望对接人", esc(personName(c, r.preferred, "由接收团队安排"))) +
    kv("优先级", esc(r.priority)) +
    kv("本期范围", r.scope ? "已纳入" : "未纳入") +
    "</div></details>"
  );
}
function taskDetail(r, c) {
  return group(
    "内部交付任务",
    (r.tasks.length
      ? r.tasks
          .map((t) => {
            const permitted =
              r.actions.includes("task") &&
              [r.owner, t.owner].includes(c.data.me);
            return (
              '<div class="task-line"><button type="button" aria-pressed="' +
              Boolean(t.done) +
              '" aria-label="' +
              esc((t.done ? "重新打开" : "完成") + t.title) +
              '" class="task-check ' +
              (t.done ? "checked" : "") +
              '" data-act="task" data-id="' +
              esc(r.id) +
              '" data-item="' +
              esc(t.id) +
              '" ' +
              (permitted ? "" : "disabled") +
              ">" +
              (t.done ? icon("check", 14) : "") +
              "</button><span>" +
              esc(t.title) +
              "</span><small>" +
              esc(personName(c, t.owner)) +
              "</small></div>"
            );
          })
          .join("")
      : empty("尚未拆分内部任务")) +
      (r.actions.includes("add_task") ? cmdBtn(r, "add_task") : ""),
  );
}
export function detail(r, c, tab) {
  c = { ...c, detail: true };
  const p = c.project(r.project),
    me = c.data.me,
    business = c.user(me).role === "业务提交人";
  const step = nextStep(r, me),
    turn = handoff(r, c);
  const lockedChange = r.changes.some(waitingChange);
  const tabs = [
    ["summary", "需求单"],
    ...(!business && (r.tasks.length || r.actions.includes("add_task"))
      ? [["tasks", "交付任务 " + r.tasks.length]]
      : []),
    ...(r.changes.length || r.actions.includes("request_change")
      ? [["changes", "变更 " + r.changes.length]]
      : []),
    ["history", "办理记录"],
  ];
  if (!tabs.some(([key]) => key === tab)) tab = "summary";
  const extra = r.actions.filter(
    (k) =>
      ![
        step.cmd,
        "return",
        "task",
        "add_task",
        "impact",
        "decide",
        ...(lockedChange ? ["accept", "deliver", "request_change"] : []),
        ...(step.tab === "tasks" ? ["deliver"] : []),
        ...(tab === "changes" ? ["request_change"] : []),
      ].includes(k),
  );
  const main =
    step.cmd === "accept" && tab !== "summary"
      ? btn("detail-tab", "核对交付结果", "primary", 'data-val="summary"')
      : step.cmd && !(lockedChange && ["accept", "deliver"].includes(step.cmd))
        ? cmdBtn(r, step.cmd, step.item || "", "primary")
        : step.tab && step.tab !== "summary" && step.tab !== tab
          ? btn(
              "detail-tab",
              esc(step.label),
              "primary",
              'data-val="' + esc(step.tab) + '"',
            )
          : "";
  const footer =
    (extra.length === 1
      ? cmdBtn(r, extra[0])
      : extra.length
        ? '<details class="detail-more"><summary>更多操作</summary><div>' +
          extra.map((cmd) => cmdBtn(r, cmd)).join("") +
          "</div></details>"
        : "") +
    (r.actions.includes("return") ? cmdBtn(r, "return") : "") +
    main;
  const closed = turn.kind === "closed",
    byMe = turn.personId === me;
  let body;
  if (tab === "summary") body = detailSummary(r, c, p);
  else if (tab === "tasks") body = taskDetail(r, c);
  else if (tab === "changes")
    body =
      changeCards(c, [r]) +
      (!lockedChange && r.actions.includes("request_change")
        ? cmdBtn(r, "request_change")
        : "");
  else
    body =
      '<ol class="timeline">' +
      [...r.events]
        .reverse()
        .map(
          (e) =>
            "<li><div><b>" +
            esc(personName(c, e.actor)) +
            "</b><small>" +
            when(e.at) +
            "</small></div><p>" +
            esc(e.text) +
            "</p></li>",
        )
        .join("") +
      "</ol>";
  return (
    '<div class="detail-head record-head"><div class="eyeline"><span class="code">' +
    esc(r.id) +
    "</span>" +
    badge(r.status) +
    btn(
      "copy-link",
      icon("link", 14) + "复制链接",
      "record-share",
      'data-id="' +
        esc(r.id) +
        '" aria-label="复制单据链接" title="复制单据链接"',
    ) +
    "</div><h2>" +
    esc(r.title) +
    '</h2><p class="record-byline">' +
    esc(p.name) +
    "<i>·</i>跟进人　" +
    esc(personName(c, r.owner, "尚未接单")) +
    "</p></div>" +
    '<section class="record-handoff ' +
    (closed ? "finished" : byMe ? "needs-me" : "") +
    '" aria-label="当前交接"><div class="record-handoff-label">' +
    icon(closed ? "checkCircle" : "activity", 17) +
    "<span>" +
    (closed ? "办理结果" : "下一步") +
    "</span></div><div><b data-handoff-actor>" +
    esc(turn.actor) +
    "</b><span data-handoff-instruction>" +
    esc(turn.instruction) +
    "</span></div></section>" +
    '<nav class="tabs detail-tabs record-tabs" aria-label="需求详情视图">' +
    tabs
      .map(
        ([key, label]) =>
          '<button type="button" data-act="detail-tab" data-val="' +
          key +
          '" class="' +
          (key === tab ? "on" : "") +
          '" ' +
          (key === tab ? 'aria-current="page"' : "") +
          ">" +
          esc(label) +
          "</button>",
      )
      .join("") +
    '</nav><div class="detail-content record-body">' +
    body +
    "</div>" +
    (footer ? '<div class="detail-actions">' + footer + "</div>" : "")
  );
}
export function createForm(c) {
  const workers = c.data.users
    .filter((u) => u.role === "交付负责人")
    .map((u) => [u.id, u.name + " · " + u.team]);
  const previous = c.rows.find((r) => r.author === c.data.me)?.project;
  return (
    field(
      "需求名称",
      '<input name="title" maxlength="100" required placeholder="例如：按门店导出对账明细">',
      true,
    ) +
    field(
      "提交到哪个项目",
      sel(
        "project",
        [
          ["", "请选择接收项目"],
          ...c.data.projects.map((p) => [p.id, p.name + " · " + p.team]),
        ],
        c.ui.project ||
          previous ||
          (c.data.projects.length === 1 ? c.data.projects[0].id : ""),
      ),
      true,
    ) +
    field(
      "现在遇到什么问题",
      area("description", "", "描述业务场景和遇到的困难"),
      true,
    ) +
    '<details class="optional-fields wide"><summary>补充期望结果、日期或附件（选填）</summary><div>' +
    field(
      "希望得到什么结果",
      area("acceptance", "", "例如，导出金额与月结表一致", false),
      true,
    ) +
    field("期望使用日期", input("wanted", "", "date", false)) +
    field("优先级", sel("priority", ["普通", "高", "低"], "普通")) +
    field(
      "期望对接人",
      sel("preferred", [["", "由接收团队安排"], ...workers], "", false),
      true,
    ) +
    field("附件（限 2 MB）", '<input name="attachment" type="file">', true) +
    "</div></details>"
  );
}
function formContext(title, rows) {
  const values = rows.filter(([, value]) => !!value);
  if (!values.length) return "";
  return (
    '<section class="wide command-background record-context"><h3>' +
    esc(title) +
    '</h3><dl class="record-facts">' +
    values
      .map(
        ([key, value]) =>
          "<div><dt>" + esc(key) + "</dt><dd>" + esc(value) + "</dd></div>",
      )
      .join("") +
    "</dl></section>"
  );
}
const formNote = (s) => '<p class="wide record-form-help">' + esc(s) + "</p>";
export function commandForm(cmd, r, c, item = "") {
  const p = c.project(r.project);
  const workers = c.data.users
    .filter((u) => u.role === "交付负责人")
    .map((u) => [u.id, u.name + " · " + u.team]);
  const ownerField = () =>
    field(
      "开发跟进人",
      sel("owner", workers, r.owner || r.preferred || p.owner),
      true,
    );
  const terms = [
    ["承诺交付日", r.due || "尚未承诺"],
    ["验收条件", r.acceptance || "尚未确认"],
  ];
  const submission = [
    ["业务问题", r.description],
    ["业务期望结果", r.originalExpectation],
    ["业务期望日", r.wanted],
  ];
  const notes = {
    ask: "需要业务补充什么",
    supplement: "补充说明",
    return: "哪些地方还不符合验收条件",
    defer: "暂缓原因",
    reject: "不采纳原因",
    deliver: "交付内容与核对方式",
    scope: r.scope ? "移出本期的原因" : "纳入本期的原因",
  };
  if (notes[cmd]) {
    const context =
      cmd === "supplement"
        ? formContext("开发需要的资料", [["待补充", r.note]])
        : cmd === "ask"
          ? formContext("提交人的诉求", submission)
          : ["deliver", "return"].includes(cmd)
            ? formContext("本次验收依据", [
                ...terms,
                ...(cmd === "return"
                  ? [["交付说明", deliveryMemo(r) || r.note]]
                  : []),
              ])
            : "";
    return (
      context +
      field(
        notes[cmd],
        area("note", "", "请写下对方可以据此行动的具体内容"),
        true,
      ) +
      (["supplement", "deliver"].includes(cmd)
        ? field(
            cmd === "deliver"
              ? "交付文件（选填，限 2 MB）"
              : "补充附件（选填，限 2 MB）",
            '<input name="attachment" type="file">',
            true,
          )
        : "") +
      (cmd === "deliver"
        ? formNote(
            "提交后由 " +
              personName(c, r.author, "业务提交人") +
              " 在这张单上验收。",
          )
        : "")
    );
  }
  if (["take", "assess"].includes(cmd))
    return (
      formContext("业务提交内容", submission) +
      (cmd === "assess" ? field("评估说明", area("note"), true) : "") +
      field(
        "建议验收条件",
        area("acceptance", r.acceptance, "怎样的结果可以通过验收？"),
        true,
      ) +
      formNote(
        "确认后由 " + personName(c, p.manager, "项目负责人") + " 决定排期。",
      )
    );
  if (cmd === "assign")
    return (
      formContext("接收信息", [
        ["项目", p.name],
        ["接收团队", p.team],
        ["当前跟进人", personName(c, r.owner, "尚未指派")],
      ]) + ownerField()
    );
  if (cmd === "plan" || cmd === "arrange")
    return (
      formContext("排期依据", [
        ...submission,
        ...(cmd === "plan"
          ? [
              ["跟进人", personName(c, r.owner)],
              ["开发评估", r.reviewed ? r.note : ""],
            ]
          : []),
      ]) +
      (cmd === "arrange" ? ownerField() : "") +
      field("本期验收条件", area("acceptance", r.acceptance), true) +
      field("承诺交付日", input("due", r.due, "date"), true) +
      formNote(
        "保存后，本期验收条件和承诺日期会同时显示给业务、开发和项目负责人。",
      )
    );
  if (cmd === "progress") {
    const legacy = c.data.workspaceVersion !== 3;
    return (
      formContext("当前约定", [
        ["承诺交付日", r.due || "尚未承诺"],
        ["上次预计交付日", r.forecastDue],
      ]) +
      field(
        "进展说明",
        area("note", "", "已完成哪些工作？是否有影响交付的风险？"),
        true,
      ) +
      (legacy
        ? '<input type="hidden" name="due" value="' + esc(r.due) + '">'
        : field(
            "开发预计交付日（选填）",
            input("forecastDue", r.forecastDue || "", "date", false),
            true,
          )) +
      formNote("进展只更新交付预期。调整已承诺的日期需要在原单申请变更。")
    );
  }
  if (cmd === "add_task")
    return (
      field("任务名称", input("title"), true) +
      field("执行人", sel("owner", workers, r.owner), true)
    );
  if (cmd === "request_change")
    return (
      formContext("目前生效的约定", terms) +
      field(
        "希望改什么",
        area("proposal", "", "说明新增、移除或调整的内容"),
        true,
      ) +
      field("为什么需要调整", area("reason"), true) +
      field("建议的新验收条件", area("acceptance", r.acceptance), true) +
      formNote(
        "先由 " +
          personName(c, r.owner, "开发跟进人") +
          " 评估影响，再由 " +
          personName(c, p.manager, "项目负责人") +
          " 决定是否本期采用。",
      )
    );
  if (cmd === "impact" || cmd === "decide") {
    const x =
      r.changes.find((ch) => String(ch.id) === String(item)) ||
      r.changes.find(
        (ch) => ch.status === (cmd === "impact" ? "待评估" : "待决策"),
      );
    if (!x) return formNote("这项变更已不可处理，请关闭表单后查看最新记录。");
    const summary =
      formContext("变更申请", [
        ["申请内容", x.proposal],
        ["申请原因", x.reason],
        ["申请人", personName(c, x.author)],
      ]) +
      '<div class="wide form-compare">' +
      changeComparison(x) +
      "</div>";
    if (cmd === "impact")
      return (
        summary +
        field(
          "工作量与交付影响",
          area("impact", "", "写明多多少工作、能否按原日期交付，以及依据"),
          true,
        ) +
        field("建议交付日", input("due", r.due, "date"), true) +
        formNote("提交评估后，由项目负责人决定。评估本身不会变更承诺。")
      );
    return (
      summary +
      formContext("开发评估", [
        ["评估人", personName(c, x.assessor)],
        ["影响说明", x.impact],
        ["建议交付日", x.due],
      ]) +
      field(
        "本期如何处理",
        sel("decision", [
          ["", "请选择处理方式"],
          "本期增加",
          "放到下期",
          "维持原约定",
        ]),
        true,
      ) +
      field(
        "决定理由",
        area("note", "", "告诉业务和开发为什么这样决定"),
        true,
      ) +
      formNote(
        "选「本期增加」会更新本单的验收条件和承诺日。其余选择保留本期原约定。",
      )
    );
  }
  if (cmd === "link")
    return field(
      "关联到原需求",
      sel(
        "related",
        c.data.requests
          .filter((x) => x.id !== r.id)
          .map((x) => [x.id, x.id + " · " + x.title]),
        r.related,
      ),
      true,
    );
  return formNote(
    {
      accept: "确认已按约定的验收条件核对交付结果。",
      start: "开始开发后，业务可在原单查看交付进展。",
      claim: "接单后，你会成为这张单的开发跟进人。",
    }[cmd] || "确认提交此次更新。",
  );
}
