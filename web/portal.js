import { avatar, badge, btn, dayKey, empty, esc, icon, options } from "./ui.js";

import { closed, handoff, nextStep, workKind } from "./steps.js";

const samples = [
  ["business", "业务人员", "苏晴", "提交需求、补充资料和验收交付", "inbox"],
  ["delivery", "开发人员", "陈思远", "接需求、跟进开发、提交验收", "layers"],
  ["project", "项目负责人", "林知远", "指派排期、审批变更和确认范围", "folder"],
];

export const publicRole = (role) =>
  ({ 业务提交人: "业务人员", 交付负责人: "开发人员" })[role] || role;
export const brand = () =>
  '<span class="portal-brand"><img src="/mark.svg" alt=""><strong>Flowdesk</strong><i></i><span>需求管理平台</span></span>';

export function signInView(notice = "") {
  const requested = new URLSearchParams(location.search).get("account");
  const selected = samples.find((s) => s[0] === requested)?.[0] || "";
  return `<div class="signin"><header>${brand()}</header><main id="main" class="signin-card">
    <section class="signin-form"><h1>账号登录</h1><p>使用工作账号进入需求管理平台。</p>
    <form id="signin-form">
      <label>账号<input name="username" required autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="80" value="${esc(selected)}" placeholder="请输入账号"></label>
      <label>密码<input name="password" required type="password" maxlength="256" autocomplete="current-password" placeholder="请输入密码"></label>
      <p class="signin-error" role="alert" ${notice ? "" : "hidden"}>${esc(notice)}</p><button class="btn primary" type="submit">登录</button>
    </form></section><aside class="sample-accounts"><h2>体验账号</h2><p>选择角色可填入账号，再输入对应密码。</p>
    ${samples
      .map(
        ([
          name,
          role,
          person,
          desc,
          shape,
        ]) => `<button type="button" class="account-choice" data-act="choose-account" data-val="${name}" aria-pressed="${selected === name}">
    <i>${icon(shape, 19)}</i><span><strong>${role}</strong><small>${person} · ${name}</small><em>${desc}</em></span>${icon("right", 14)}</button>`,
      )
      .join("")}
    </aside></main></div>`;
}

export const deskNames = {
  requests: "我的需求",
  team: "开发工作台",
  projects: "项目工作台",
};
const groups = {
  requests(c) {
    const awaiting = (r) =>
      ["supplement", "accept"].includes(workKind(r)) &&
      !!nextStep(r, c.data.me).cmd;
    const n = (kind) =>
      c.rows.filter((r) => workKind(r) === kind && awaiting(r)).length;
    return [
      [
        "intake",
        "待接单",
        "inbox",
        "接收团队还未接单",
        (r) => workKind(r) === "intake",
      ],
      [
        "following",
        "团队跟进中",
        "layers",
        "团队正在评估、交付或处理变更",
        (r) => !closed(r) && workKind(r) !== "intake" && !awaiting(r),
      ],
      [
        "attention",
        "待我处理",
        "clipboard",
        n("supplement") + " 条补资料 · " + n("accept") + " 条验收",
        awaiting,
      ],
      ["closed", "已结束", "checkCircle", "已验收通过或未采纳", closed],
    ];
  },
  team(c) {
    const mine = (r) =>
      r.owner === c.data.me || r.tasks.some((t) => t.owner === c.data.me);
    const working = (r) => {
      const s = nextStep(r, c.data.me);
      return mine(r) && !closed(r) && (!!s.cmd || s.tab === "tasks");
    };
    return [
      [
        "pick",
        "可接需求",
        "inbox",
        "接收团队的新需求",
        (r) =>
          workKind(r) === "intake" &&
          (r.actions.includes("take") || r.actions.includes("claim")),
      ],
      ["working", "我在处理", "layers", "我当前可以办理的需求", working],
      [
        "waiting",
        "等待他人",
        "clock",
        "我参与，下一步由他人办理",
        (r) => mine(r) && !closed(r) && !working(r),
      ],
      [
        "finished",
        "我参与的已结束需求",
        "checkCircle",
        "我负责或参与过的已结束需求",
        (r) => mine(r) && closed(r),
      ],
    ];
  },
  projects() {
    return [
      [
        "unassigned",
        "待指派",
        "users",
        "还没有跟进人",
        (r) => r.actions.includes("assign") && !r.owner,
      ],
      [
        "decision",
        "待我决定",
        "flag",
        "排期或变更需要我决定",
        (r) =>
          ["plan", "decide"].includes(workKind(r)) && !!nextStep(r, "").cmd,
      ],
      [
        "active",
        "交付中",
        "layers",
        "已排期、开发中或待验收",
        (r) => ["已排期", "开发中", "待验收"].includes(r.status),
      ],
      [
        "late",
        "交付风险",
        "timer",
        "已逾期或预计晚于承诺",
        (r) =>
          !closed(r) &&
          !!r.due &&
          (r.due < dayKey() || (!!r.forecastDue && r.forecastDue > r.due)),
      ],
    ];
  },
};
const roleMeta = {
  requests: {
    title: "我的需求",
    section: "需求进度",
    all: "全部需求",
    priority: "attention",
    scope: "本人提交",
    intro: "查看自己提出的需求，跟进交付和验收。",
    tone: "biz",
  },
  team: {
    title: "开发工作台",
    section: "接单与开发",
    all: "团队可见需求",
    priority: "working",
    scope: "团队与本人参与",
    intro: "接收团队的新需求，处理分给自己的工作。",
    tone: "dev",
  },
  projects: {
    title: "项目工作台",
    section: "项目运行情况",
    all: "项目全部需求",
    priority: "decision",
    scope: "负责的项目",
    intro: "分配新需求，决定排期，跟进逾期交付。",
    tone: "lead",
  },
};
export function roleHeader(c) {
  const me = c.user(c.data.me);
  return `<header class="personal-header"><div><a class="desk-brand" href="#${c.data.home}" data-act="brand" aria-label="返回我的工作台">${brand()}</a><button class="profile" data-act="profile" aria-label="当前账号和退出登录">${avatar(me)}<b>${esc(me.name)}</b><span class="role-caption">${esc(publicRole(me.role))}</span>${icon("chev", 14)}</button></div></header>`;
}
function toolLinks(c) {
  const links = [
    ["scope", "项目范围"],
    ["baselines", "范围基线"],
    ["changes", "变更记录"],
    ["home", "统计趋势"],
  ].filter(([k]) => c.data.pages.includes(k));
  if (!links.length) return "";
  if (links.length === 1)
    return btn(
      "nav",
      icon("branch", 15) + links[0][1],
      "record-link",
      'data-val="' + links[0][0] + '"',
    );
  return `<details class="desk-tools"><summary>${icon("folder", 15)}${c.data.home === "projects" ? "项目工具" : "工作记录"} ${icon("chev", 13)}</summary><nav>${links.map(([key, label]) => `<a href="#${key}" data-act="nav" data-val="${key}">${label}</a>`).join("")}</nav></details>`;
}
function workRow(r, c) {
  const step = nextStep(r, c.data.me),
    flow = handoff(r, c),
    id = esc(r.id);
  const action = step.cmd && !step.inspect ? "command" : "detail";
  const link = btn(
    action,
    esc(step.label) + icon("right", 13),
    "row-action " + (step.cmd || step.tab === "tasks" ? "attention" : ""),
    `data-id="${id}" data-tab="${step.tab || "summary"}" ${action === "command" ? 'data-cmd="' + step.cmd + '"' : ""} ${step.item ? 'data-item="' + esc(step.item) + '"' : ""}`,
  );
  const flag =
    !closed(r) &&
    r.due &&
    (r.due < dayKey() ? "已逾期" : r.forecastDue > r.due ? "预计延期" : "");
  const owner = c.user(r.owner)?.name;
  return `<tr><td class="subject"><a href="#req/${id}" data-act="detail" data-id="${id}">${esc(r.title)}</a>
    <small>${id} · ${esc(c.project(r.project).name)}${owner ? " · " + esc(owner) + "跟进" : ""}</small></td>
    <td class="stage">${badge(r.status)}</td>
    <td class="turn"><strong data-handoff-actor>${esc(flow.actor)}</strong><small data-handoff-instruction>${esc(flow.instruction)}</small></td>
    <td class="due-cell"><span>${esc(r.due || "尚未承诺")}</span>${flag ? '<small class="risk-text">' + flag + (r.forecastDue > r.due ? " · " + esc(r.forecastDue) : "") + "</small>" : ""}</td>
    <td class="row-control">${link}</td></tr>`;
}
export function rolePortal(c) {
  const { data, ui, rows } = c,
    home = data.home,
    meta = roleMeta[home];
  const cards = groups[home](c).map(([key, label, shape, hint, test]) => ({
    key,
    label,
    shape,
    hint,
    test,
    n: rows.filter(test).length,
  }));
  const focus = [
    meta.priority,
    ...(home === "team"
      ? ["pick"]
      : home === "projects"
        ? ["late", "unassigned"]
        : []),
  ]
    .map((key) => cards.find((x) => x.key === key))
    .find((x) => x.n);
  const selected = cards.find(
    (x) => x.key === (ui.board === "auto" ? focus?.key || "all" : ui.board),
  );
  const query = ui.query.trim().toLowerCase();
  const sub =
    home === "requests" && selected?.key === "attention" ? ui.sub : "";
  const filtered = rows.filter(
    (r) =>
      (!selected || selected.test(r)) &&
      (!sub || r.status === sub) &&
      (
        r.title +
        " " +
        r.id +
        " " +
        c.project(r.project).name +
        " " +
        (c.user(r.owner)?.name || "") +
        " " +
        handoff(r, c).actor
      )
        .toLowerCase()
        .includes(query),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / 8)),
    current = Math.min(ui.pageNum, pages);
  const pidSelect = `<label class="project-filter">${icon("folder", 16)}<select id="project-filter" aria-label="筛选所属项目">${options([["", "全部项目"], ...data.projects.map((p) => [p.id, p.name])], ui.project)}</select>${icon("chev", 13)}</label>`;
  const seg =
    selected?.key === "attention"
      ? `<div class="sub-choices" aria-label="细分待办">${["", "待补充", "待验收"].map((k) => `<button data-act="sub" data-val="${k}" aria-pressed="${sub === k}">${k || "全部待办"} ${k ? rows.filter((r) => selected.test(r) && r.status === k).length : selected.n}</button>`).join("")}</div>`
      : "";
  const priority = cards.find((x) => x.key === meta.priority);
  const intro =
    home === "requests"
      ? `你提出了 ${rows.length} 条需求，${priority.n} 条等你补资料或验收。`
      : home === "team"
        ? `${priority.n} 条需求等你办理，另有 ${cards[0].n} 条可接单。`
        : `${cards[0].n} 条待指派，${priority.n} 条待决定，${cards[3].n} 条有交付风险。`;
  const dist =
    home === "requests" && rows.length
      ? '<div class="distribution" aria-hidden="true">' +
        cards
          .map((x) => `<i class="dist-${x.key}" style="flex:${x.n}"></i>`)
          .join("") +
        "</div>"
      : "";
  return `<div class="business-portal desk desk-${meta.tone}">${roleHeader(c)}<main id="main" class="personal-main" tabindex="-1">
    <section class="desk-intro"><div><h1>${meta.title}</h1><p>${intro}</p></div><div class="desk-intro-actions">${home === "requests" ? btn("new", icon("plus", 17) + "提需求", "primary") : home === "projects" ? pidSelect : ""}${toolLinks(c)}</div></section>
    <div class="work-layout"><aside class="overview queue-panel" aria-label="${meta.section}">
      <div class="overview-title"><h2>${home === "requests" ? "我的需求看板" : home === "team" ? "开发队列" : "项目看板"}</h2><span>${icon("chart", 16)}</span></div>
      <button class="all-queue" data-act="board" data-val="all" aria-pressed="${!selected}"><span>${meta.all}</span><b>${rows.length}</b></button>${dist}
      <div class="board-cards">${cards.map((x) => `<button class="metric-card slot-${x.key}" data-act="board" data-val="${x.key}" title="${esc(x.hint)}" aria-pressed="${selected?.key === x.key}"><span class="metric-label"><span class="metric-symbol">${icon(x.shape, 16)}</span>${x.label}</span><span class="metric-num">${x.n}</span></button>`).join("")}</div>
      <p class="queue-foot">${home === "projects" ? "交付风险可与其他分类重合。" : home === "team" ? "全部需求包含团队同事跟进的单。" : "仅统计你本人提交的需求。"}</p>
    </aside>
    <section class="personal-list" aria-label="需求清单"><div class="personal-toolbar"><div class="list-heading"><h2>${selected?.label || meta.all}</h2><span class="list-count">${filtered.length}</span></div><label class="searchfield">${icon("search", 15)}<input id="list-query" type="search" aria-label="搜索当前需求清单" placeholder="名称、单号或人员" value="${esc(ui.query)}"></label></div>${seg}
    ${
      filtered.length
        ? `<table class="personal-table queue-table"><thead><tr><th>需求</th><th>进度</th><th>当前轮到谁</th><th>承诺交付日</th><th>操作</th></tr></thead><tbody>${filtered
            .slice((current - 1) * 8, current * 8)
            .map((r) => workRow(r, c))
            .join("")}</tbody></table>`
        : empty(
            query
              ? "没有找到匹配的需求"
              : "当前没有" + (sub || selected?.label || "可见") + "的需求",
            query
              ? "可以换个关键词，或清空搜索。"
              : "有新的需求进入这个分类时，会出现在这里。",
          ) +
          (query
            ? '<div class="search-recovery">' +
              btn(
                "widen-search",
                selected ? "在当前范围的全部需求中搜索" : "清空搜索",
                "text",
              ) +
              "</div>"
            : "")
    }
    <div class="pager"><span>${filtered.length ? (current - 1) * 8 + 1 + "–" + Math.min(current * 8, filtered.length) + " / " + filtered.length + " 条" : "共 0 条"}</span><div>${btn("page", icon("left", 14), "icon-btn", `aria-label="上一页" data-val="${current - 1}" ${current <= 1 ? "disabled" : ""}`)}${current} / ${pages}${btn("page", icon("right", 14), "icon-btn", `aria-label="下一页" data-val="${current + 1}" ${current >= pages ? "disabled" : ""}`)}</div></div></section>
    </div></main></div>`;
}
