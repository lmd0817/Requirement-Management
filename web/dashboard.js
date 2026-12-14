import {
  icon,
  esc,
  badge,
  mini,
  avatar,
  btn,
  empty,
  dayKey,
  dates,
  dateShort,
} from "./ui.js";
import { nextStep, workKind } from "./steps.js";
export function todos(rows, me) {
  return rows.flatMap((r) => {
    const step = nextStep(r, me);
    if ((!step.cmd && step.tab !== "tasks") || workKind(r) === "defer")
      return [];
    const shape =
      {
        impact: "branch",
        decide: "branch",
        plan: "calendar",
        intake: "inbox",
        accept: "clipboard",
      }[workKind(r)] || "list";
    return [
      {
        r,
        key: step.cmd || step.tab,
        title: r.title,
        verb: step.label,
        shape,
        color: "purple",
        tab: step.tab || "summary",
      },
    ];
  });
}
function smooth(points) {
  if (!points.length) return "";
  let s = "M" + points[0].join(",");
  for (let i = 1; i < points.length; i++) {
    let [x, y] = points[i],
      [px, py] = points[i - 1];
    let mid = (px + x) / 2;
    s += " C" + mid + "," + py + " " + mid + "," + y + " " + x + "," + y;
  }
  return s;
}
function spark(values) {
  const max = Math.max(1, ...values);
  return `<span class="spark-bars" aria-hidden="true">${values.map((v) => `<i style="height:${4 + (v / max) * 22}px"></i>`).join("")}</span>`;
}
function counts(rows, ds, fn) {
  return ds.map((d) => rows.filter((r) => fn(r, d)).length);
}
function metrics(rows) {
  const ds = dates(7),
    last = ds[0],
    added = rows.filter((r) => r.created.slice(0, 10) >= last).length;
  const types = [
    [
      "全部需求",
      rows.length,
      "list",
      "blue",
      "近 7 天新增",
      added,
      counts(rows, ds, (r, d) => r.created.slice(0, 10) === d),
      "all",
    ],
    [
      "进行中",
      rows.filter((r) => ["已排期", "开发中"].includes(r.status)).length,
      "activity",
      "purple",
      "其中开发中",
      rows.filter((r) => r.status === "开发中").length,
      counts(
        rows,
        ds,
        (r, d) =>
          ["已排期", "开发中"].includes(r.status) &&
          r.events.some((e) => e.at.slice(0, 10) === d),
      ),
      "active",
    ],
    [
      "待业务验收",
      rows.filter((r) => r.status === "待验收").length,
      "clipboard",
      "amber",
      "涉及项目",
      new Set(rows.filter((r) => r.status === "待验收").map((r) => r.project))
        .size,
      counts(
        rows,
        ds,
        (r, d) => r.status === "待验收" && r.updated.slice(0, 10) === d,
      ),
      "accept",
    ],
    [
      "已完成",
      rows.filter((r) => r.status === "已完成").length,
      "checkCircle",
      "green",
      "近 7 天完成",
      rows.filter((r) =>
        r.events.some(
          (e) => e.text === "验收通过" && e.at.slice(0, 10) >= last,
        ),
      ).length,
      counts(rows, ds, (r, d) =>
        r.events.some((e) => e.text === "验收通过" && e.at.slice(0, 10) === d),
      ),
      "done",
    ],
  ];
  return (
    '<div class="metrics">' +
    types
      .map(
        ([title, n, ico, c, sub, val, values, key]) =>
          '<button class="metric" data-act="metric" data-val="' +
          key +
          '"><span class="metric-label">' +
          mini(ico, c) +
          title +
          "</span><strong>" +
          n +
          '</strong><span class="metric-caption">' +
          sub +
          " <b>" +
          val +
          "</b> " +
          (key === "accept" ? "个" : "项") +
          '</span><span class="spark-box ' +
          c +
          '">' +
          spark(values) +
          "</span></button>",
      )
      .join("") +
    "</div>"
  );
}
export function chart(rows, n, w) {
  let ds = dates(n);
  const lines = [
    counts(rows, ds, (r, d) => r.created.startsWith(d)),
    counts(rows, ds, (r, d) =>
      r.events.some((e) => e.text === "验收通过" && e.at.startsWith(d)),
    ),
  ];
  const largest = Math.max(4, ...lines.flat()),
    step = Math.ceil(largest / 4),
    max = step * 4;
  const h = 158,
    l = 24,
    rt = 12,
    top = 9,
    bottom = 24,
    y = (v) => h - bottom - (v / max) * (h - top - bottom),
    x = (i) => l + ((w - l - rt) * (i + 0.5)) / n;
  let grid = Array.from(
    { length: 5 },
    (_, i) =>
      '<line x1="' +
      l +
      '" x2="' +
      (w - rt) +
      '" y1="' +
      y(i * step) +
      '" y2="' +
      y(i * step) +
      '"/><text x="' +
      (l - 9) +
      '" y="' +
      (y(i * step) + 4) +
      '" text-anchor="end">' +
      i * step +
      "</text>",
  ).join("");
  const labels = ds
    .map((d, i) =>
      n === 7 || i % 5 === 0 || i === n - 1
        ? '<text x="' +
          x(i) +
          '" y="' +
          (h - 4) +
          '" text-anchor="middle">' +
          dateShort(d) +
          "</text>"
        : "",
    )
    .join("");
  const col = Math.max(2, Math.min(30, ((w - l - rt) / n) * 0.46));
  const bars = lines[0]
    .map(
      (v, i) =>
        `<rect x="${x(i) - col / 2}" y="${y(v)}" width="${col}" height="${y(0) - y(v)}" rx="3" fill="#c8b6f5"/>`,
    )
    .join("");
  const dots =
    n === 7
      ? lines[1]
          .map(
            (v, i) =>
              `<circle cx="${x(i)}" cy="${y(v)}" r="3.3" fill="white" stroke="#7145bd" stroke-width="2"/>`,
          )
          .join("")
      : "";
  const path = smooth(lines[1].map((v, i) => [x(i), y(v)]));
  const paths =
    bars +
    `<path d="${path}" fill="none" stroke="#7145bd" stroke-width="2.5" vector-effect="non-scaling-stroke"/>` +
    dots;
  return (
    '<svg role="img" aria-label="近 ' +
    n +
    ' 天新增与完成需求数量趋势图" viewBox="0 0 ' +
    w +
    " " +
    h +
    '" preserveAspectRatio="none"><g class="chart-grid">' +
    grid +
    "</g>" +
    labels +
    paths +
    ds
      .map(
        (d, i) =>
          '<rect class="chart-hit" data-chart-tip="' +
          d +
          "  ·  新增 " +
          lines[0][i] +
          " 项  ·  完成 " +
          lines[1][i] +
          ' 项" x="' +
          (l + (i * (w - l - rt)) / n) +
          '" y="0" width="' +
          (w - l - rt) / n +
          '" height="' +
          (h - bottom) +
          '" fill="transparent"><title>' +
          d +
          " 新增 " +
          lines[0][i] +
          " 完成 " +
          lines[1][i] +
          "</title></rect>",
      )
      .join("") +
    "</svg><output hidden></output>"
  );
}
export function todoRow(t, ctx) {
  return (
    '<button class="todo-row" data-act="detail" data-id="' +
    t.r.id +
    '" data-tab="' +
    esc(t.tab || "summary") +
    '">' +
    mini(t.shape, t.color) +
    '<span class="todo-info"><strong>' +
    esc(t.title) +
    "</strong><small>" +
    esc(t.verb) +
    "<i>·</i>" +
    t.r.id +
    "</small></span>" +
    icon("right", 15) +
    "</button>"
  );
}
export function table(rows, ctx, limit = 100) {
  if (!rows.length)
    return empty("没有匹配的需求", "调整筛选条件，或提交一条新需求。");
  return (
    '<div class="table-wrap"><table><thead><tr><th>需求名称</th><th>所属项目</th><th>当前状态</th><th>优先级</th><th>跟进负责人</th><th>交付日期</th></tr></thead><tbody>' +
    rows
      .slice(0, limit)
      .map((r) => {
        const u = ctx.user(r.owner),
          p = ctx.project(r.project);
        return (
          '<tr data-act="detail" data-id="' +
          r.id +
          '"><td><a class="row-title" href="#req/' +
          r.id +
          '">' +
          esc(r.title) +
          '</a><small class="code">' +
          r.id +
          '</small></td><td><span class="project-label"><i class="project-dot ' +
          p.color +
          '"></i>' +
          esc(p.name) +
          "</span></td><td>" +
          badge(r.status) +
          '</td><td><span class="priority p' +
          { 高: 3, 普通: 2, 低: 1 }[r.priority] +
          '"><i><b></b><b></b><b></b></i>' +
          r.priority +
          '</span></td><td><span class="person">' +
          avatar(u, true) +
          (u ? esc(u.name) : "待接单") +
          '</span></td><td class="number">' +
          (r.due ? dateShort(r.due) : "—") +
          "</td></tr>"
        );
      })
      .join("") +
    "</tbody></table></div>"
  );
}
export function dashboard(ctx) {
  const { rows, ui } = ctx,
    tasks = todos(rows, ctx.data.me);
  const seen = new Set(),
    distinct = tasks.filter((t) => !seen.has(t.verb) && seen.add(t.verb));
  const preview = [
    ...distinct,
    ...tasks.filter((t) => !distinct.includes(t)),
  ].slice(0, 3);
  return (
    metrics(rows) +
    '<div class="insights"><section class="panel trend"><div class="panel-head"><h2>需求流转趋势</h2><div class="segment">' +
    [7, 30]
      .map(
        (d) =>
          '<button data-act="range" data-val="' +
          d +
          '" class="' +
          (ui.days === d ? "on" : "") +
          '">近 ' +
          d +
          " 天</button>",
      )
      .join("") +
    '</div></div><div class="legend"><span><i></i>新增需求</span><span><i></i>完成需求</span></div>' +
    '<div class="chart-wrap"></div>' +
    '</section><section class="panel todo"><div class="panel-head"><h2>我的待办 <em>' +
    tasks.length +
    "</em></h2>" +
    btn("todos", "查看全部 " + icon("right", 14), "text") +
    '</div><div class="todo-list">' +
    (preview.length
      ? preview.map((t) => todoRow(t, ctx)).join("")
      : empty("当前待办已处理完毕")) +
    '</div></section></div><section class="panel recent"><div class="panel-head"><h2>近期需求</h2>' +
    btn("all", "全部需求 " + icon("right", 14), "text") +
    "</div>" +
    table(rows, ctx, 5) +
    "</section>"
  );
}
