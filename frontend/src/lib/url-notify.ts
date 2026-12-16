import { getNextStep } from "./workflow-rules";
import type { AppStateData, PageKey } from "../types/demand";

const READ_KEY = "flowdesk.read_map";
const DESKTOP_KEY = "flowdesk.desktop_notify";

export function parseHashRoute(hashStr: string): {
  reqId?: string;
  page?: PageKey;
  project?: string;
  view?: "list" | "kanban";
} {
  const raw = decodeURIComponent(hashStr.replace(/^#/, ""));
  if (raw.startsWith("req/")) {
    return { reqId: raw.slice(4) };
  }
  const [pathPart, queryPart] = raw.split("?");
  const params = new URLSearchParams(queryPart || "");
  const view = params.get("view") === "kanban" ? "kanban" : params.get("view") === "list" ? "list" : undefined;
  return {
    page: (pathPart || undefined) as PageKey | undefined,
    project: params.get("project") ?? undefined,
    view,
  };
}

export function buildHashUrl(
  page: PageKey,
  project: string,
  viewMode: "list" | "kanban",
): string {
  const params = new URLSearchParams();
  if (project) params.set("project", project);
  if (viewMode === "kanban") params.set("view", "kanban");
  const qs = params.toString();
  return "#" + page + (qs ? "?" + qs : "");
}

export function loadReadMap(user: string): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(`${READ_KEY}.${user}`) || "{}") || {};
  } catch {
    return {};
  }
}

export function saveReadMap(user: string, map: Record<string, string>): void {
  try {
    localStorage.setItem(`${READ_KEY}.${user}`, JSON.stringify(map));
  } catch {
    // 忽略隐私模式写入限制
  }
}

export function loadDesktopNotify(): boolean {
  try {
    return typeof Notification !== "undefined" && Notification.permission === "granted"
      && localStorage.getItem(DESKTOP_KEY) === "1";
  } catch {
    return false;
  }
}

export function saveDesktopNotify(enabled: boolean): void {
  try {
    localStorage.setItem(DESKTOP_KEY, enabled ? "1" : "0");
  } catch {
    // 忽略隐私模式写入限制
  }
}

export function todoKeys(data: AppStateData) {
  const keys = new Set<string>();
  for (const r of data.requests) {
    const s = getNextStep(r, data.me);
    if (s.cmd || s.tab === "tasks") {
      keys.add([r.id, s.cmd || s.tab, s.item, r.transfer?.at, r.rounds?.length].join("/"));
    }
  }
  return keys;
}

export function notifyDesktopIfPermitted(title: string, body: string): void {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  try {
    new Notification(title, { body });
  } catch {
    // 忽略部分浏览器禁止后台弹窗
  }
}
