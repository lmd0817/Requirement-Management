import {
  icon,
  esc,
  mini,
  avatar,
  btn,
  empty,
  field,
  input,
  sel,
  options,
  dayKey,
  dt,
  PAGES,
} from "./ui.js";
import { handoff } from "./steps.js";
import { dashboard, chart, todos, todoRow } from "./dashboard.js";
import {
  signInView,
  rolePortal,
  roleHeader,
  deskNames,
  publicRole,
} from "./portal.js";
import {
  projects,
  baselines,
  changeCards,
  listPage,
  detail,
  createForm,
  commandForm,
  COMMANDS,
} from "./views.js";
const app = document.querySelector("#app"),
  overlay = document.querySelector("#overlay"),
  toast = document.querySelector("#toast");
let token = sessionStorage.getItem("flowdesk.token") || "",
  data = null,
  page = "home",
  menu = false,
  modal = null,
  returnFocus = null,
  loading = false,
  noticeTimer;
const ui = {
  days: 7,
  board: "auto",
  sub: "",
  project: "",
  tab: "all",
  query: "",
  status: "",
  priority: "",
  pageNum: 1,
  baseline: "",
  baseTab: "diff",
  changeFilter: "",
};
const user = (id) => data.users.find((u) => u.id === id),
  project = (id) => data.projects.find((p) => p.id === id),
  record = (id) => data.requests.find((r) => r.id === id);
function context() {
  return {
    data,
    ui,
    page,
    user,
    project,
    rows: data.requests
      .filter((r) => !ui.project || r.project === ui.project)
      .sort(
        (a, b) =>
          b.updated.localeCompare(a.updated) || b.id.localeCompare(a.id),
      ),
  };
}
async function api(url, payload) {
  const sentToken = token;
  const resp = await fetch("/api/" + url, {
    method: payload ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + token,
      ...(payload ? { "Content-Type": "application/json" } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const json = await resp.json();
  if (!resp.ok) {
    const e = new Error(json.error || "读取失败，请重试");
    e.status = resp.status;
    if (e.status === 401 && url !== "session" && sentToken === token)
      showLogin("登录已失效，请重新登录");
    throw e;
  }
  return json;
}
function showLogin(message = "") {
  token = "";
  data = null;
  modal = null;
  menu = false;
  returnFocus = null;
  fetchSeq++;
  sessionStorage.removeItem("flowdesk.token");
  Object.assign(ui, {
    project: "",
    baseline: "",
    baseTab: "diff",
    changeFilter: "",
    projectTab: "scope",
  });
  cleanFilters();
  renderOverlay();
  toast.classList.remove("show");
  toast.textContent = "";
  app.removeAttribute("data-page");
  app.setAttribute("aria-busy", "false");
  document.querySelector("#sync-warning").hidden = true;
  app.innerHTML = signInView(message);
  document.title = "账号登录 · Flowdesk";
}
async function signIn(form) {
  const button = form.querySelector("button[type=submit]"),
    error = form.querySelector("[role=alert]");
  button.disabled = true;
  error.hidden = true;
  try {
    const credentials = Object.fromEntries(new FormData(form));
    const session = await api("session", credentials);
    token = session.token;
    sessionStorage.setItem("flowdesk.token", token);
    await refresh();
    page = data.home;
    await route();
  } catch (e) {
    if (!form.isConnected) return;
    error.textContent = e.message;
    error.hidden = false;
    form.elements.password.focus();
  } finally {
    button.disabled = false;
  }
}
let fetchSeq = 0;
async function refresh() {
  const seq = ++fetchSeq,
    session = token;
  const fresh = await api("state");
  document.querySelector("#sync-warning").hidden = true;
  if (seq !== fetchSeq || session !== token) return false;
  const changed = fresh.revision !== data?.revision || fresh.me !== data?.me;
  data = fresh;
  return changed;
}
function say(s) {
  toast.textContent = s;
  toast.classList.add("show");
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => toast.classList.remove("show"), 3200);
}
function cleanFilters() {
  Object.assign(ui, {
    board: "auto",
    sub: "",
    tab: "all",
    query: "",
    status: "",
    priority: "",
    pageNum: 1,
  });
}
function nav(key, reset = true) {
  if (reset) cleanFilters();
  modal = null;
  menu = false;
  page = data.pages.includes(key) ? key : data.home;
  history.pushState(null, "", "#" + page);
  render();
  renderOverlay();
  window.scrollTo(0, 0);
}
function heading(c) {
  const counts = {
    home: `${c.rows.length} 条需求 · ${todos(c.rows, data.me).length} 项待办`,
    requests: `共 ${c.rows.length} 条需求 · 我提交的 ${c.rows.filter((r) => r.author === data.me).length} 条`,
    team: `等待接单 ${c.rows.filter((r) => !r.owner).length} 条 · 评估中 ${c.rows.filter((r) => r.status === "评估中").length} 条`,
    projects: `${ui.project ? 1 : data.projects.length} 个项目 · 本期确认 ${c.rows.filter((r) => r.scope).length} 条需求`,
    changes: `共 ${c.rows.reduce((n, r) => n + r.changes.length, 0)} 次申请 · 查看影响评估和决策依据`,
    scope: "按项目核对本期范围、进行中的需求和变更。",
    baselines: "查看本期确认的交付范围，逐条核对后续调整。",
  };
  const projectFilter = `<label class="project-filter">${icon("folder", 16)}
    <select id="project-filter" aria-label="筛选所属项目">${options([["", "全部项目"], ...data.projects.map((p) => [p.id, p.name])], ui.project)}</select>${icon("chev", 13)}</label>`;
  const primary =
    page === "baselines" && user(data.me).role === "项目负责人"
      ? btn("capture", icon("plus", 16) + "确认本期范围", "primary")
      : "";
  return `<div class="page-heading"><div><h1>${PAGES[page]}</h1><p>${counts[page]}</p></div>
    <div class="heading-actions">${projectFilter}${primary}</div></div>`;
}
function body(c) {
  if (page === "home") return dashboard(c);
  if (["requests", "team"].includes(page)) return listPage(c);
  if (page === "scope") return projects(c);
  if (page === "baselines") return baselines(c);
  return (
    '<section class="panel"><div class="panel-head"><h2>变更申请</h2><select id="change-filter" aria-label="筛选变更决策">' +
    options(
      [
        ["", "全部决策"],
        "待评估",
        "待决策",
        "本期增加",
        "放到下期",
        "维持原约定",
      ],
      ui.changeFilter,
    ) +
    '</select></div><div class="change-list">' +
    changeCards(
      c,
      c.rows.map((r) => ({
        ...r,
        changes: r.changes.filter(
          (x) => !ui.changeFilter || x.status === ui.changeFilter,
        ),
      })),
    ) +
    "</div></section>"
  );
}
let chartObserver;
function render() {
  chartObserver?.disconnect();
  if (!data) return;
  const c = context();
  app.setAttribute("aria-busy", "false");
  app.dataset.page = page;
  if (page === data.home) {
    app.innerHTML = rolePortal(c);
    document.title = deskNames[data.home] + " · Flowdesk";
    return;
  }
  app.innerHTML =
    '<div class="business-portal desk desk-extra">' +
    roleHeader(c) +
    '<main id="main" class="personal-main" tabindex="-1">' +
    btn(
      "brand",
      icon("left", 14) + "返回" + deskNames[data.home],
      "back-desk",
    ) +
    heading(c) +
    body(c) +
    "</main></div>";
  document.title = PAGES[page] + " · Flowdesk 需求管理平台";
  const plot = app.querySelector(".chart-wrap");
  if (plot) {
    let width = 0;
    const draw = () => {
      if (width === plot.clientWidth || !plot.clientWidth) return;
      width = plot.clientWidth;
      plot.innerHTML = chart(c.rows, ui.days, width);
    };
    draw();
    chartObserver = new ResizeObserver(draw);
    chartObserver.observe(plot);
  }
}
function show(m) {
  if (!modal) returnFocus = document.activeElement;
  modal = m;
  renderOverlay();
  requestAnimationFrame(() => {
    const q = overlay.querySelector(
      "#global-query, input:not([type=file]), select, [data-act=close]",
    );
    if (m.type === "copy") {
      const field = overlay.querySelector("#copy-address");
      field?.focus();
      field?.select();
    } else q?.focus();
  });
}
function openReq(id, tab = "summary", route = true) {
  if (!record(id)) {
    modal = null;
    history.replaceState(null, "", "#" + data.home);
    page = data.home;
    render();
    renderOverlay();
    say("这张需求不存在或不在你的可见范围");
    return;
  }
  show({ type: "detail", id, tab });
  if (route && location.hash !== "#req/" + id)
    history.pushState(null, "", "#req/" + id);
}
function closeModal() {
  if (
    (modal?.type === "command" && !modal.fromList) ||
    modal?.type === "copy"
  ) {
    openReq(modal.id, modal.back || "summary", false);
    return;
  }
  if (location.hash.startsWith("#req/"))
    history.replaceState(null, "", "#" + page);
  modal = null;
  renderOverlay();
  if (returnFocus?.isConnected) returnFocus.focus();
  else
    document
      .querySelector('[data-act=board][aria-pressed="true"], #main')
      ?.focus({ preventScroll: true });
  returnFocus = null;
}
const form = (type, fields, label) =>
  '<form id="edit-form" data-type="' +
  type +
  '"><div class="form-grid">' +
  fields +
  '</div><p class="form-error" role="alert" hidden></p><div class="form-foot">' +
  btn("close", "取消") +
  '<button class="btn primary" type="submit">' +
  label +
  "</button></div></form>";
function searchResults(q) {
  const hits = data.requests
    .filter((r) =>
      (r.title + " " + r.id + " " + project(r.project).name)
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
    )
    .slice(0, 12);
  return hits.length
    ? hits
        .map(
          (r) =>
            '<button class="search-hit" data-act="detail" data-id="' +
            r.id +
            '">' +
            mini("file", "blue") +
            "<span><b>" +
            esc(r.title) +
            "</b><small>" +
            r.id +
            " · " +
            esc(project(r.project).name) +
            "</small></span>" +
            icon("right", 14) +
            "</button>",
        )
        .join("")
    : empty("未找到相关需求");
}
function baselinePreview(pid) {
  const scope = data.requests.filter((r) => r.project === pid && r.scope);
  return (
    "<p>将保存以下 " +
    scope.length +
    " 条需求及当前验收条件、交付日期。</p><ul>" +
    scope.map((r) => "<li>" + r.id + "　" + esc(r.title) + "</li>").join("") +
    "</ul>"
  );
}
function renderOverlay() {
  if (modal?.id && data && !record(modal.id)) {
    modal = null;
    history.replaceState(null, "", "#" + page);
  }
  if (!modal) {
    overlay.innerHTML = "";
    document.body.classList.remove("locked");
    app.inert = false;
    return;
  }
  document.body.classList.add("locked");
  app.inert = true;
  const m = modal,
    c = context();
  let title = "",
    body = "",
    drawer = false;
  if (m.type === "detail") {
    title = "需求详情";
    drawer = true;
    body = detail(record(m.id), c, m.tab);
  } else if (m.type === "new") {
    title = "新建需求";
    body = form("new", createForm(c), "提交需求");
  } else if (m.type === "command") {
    title = COMMANDS[m.cmd];
    const r = record(m.id);
    body =
      '<p class="modal-context">' +
      r.id +
      " · " +
      esc(r.title) +
      "</p>" +
      form(
        "command",
        commandForm(m.cmd, r, c, m.item),
        m.cmd === "decide" ? "保存决策" : COMMANDS[m.cmd],
      ) +
      (m.cmd === "take" || m.cmd === "arrange"
        ? '<div class="alt-command">' +
          (m.cmd === "take" ? "完成标准还不清楚？" : "交付日还没定？") +
          btn(
            "command",
            m.cmd === "take" ? "先接单评估" : "仅指派负责人",
            "text",
            'data-id="' +
              esc(r.id) +
              '" data-cmd="' +
              (m.cmd === "take" ? "claim" : "assign") +
              '"',
          ) +
          "</div>"
        : "");
  } else if (m.type === "copy") {
    title = "复制单据链接";
    body =
      '<div class="account-panel"><p>同事用自己的账号打开链接，按原有权限查看同一张单。</p><label class="field"><span>单据链接</span><input id="copy-address" readonly value="' +
      esc(m.url) +
      '"></label></div>';
  } else if (m.type === "profile") {
    title = "当前账号";
    const who = user(data.me);
    const scope = {
      业务提交人: "本人提交的需求",
      交付负责人: "本团队接收、本人负责或有任务分工的需求",
      项目负责人: "本人负责项目内的需求与范围基线",
    }[who.role];
    const permissions = {
      业务提交人: "提交、补充、申请变更、验收或退回自己的需求",
      交付负责人: "接单评估、更新负责单的进展、完成分派任务、提交验收",
      项目负责人: "指派负责人、排期或暂缓、决定变更、确认项目范围",
    }[who.role];
    body = `<div class="account-panel"><div>${avatar(who)}<b>${esc(who.name)}</b></div><p>${esc(publicRole(who.role))} · ${esc(who.team)}</p><p><strong>可见范围</strong>　${scope}</p><p><strong>可做操作</strong>　${permissions}</p>${btn("logout", "退出登录")}</div>`;
  } else if (m.type === "todos") {
    title = "我的待办";
    const tt = todos(c.rows, data.me);
    body =
      '<div class="todo-full">' +
      (tt.length
        ? tt.map((t) => todoRow(t, c)).join("")
        : empty("当前待办已处理完毕")) +
      "</div>";
  } else if (m.type === "inbox") {
    title = "工作通知";
    const rr = data.requests
      .filter(
        (r) =>
          r.author === data.me ||
          r.owner === data.me ||
          r.actions.includes("plan") ||
          r.actions.includes("assign") ||
          data.requests.some((x) => x.author === data.me && x.related === r.id),
      )
      .sort((a, b) => b.updated.localeCompare(a.updated));
    body = rr.length
      ? rr
          .slice(0, 20)
          .map(
            (r) =>
              '<button class="search-hit" data-act="detail" data-id="' +
              r.id +
              '">' +
              mini("bell", "blue") +
              "<span><b>" +
              esc(r.title) +
              "</b><small>" +
              esc(r.events.at(-1)?.text) +
              "</small><small>" +
              dt(r.updated) +
              "</small></span></button>",
          )
          .join("")
      : empty("暂无相关通知");
  } else if (m.type === "search") {
    title = "全局搜索";
    body =
      '<div class="search-dialog"><label class="searchfield">' +
      icon("search") +
      '<input id="global-query" aria-label="全局搜索" placeholder="输入需求名称、单号或项目"></label><div id="search-results">' +
      searchResults("") +
      "</div></div>";
  } else if (m.type === "capture") {
    title = "确认本期范围";
    const pid = ui.project || data.projects[0].id;
    body = form(
      "capture",
      field(
        "所属项目",
        sel(
          "project",
          data.projects.map((p) => [p.id, p.name]),
          pid,
        ),
        true,
      ) +
        field("范围名称", input("name", "本期确认范围"), true) +
        '<div class="baseline-preview wide" id="baseline-preview">' +
        baselinePreview(pid) +
        "</div>",
      "保存基线",
    );
  }
  overlay.innerHTML =
    '<div class="backdrop" data-act="backdrop"><section class="dialog ' +
    (drawer ? "drawer" : "") +
    '" role="dialog" aria-modal="true" aria-labelledby="dialog-title"><div class="dialog-head"><b id="dialog-title">' +
    title +
    "</b>" +
    btn("close", icon("x", 19), "icon-btn", 'aria-label="关闭"') +
    "</div>" +
    body +
    "</section></div>";
}
function report(e) {
  const p = document.querySelector(".form-error");
  if (p) {
    p.hidden = false;
    p.textContent = e.message;
  } else say(e.message);
}
async function submit(formEl) {
  if (loading) return;
  loading = true;
  const m = modal,
    submitBtn = formEl.querySelector("button[type=submit]");
  submitBtn.disabled = true;
  const formData = new FormData(formEl),
    v = Object.fromEntries(formData);
  try {
    let res;
    {
      const f = formData.get("attachment");
      delete v.attachment;
      if (f?.size) {
        if (f.size > 2097152) throw Error("请选择 2 MB 以内的附件");
        const content = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result.split(",")[1]);
          reader.onerror = () => reject(Error("读取附件失败"));
          reader.readAsDataURL(f);
        });
        v.file = { name: f.name, content };
      }
    }
    if (m.type === "new") {
      res = await api("requests", v);
    } else if (m.type === "command")
      res = await api("requests/" + m.id, {
        ...v,
        cmd: m.cmd,
        version: m.version,
        item: m.item,
      });
    else if (m.type === "capture")
      res = await api("baselines", { ...v, revision: m.revision });
    await refresh();
    render();
    if (m.type === "capture") {
      ui.baseline = res.id;
      ui.project = v.project;
      closeModal();
      nav("baselines");
      say("已保存本期范围基线");
    } else {
      if (m.type === "command" && m.fromList) closeModal();
      else
        openReq(res.id, m.type === "command" ? m.back || "summary" : "summary");
      const turn = handoff(record(res.id), context());
      say(
        (m.type === "new" ? "已提交 " + res.id : "已保存") +
          " · " +
          (turn.kind === "closed"
            ? turn.instruction
            : turn.actor + " · " + turn.instruction),
      );
    }
  } catch (e) {
    if (e.status === 409) {
      await refresh();
      render();
      report(
        new Error(
          e.message + "。此表单保留了你的输入。请查看最新记录后重新办理。",
        ),
      );
      if (m.id)
        document
          .querySelector(".form-error")
          ?.insertAdjacentHTML(
            "beforeend",
            btn(
              "detail",
              "查看最新原单",
              "text",
              'data-id="' + esc(m.id) + '"',
            ),
          );
    } else {
      if (m.type === "new" && e.message === "请填写期望结果") {
        formEl.querySelector(".optional-fields").open = true;
        formEl.elements.acceptance.required = true;
        formEl.elements.acceptance.focus();
      }
      report(e);
    }
  } finally {
    loading = false;
    submitBtn.disabled = false;
  }
}
async function route() {
  const urlHash = location.hash;
  const hash = decodeURIComponent(urlHash.slice(1));
  if (hash.startsWith("req/")) {
    if (!record(hash.slice(4))) {
      const session = token;
      await refresh();
      if (!data || session !== token || location.hash !== urlHash) return;
    }
    render();
    openReq(hash.slice(4), "summary", false);
  } else {
    modal = null;
    page = data.pages.includes(hash) ? hash : data.home;
    if (hash !== page) history.replaceState(null, "", "#" + page);
    render();
    renderOverlay();
  }
}
async function handle(el) {
  const { act, val, id, cmd, item } = el.dataset;
  if (act === "choose-account") {
    const form = document.querySelector("#signin-form");
    if (!form) return;
    form.elements.username.value = val;
    form.elements.password.value = "";
    form.elements.password.focus();
    document
      .querySelectorAll(".account-choice")
      .forEach((b) => b.setAttribute("aria-pressed", b === el));
    return;
  }
  if (!data) return;
  if (act === "logout") {
    await api("logout", {});
    history.replaceState(null, "", location.pathname + location.search);
    showLogin();
    return;
  }
  if (act === "copy-link" && record(id)) {
    const url = new URL(location.pathname, location.origin);
    url.hash = "req/" + encodeURIComponent(id);
    try {
      await navigator.clipboard.writeText(url.href);
      say("已复制 " + id + " 的链接");
    } catch {
      show({ type: "copy", id, back: modal?.tab, url: url.href });
      const field = document.querySelector("#copy-address");
      field.focus();
      field.select();
    }
    return;
  }
  if (act === "new" && !data.canCreate) return;
  if (act === "capture" && !data.pages.includes("baselines")) return;
  if (act === "close") return closeModal();
  if (act === "backdrop") {
    if (el === eventTarget) closeModal();
    return;
  }
  if (act === "menu") {
    menu = !menu;
    render();
    return;
  }
  if (act === "brand") return nav(data.home);
  if (act === "widen-search") {
    if (document.querySelector(".metric-card[aria-pressed=true]")) {
      ui.board = "all";
      ui.sub = "";
    } else ui.query = "";
    ui.pageNum = 1;
    render();
    document.querySelector("#list-query")?.focus();
    return;
  }
  if (act === "board" || act === "sub") {
    if (act === "board") {
      ui.board = val;
      ui.sub = "";
    } else ui.sub = val;
    ui.query = "";
    ui.pageNum = 1;
    render();
    document
      .querySelector(
        '[data-act="' + act + '"][data-val="' + CSS.escape(val) + '"]',
      )
      ?.focus({ preventScroll: true });
    return;
  }
  if (act === "nav") return nav(val);
  if (act === "detail") return openReq(id, el.dataset.tab || "summary");
  if (act === "detail-tab") {
    modal.tab = val;
    renderOverlay();
    return;
  }
  if (
    act === "profile" ||
    act === "inbox" ||
    act === "search" ||
    act === "todos" ||
    act === "new"
  )
    return show({ type: act });
  if (act === "capture")
    return show({ type: "capture", revision: data.revision });
  if (act === "range") {
    ui.days = Number(val);
    render();
    return;
  }
  if (act === "all") return nav("team");
  if (act === "metric") {
    cleanFilters();
    ui.tab = val === "active" ? "active" : "all";
    ui.status = { accept: "待验收", done: "已完成" }[val] || "";
    nav("team", false);
    return;
  }
  if (act === "tab") {
    ui.tab = val;
    ui.pageNum = 1;
    render();
    return;
  }
  if (act === "page") {
    ui.pageNum = Number(val);
    render();
    return;
  }
  if (act === "project-overview") {
    ui.project = val;
    ui.projectTab = "scope";
    nav("scope");
    return;
  }
  if (act === "select-baseline") {
    ui.baseline = val;
    render();
    document
      .querySelector('[data-act="select-baseline"][aria-current="true"]')
      ?.focus({ preventScroll: true });
    return;
  }
  if (act === "project-tab") {
    ui.projectTab = val;
    render();
    return;
  }
  if (act === "base-tab") {
    ui.baseTab = val;
    render();
    return;
  }
  if (act === "project-list" || act === "project-base") {
    ui.project = val;
    ui.baseline = "";
    nav(act === "project-list" ? "team" : "baselines");
    return;
  }
  if (act === "command") {
    if (cmd === "start" || (cmd === "accept" && modal?.type === "detail")) {
      if (loading) return;
      loading = true;
      el.disabled = true;
      try {
        await api("requests/" + id, { cmd, version: record(id).version });
        await refresh();
        render();
        renderOverlay();
        say(cmd === "start" ? "已开始开发" : "验收通过，需求已完成");
      } catch (e) {
        if (e.status === 409) {
          await refresh();
          render();
          renderOverlay();
        }
        report(e);
      } finally {
        loading = false;
        el.disabled = false;
      }
      return;
    }
    const back =
      modal?.type === "detail"
        ? modal.tab
        : modal?.type === "command"
          ? modal.back
          : ["impact", "decide"].includes(cmd)
            ? "changes"
            : "summary";
    show({
      type: "command",
      id,
      cmd,
      item,
      version: record(id).version,
      back,
      fromList: !modal || !!modal.fromList,
    });
    return;
  }
  if (act === "task") {
    await api("requests/" + id, {
      cmd: "task",
      item,
      version: record(id).version,
    });
    await refresh();
    render();
    openReq(id, "tasks", false);
    say("任务状态已更新");
    return;
  }
  if (act === "file") {
    const f = record(modal.id).attachments.find((f) => f.id === id);
    const response = await fetch("/api/files/" + id, {
      headers: { Authorization: "Bearer " + token },
    });
    if (!response.ok) throw Error("附件读取失败");
    const url = URL.createObjectURL(await response.blob());
    const a = document.createElement("a");
    a.download = f.name;
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }
}
let eventTarget;
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]");
  if (!el || el.disabled || (el.dataset.act === "backdrop" && el !== e.target))
    return;
  e.preventDefault();
  eventTarget = e.target;
  handle(el).catch(report);
});
document.addEventListener("submit", (e) => {
  if (e.target.id === "signin-form") {
    e.preventDefault();
    signIn(e.target);
    return;
  }
  if (e.target.id === "edit-form") {
    e.preventDefault();
    submit(e.target);
  }
});
document.addEventListener("input", (e) => {
  if (e.isComposing) return;
  if (e.target.id === "list-query") {
    ui.query = e.target.value;
    ui.pageNum = 1;
    const start = e.target.selectionStart;
    render();
    const q = document.querySelector("#list-query");
    q.focus();
    q.setSelectionRange(start, start);
  }
  if (e.target.id === "global-query")
    document.querySelector("#search-results").innerHTML = searchResults(
      e.target.value,
    );
});
document.addEventListener("change", (e) => {
  if (e.target.id === "project-filter") {
    ui.project = e.target.value;
    ui.baseline = "";
    ui.pageNum = 1;
    render();
  }
  if (["status", "priority"].includes(e.target.id)) {
    ui[e.target.id] = e.target.value;
    ui.pageNum = 1;
    render();
  }
  if (e.target.id === "select-base") {
    ui.baseline = e.target.value;
    render();
  }
  if (e.target.id === "change-filter") {
    ui.changeFilter = e.target.value;
    render();
  }
  if (modal?.type === "capture" && e.target.name === "project")
    document.querySelector("#baseline-preview").innerHTML = baselinePreview(
      e.target.value,
    );
});
document.addEventListener("keydown", (e) => {
  if (
    (e.ctrlKey || e.metaKey) &&
    e.key.toLowerCase() === "k" &&
    data &&
    !["new", "command", "capture"].includes(modal?.type)
  ) {
    e.preventDefault();
    show({ type: "search" });
  }
  if (e.key === "Escape") {
    if (modal) closeModal();
    else if (menu) {
      menu = false;
      render();
    }
  }
  if (e.key === "Tab" && modal) {
    const items = [
      ...overlay.querySelectorAll(
        "button:not(:disabled),input,select,textarea,a[href],summary",
      ),
    ].filter((el) => el.getClientRects().length);
    if (e.shiftKey && document.activeElement === items[0]) {
      e.preventDefault();
      items.at(-1)?.focus();
    } else if (!e.shiftKey && document.activeElement === items.at(-1)) {
      e.preventDefault();
      items[0]?.focus();
    }
  }
});
document.addEventListener("pointermove", (e) => {
  const hit = e.target.closest?.("[data-chart-tip]"),
    out = document.querySelector(".chart-wrap output");
  if (!out) return;
  out.hidden = !hit;
  if (hit) {
    out.textContent = hit.dataset.chartTip;
    const rect = out.parentElement.getBoundingClientRect();
    out.style.left =
      Math.min(Math.max(8, e.clientX - rect.left - 65), rect.width - 195) +
      "px";
  }
});
window.addEventListener("popstate", () => {
  if (data) route().catch(report);
});
async function boot() {
  try {
    if (!token) {
      showLogin();
      return;
    }
    await refresh();
    page = data.home;
    await route();
  } catch (e) {
    if (e.status === 401) return;
    app.innerHTML =
      '<div class="load"><p>' +
      esc(e.message) +
      '</p><button class="btn" onclick="location.reload()">重新载入</button></div>';
  }
}
setInterval(async () => {
  if (
    document.hidden ||
    loading ||
    !data ||
    (modal && !["detail", "todos", "inbox"].includes(modal.type)) ||
    document.activeElement?.matches("input,textarea,select")
  )
    return;
  try {
    if (await refresh()) {
      render();
      renderOverlay();
    }
  } catch {
    if (data) document.querySelector("#sync-warning").hidden = false;
  }
}, 5000);
boot();
