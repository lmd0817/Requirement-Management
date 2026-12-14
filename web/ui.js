export const paths = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.4"/><rect x="14" y="3" width="7" height="7" rx="1.4"/><rect x="3" y="14" width="7" height="7" rx="1.4"/><rect x="14" y="14" width="7" height="7" rx="1.4"/>',
  inbox: '<path d="m3 14 3-9h12l3 9v5H3z"/><path d="M3 14h5l2 3h4l2-3h5"/>',
  layers: '<path d="m3 7 9-5 9 5-9 5zM3 12l9 5 9-5M3 17l9 5 9-5"/>',
  folder:
    '<path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  branch:
    '<circle cx="6" cy="5" r="2.5"/><circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M6 7.5v9M6 15c8 0 12-2 12-6.5"/>',
  baseline: '<path d="M5 3h11l3 3v15H5z"/><path d="M15 3v5h4M8 12h8M8 16h5"/>',
  home: '<path d="m3 10 9-7 9 7M5 9v11h14V9M9 20v-6h6v6"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  bell: '<path d="M5 16c2-2 2-4 2-7a5 5 0 0 1 10 0c0 3 0 5 2 7l1 1H4zM10 20a2 2 0 0 0 4 0"/>',
  chev: '<path d="m7 10 5 5 5-5"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  left: '<path d="m15 6-6 6 6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  panel: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  building:
    '<path d="M4 21h16M5 21V6l9-3v18M14 9h5v12M8 8h2m-2 4h2m-2 4h2m8-3h-2"/>',
  list: '<rect x="4" y="4" width="16" height="17" rx="2"/><path d="M8 9h8M8 13h8m-8 4h5"/>',
  activity: '<path d="M2 12h5l3-7 4 14 3-7h5"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M9 2h6m-3 6v5l3 2"/>',
  checkCircle: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  clipboard:
    '<path d="M8 5H6a2 2 0 0 0-2 2v13h16V7a2 2 0 0 0-2-2h-2"/><rect x="8" y="3" width="8" height="4" rx="1"/><path d="m8 13 3 3 5-6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  users:
    '<circle cx="9" cy="8" r="3"/><path d="M2 20a7 7 0 0 1 14 0M16 5a3 3 0 0 1 0 6m2 3a5 5 0 0 1 4 5"/>',
  calendar:
    '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-14 4h4"/>',
  chart: '<path d="M3 3v17h18M6 15l4-5 4 2 6-7"/>',
  filter: '<path d="M3 6h18M6 12h12m-9 6h6"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  up: '<path d="m5 16 5-6 4 3 5-7m-5 0h5v5"/>',
  dot: '<circle cx="12" cy="12" r="2"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  flag: '<path d="M5 21V4c5-4 9 4 15 0v11c-6 4-10-4-15 0"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1"/>',
  file: '<path d="M5 3h9l5 5v13H5zM14 3v6h5"/>',
  pin: '<path d="m9 4 11 11-5 1-3 4-8-8 4-3zM8 16l-5 5"/>',
  link: '<path d="m9 15 6-6m-3-2 2-2a4 4 0 0 1 6 6l-3 3m-5 3-2 2a4 4 0 0 1-6-6l3-3"/>',
  swap: '<path d="M3 7h16l-3-3m5 13H5l3 3"/>',
  target:
    '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  book: '<path d="M3 5c3-1 6-1 9 1 3-2 6-2 9-1v14c-3-1-6-1-9 1-3-2-6-2-9-1zM12 6v14"/>',
  grip: '<path d="M5 7h14m-14 5h14m-14 5h10"/>',
};
export function icon(name, size = 18) {
  return (
    '<svg aria-hidden="true" width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' +
    (paths[name] || paths.list) +
    "</svg>"
  );
}
export const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
export const tone = (s) =>
  ({
    已提交: "gray",
    评估中: "purple",
    待补充: "amber",
    已排期: "blue",
    开发中: "cyan",
    待验收: "amber",
    已完成: "green",
    暂缓: "gray",
    未采纳: "rose",
    待评估: "purple",
    待决策: "amber",
    本期增加: "green",
    放到下期: "blue",
    维持原约定: "gray",
  })[s] || "blue";
export const badge = (s) =>
  '<span class="badge ' + tone(s) + '"><i></i>' + esc(s) + "</span>";
export const mini = (i, c) =>
  '<span class="mini ' + c + '">' + icon(i, 18) + "</span>";
export const avatar = (u, small = false) =>
  u
    ? '<span aria-hidden="true" class="avatar ' +
      u.color +
      (small ? " small" : "") +
      '">' +
      esc(u.name.at(-1)) +
      "</span>"
    : "";
export const options = (items, selected) =>
  items
    .map((v) => {
      let [id, label] = Array.isArray(v) ? v : [v, v];
      return (
        '<option value="' +
        esc(id) +
        '" ' +
        (id === selected ? "selected" : "") +
        ">" +
        esc(label) +
        "</option>"
      );
    })
    .join("");
export const dateShort = (s) => (s ? s.slice(5, 10).replace("-", "/") : "—");
export const dt = (s) => (s ? s.slice(0, 16).replace("T", " ") : "—");
export function dayKey(d = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(
    d,
  );
}
export function dates(n) {
  let d = new Date(dayKey() + "T12:00:00+08:00");
  return Array.from({ length: n }, (_, i) =>
    dayKey(new Date(+d - (n - 1 - i) * 86400000)),
  );
}
export const btn = (act, label, kind = "", extra = "") =>
  '<button type="button" class="btn ' +
  kind +
  '" data-act="' +
  act +
  '" ' +
  extra +
  ">" +
  label +
  "</button>";
export const empty = (msg, desc = "") =>
  '<div class="empty">' +
  mini("inbox", "gray") +
  "<b>" +
  esc(msg) +
  "</b>" +
  (desc ? "<span>" + esc(desc) + "</span>" : "") +
  "</div>";
export const field = (label, input, wide = false) =>
  '<label class="field ' +
  (wide ? "wide" : "") +
  '"><span>' +
  label +
  "</span>" +
  input +
  "</label>";
export const input = (key, value = "", type = "text", req = true) =>
  '<input name="' +
  key +
  '" type="' +
  type +
  '" value="' +
  esc(value) +
  '" ' +
  (req ? "required" : "") +
  " " +
  (type === "text" ? 'maxlength="100"' : "") +
  ">";
export const area = (key, value = "", placeholder = "", required = true) =>
  '<textarea name="' +
  key +
  '" ' +
  (required ? "required" : "") +
  ' rows="3" maxlength="1800" placeholder="' +
  esc(placeholder) +
  '">' +
  esc(value) +
  "</textarea>";
export const sel = (key, items, chosen = "", req = true) =>
  '<select name="' +
  key +
  '" ' +
  (req ? "required" : "") +
  ">" +
  options(items, chosen) +
  "</select>";
export const NEXT = {
  已提交: "接收团队接单",
  评估中: "确认验收条件与排期",
  待补充: "提交人补充业务资料",
  已排期: "负责人启动开发",
  开发中: "完成交付任务并提请验收",
  待验收: "提交人核对交付结果",
  已完成: "验收已通过",
  暂缓: "项目负责人重新评估",
  未采纳: "查看处理说明",
};
export const PAGES = {
  home: "工作台概览",
  requests: "业务需求中心",
  team: "团队处理台",
  projects: "项目工作台",
  scope: "项目范围",
  changes: "变更记录",
  baselines: "范围基线",
};
export const NAV = [
  ["home", "grid"],
  ["requests", "inbox"],
  ["team", "layers"],
  ["projects", "folder"],
  ["changes", "branch"],
  ["baselines", "baseline"],
];
