import React, { useCallback, useEffect, useState } from "react";
import { BellRing, Database, Download, HardDrive, Send } from "lucide-react";
import { apiRequest, downloadBackupFile } from "../lib/api-client";

interface SystemSettings {
  webhookEnabled: boolean;
  webhookUrl: string;
  externalUploads: boolean;
}

interface BackupEntry {
  name: string;
  size: number;
  modified: string;
}

export function AdminSettingsPage({ onToast }: { onToast: (msg: string) => void }) {
  const [settings, setSettings] = useState<SystemSettings>({
    webhookEnabled: false,
    webhookUrl: "",
    externalUploads: false,
  });
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [backingUp, setBackingUp] = useState(false);

  const load = useCallback(async () => {
    const res = await apiRequest<{ settings: SystemSettings; backups: BackupEntry[] }>("admin/settings");
    setSettings(res.settings);
    setBackups(res.backups);
  }, []);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest("admin/settings", settings as unknown as Record<string, unknown>);
      onToast("系统运维配置已保存");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  async function testWebhook() {
    setTesting(true);
    try {
      await apiRequest("admin/webhook-test", { webhookUrl: settings.webhookUrl });
      onToast("测试消息发送成功, 请查收群消息");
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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">运维与通知设置</h1>
        <p className="text-xs sm:text-sm text-slate-500 mt-1">
          配置企业群机器人推送、附件存储模式与 SQLite 在线一致性热备份。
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
              <span className="text-slate-500">提交新需求、提请验收、退回或变更申请时自动通知群聊</span>
            </span>
            <input
              type="checkbox"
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

          <div className="pt-4 border-t border-slate-100 space-y-3">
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
                checked={settings.externalUploads}
                onChange={(e) => setSettings((s) => ({ ...s, externalUploads: e.target.checked }))}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
            </label>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={saving}
              className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
            >
              {saving ? "保存中..." : "保存配置"}
            </button>
          </div>
        </form>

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
            基于 SQLite 原生在线备份接口生成一致性快照, 无需停机即可导出归档。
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
      </div>
    </div>
  );
}
