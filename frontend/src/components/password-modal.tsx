import React, { useState } from "react";
import { KeyRound, ShieldAlert, X } from "lucide-react";
import { apiRequest, MIN_PASSWORD_LENGTH } from "../lib/api-client";

export function PasswordModal({
  forced = false,
  onClose,
  onUnauthorized,
  onSuccess,
}: {
  forced?: boolean;
  onClose: () => void;
  onUnauthorized: () => void;
  onSuccess: () => Promise<void>;
}) {
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setError("");
    if (newPassword.length < MIN_PASSWORD_LENGTH || newPassword.length > 128) {
      setError(`新密码长度应为 ${MIN_PASSWORD_LENGTH} 至 128 个字符`);
      return;
    }
    if (oldPassword === newPassword) {
      setError("新密码不能与当前密码相同");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("两次输入的新密码不一致");
      return;
    }
    setSaving(true);
    try {
      await apiRequest("password", { oldPassword, newPassword }, onUnauthorized);
      setOldPassword("");
      setNewPassword("");
      setConfirmPassword("");
      try {
        await onSuccess();
      } catch {
        setError("密码已修改，工作台加载失败。请刷新页面或使用新密码重新登录。");
        return;
      }
      if (!forced) onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "密码修改失败");
    } finally {
      setSaving(false);
    }
  }

  const cls =
    "w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
        onClick={() => {
          if (!forced) onClose();
        }}
      />
      <section role="dialog" aria-modal="true" className="relative bg-white rounded-2xl border border-slate-200 shadow-2xl z-10 w-full max-w-md overflow-hidden">
        <header className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            {forced ? <ShieldAlert className="h-4 w-4 text-amber-600" /> : <KeyRound className="h-4 w-4 text-indigo-600" />}
            <h2 className="text-base font-bold text-slate-900">
              {forced ? "首次登录安全改密" : "修改登录密码"}
            </h2>
          </div>
          {!forced && (
            <button type="button" onClick={onClose} className="h-8 w-8 grid place-items-center rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer">
              <X className="h-4 w-4" />
            </button>
          )}
        </header>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {forced && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800">
              管理员要求您在首次登录或密码重置后设置个人新密码, 修改完成后即可正常使用工作台。
            </div>
          )}
          <div>
            <label htmlFor="old-password" className="block text-xs font-semibold text-slate-700 mb-1">当前密码 *</label>
            <input id="old-password" name="oldPassword" autoComplete="current-password" type="password" required value={oldPassword} onChange={(e) => setOldPassword(e.target.value)} className={cls} />
          </div>
          <div>
            <label htmlFor="new-password" className="block text-xs font-semibold text-slate-700 mb-1">新密码（{MIN_PASSWORD_LENGTH} 至 128 位）*</label>
            <input id="new-password" name="newPassword" autoComplete="new-password" type="password" required minLength={MIN_PASSWORD_LENGTH} maxLength={128} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className={cls} />
          </div>
          <div>
            <label htmlFor="confirm-password" className="block text-xs font-semibold text-slate-700 mb-1">确认新密码 *</label>
            <input id="confirm-password" name="confirmPassword" autoComplete="new-password" type="password" required minLength={MIN_PASSWORD_LENGTH} maxLength={128} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className={cls} />
          </div>

          {error && <p role="alert" className="text-xs text-rose-600 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{error}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="h-9 px-4 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 cursor-pointer">
              {forced ? "退出登录" : "取消"}
            </button>
            <button type="submit" disabled={saving} className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer">
              {saving ? "保存中..." : "确认修改"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
