import React, { useCallback, useEffect, useState } from "react";
import { BellRing, Database, Download, HardDrive, Send } from "lucide-react";
import { ApiError, apiRequest, downloadBackupFile } from "../lib/api-client";

interface SystemSettings {
  version: number;
  webhookEnabled: boolean;
  webhookUrl: string;
  externalUploads: boolean;
}

interface BackupEntry {
  name: string;
  size: number;
  modified: string;
}

export function AdminSettingsPage({ demo, onToast }: { demo: boolean; onToast: (msg: string) => void }) {
  const [storage, setStorage] = useState<"loading" | "failed" | "sqlite" | "postgresql">("loading");
  const legacy = storage === "sqlite";
  const [settings, setSettings] = useState<SystemSettings>({
    version: 0,
    webhookEnabled: false,
    webhookUrl: "",
    externalUploads: false,
  });
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [testing, setTesting] = useState(false);
  const [backingUp, setBackingUp] = useState(false);

  const load = useCallback(async () => {
    setStorage("loading");
    try {
      const res = await apiRequest<{ database?: string; settings: SystemSettings; backups: BackupEntry[] }>("admin/settings");
      setSettings(res.settings);
      setConflict(false);
      setBackups(res.backups);
      setStorage(demo && res.database !== "postgresql" ? "sqlite" : "postgresql");
    } catch {
      setStorage("failed");
    }
  }, [demo]);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (saving || conflict) return;
    setSaving(true);
    try {
      const { webhookEnabled, webhookUrl, version } = settings;
      const res = await apiRequest<{ ok: true; settings: SystemSettings }>(
        "admin/settings", legacy ? { ...settings } : { webhookEnabled, webhookUrl, version },
      );
      setSettings(res.settings);
      onToast("系统运维配置已保存");
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) setConflict(true);
      else onToast(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  async function testWebhook() {
    setTesting(true);
    try {
      const result = await apiRequest<{ acknowledged: boolean }>("admin/webhook-test", { webhookUrl: settings.webhookUrl });
      onToast(result.acknowledged ? "机器人已受理，请到群内核对实际送达" : "地址已连通，未识别到受理回执，请到群内核对");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Webhook 测试失败");
    } finally {
      setTesting(false);
    }
  }

  async function triggerBackup() {
    setBackingUp(true);
    try {
      const res = await apiRequest<{ name: string; backups: BackupEntry[] }>("admin/backup", {});
      setBackups(res.backups);
      onToast(`热备份已生成: ${res.name}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "备份失败");
    } finally {
      setBackingUp(false);
    }
  }

  if (storage === "failed") return (
    <p role="alert" className="text-sm text-slate-600">
      运维配置加载失败。<button className="text-indigo-600 underline" onClick={load}>重试</button>
    </p>
  );
  if (storage === "loading") return <p role="status" className="text-sm text-slate-500">正在加载运维配置…</p>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">运维与通知设置</h1>
        <p className="text-xs sm:text-sm text-slate-500 mt-1">
          {legacy ? "配置企业群机器人推送、附件存储模式与 SQLite 热备份。" : "配置企业群机器人推送，查看附件存储和备份方式。"}
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <form onSubmit={saveSettings} className="lg:col-span-6 bg-white rounded-xl border border-slate-200 p-5 space-y-5">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <BellRing className="h-4 w-4 text-indigo-600" />
            <span>Webhook 群消息推送</span>
          </div>

          <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
            <span className="text-xs">
              <strong className="block text-slate-900">启用关键节点推送</strong>
              <span className="text-slate-500">保存后推送新需求、下期转单、提交验收、验收退回、变更申请与评估。测试会实际发送一条消息，失败不影响办理。</span>
            </span>
            <input
              type="checkbox"
              disabled={saving}
              checked={settings.webhookEnabled}
              onChange={(e) => setSettings((s) => ({ ...s, webhookEnabled: e.target.checked }))}
              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
          </label>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              飞书 / 钉钉 / 企业微信机器人 Webhook URL
            </label>
            <div className="flex gap-2">
              <input
                type="url"
                disabled={saving}
                value={settings.webhookUrl}
                onChange={(e) => setSettings((s) => ({ ...s, webhookUrl: e.target.value }))}
                placeholder="https://open.feishu.cn/open-apis/bot/v2/hook/..."
                className="flex-1 h-9 px-3 rounded-lg border border-slate-200 text-xs focus:outline-none focus:border-indigo-500"
              />
              <button
                type="button"
                disabled={testing || !settings.webhookUrl}
                onClick={testWebhook}
                className="h-9 px-3 inline-flex items-center gap-1 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-50 text-xs font-medium text-slate-700 cursor-pointer shrink-0"
              >
                <Send className="h-3.5 w-3.5" />
                {testing ? "发送中" : "测试"}
              </button>
            </div>
          </div>

          {legacy && <div className="pt-4 border-t border-slate-100 space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <HardDrive className="h-4 w-4 text-indigo-600" />
              <span>附件存储策略</span>
            </div>
            <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
              <span className="text-xs">
                <strong className="block text-slate-900">新附件存入独立磁盘目录 (data/uploads)</strong>
                <span className="text-slate-500">避免数据库体积快速膨胀, 历史数据库内附件依然可正常下载</span>
              </span>
              <input
                type="checkbox"
                disabled={saving}
                checked={settings.externalUploads}
                onChange={(e) => setSettings((s) => ({ ...s, externalUploads: e.target.checked }))}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
            </label>
          </div>}

          {conflict && (
            <div role="alert" className="rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 p-3 space-y-2">
              <p>其他管理员已更新配置。请先保留需要的修改，再刷新并核对最新配置后提交。</p>
              <button type="button" className="underline cursor-pointer" onClick={load}>放弃本次修改并刷新配置</button>
            </div>
          )}
          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={saving || conflict}
              className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold cursor-pointer"
            >
              {saving ? "保存中..." : "保存配置"}
            </button>
          </div>
        </form>

        {!legacy ? (
          <section className="lg:col-span-6 bg-white rounded-xl border border-slate-200 p-5 space-y-4 text-sm text-slate-600">
            <h2 className="flex items-center gap-2 font-bold text-slate-900">
              <Database className="h-4 w-4 text-indigo-600" />PostgreSQL 数据与备份
            </h2>
            <p>需求、讨论和附件一起保存在 PostgreSQL 中，数据库备份包含附件内容。</p>
            <p>整库备份与恢复由部署环境的运维人员执行。需要恢复数据时，请联系运维人员并提供项目、单号和目标时间。</p>
          </section>
        ) : (
        <section className="lg:col-span-6 bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Database className="h-4 w-4 text-indigo-600" />
              <span>SQLite 在线热备份</span>
            </div>
            <button
              type="button"
              disabled={backingUp}
              onClick={triggerBackup}
              className="h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              {backingUp ? "备份中..." : "立即热备份"}
            </button>
          </div>
          <p className="text-xs text-slate-500">
            此备份只包含 SQLite 数据库，外置附件需另行备份。
          </p>

          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
            {backups.length ? (
              backups.map((b) => (
                <div key={b.name} className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs bg-white">
                  <div className="min-w-0">
                    <div className="font-mono font-medium text-slate-800 truncate">{b.name}</div>
                    <div className="text-[11px] text-slate-400 tabular-nums mt-0.5">
                      {Math.max(1, Math.round(b.size / 1024))} KB · {b.modified.slice(0, 19).replace("T", " ")}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => downloadBackupFile(b.name)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 hover:bg-slate-50 text-slate-700 cursor-pointer shrink-0"
                  >
                    <Download className="h-3.5 w-3.5 text-indigo-600" />下载
                  </button>
                </div>
              ))
            ) : (
              <div className="py-8 text-center text-xs text-slate-400">暂无备份快照, 点击右上角立即生成</div>
            )}
          </div>
        </section>
        )}
      </div>
    </div>
  );
}
