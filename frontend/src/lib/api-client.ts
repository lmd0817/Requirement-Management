import type { AppStateData } from "../types/demand";

const TOKEN_KEY = "flowdesk.token";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function getToken(): string {
  return sessionStorage.getItem(TOKEN_KEY) || "";
}

export function setToken(token: string): void {
  if (token) sessionStorage.setItem(TOKEN_KEY, token);
  else sessionStorage.removeItem(TOKEN_KEY);
}

/** 统一请求封装, 自动携带 Bearer Token 并识别 401/409 状态 */
export async function apiRequest<T>(
  url: string,
  payload?: Record<string, unknown>,
  onUnauthorized?: () => void,
): Promise<T> {
  const token = getToken();
  const resp = await fetch("/api/" + url, {
    method: payload ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + token,
      ...(payload ? { "Content-Type": "application/json" } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });

  const json = await resp.json().catch(() => ({ error: "服务响应格式异常" }));
  if (!resp.ok) {
    if (resp.status === 401 && url !== "session" && onUnauthorized) {
      onUnauthorized();
    }
    throw new ApiError(json.error || "请求失败, 请稍后重试", resp.status);
  }
  return json as T;
}

export async function fetchWorkspaceState(
  onUnauthorized?: () => void,
): Promise<AppStateData> {
  return apiRequest<AppStateData>("state", undefined, onUnauthorized);
}

export async function downloadAttachment(
  fileId: string,
  fileName: string,
): Promise<void> {
  const resp = await fetch("/api/files/" + encodeURIComponent(fileId), {
    headers: { Authorization: "Bearer " + getToken() },
  });
  if (!resp.ok) throw new ApiError("附件读取失败", resp.status);
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

export async function fetchPreviewBlobUrl(fileId: string): Promise<string> {
  const resp = await fetch("/api/files/" + encodeURIComponent(fileId) + "?inline=1", {
    headers: { Authorization: "Bearer " + getToken() },
  });
  if (!resp.ok) throw new ApiError("附件预览读取失败", resp.status);
  const blob = await resp.blob();
  return URL.createObjectURL(blob);
}

export async function downloadBackupFile(filename: string): Promise<void> {
  const resp = await fetch("/api/admin/backup/" + encodeURIComponent(filename), {
    headers: { Authorization: "Bearer " + getToken() },
  });
  if (!resp.ok) throw new ApiError("备份下载失败", resp.status);
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
