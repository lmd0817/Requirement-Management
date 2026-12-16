import { useRef, useState, type FormEvent } from "react";
import { Copy, Eye, EyeOff, RefreshCw } from "lucide-react";
import { MIN_PASSWORD_LENGTH, ApiError, apiRequest } from "../lib/api-client";
import { getUserRoles } from "../lib/workflow-rules";
import type { ProjectItem, RoleName, UserItem } from "../types/demand";
import { AdminDialog, AdminError, inputCls, primary, secondary } from "./admin-dialog";
import { AdminUserWork, type WorkAction } from "./admin-user-work";

const ROLE_OPTIONS: { value: RoleName; label: string; hint: string }[] = [
  { value: "业务提交人", label: "业务人员", hint: "提需求、补资料、核对验收" },
  { value: "交付负责人", label: "开发人员", hint: "接单评估、拆任务、交付开发" },
  { value: "项目负责人", label: "项目负责人", hint: "指派排期、审批变更、管基线" },
  { value: "系统管理员", label: "系统管理员", hint: "管理平台用户与项目配置" },
];

export type AdminUserModal =
  | { type: "create" }
  | { type: "edit" | "reset" | WorkAction; user: UserItem };

const titles = {
  create: "新建平台账号",
  edit: "编辑用户",
  reset: "重置密码",
  handover: "工作交接",
  recover: "恢复办理",
  suspend: "紧急停用",
  toggle: "切换账号状态",
};

function randomPassword() {
  // 字母表正好 64 个字符，每个字符取 6 位随机数。
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  return Array.from(crypto.getRandomValues(new Uint8Array(20)), (v) => alphabet[v & 63]).join("");
}

function PasswordField({ issued, initial, value, onChange }: {
  issued: boolean;
  initial: boolean;
  value: string;
  onChange: (value: string) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [shown, setShown] = useState(false);
  const [hint, setHint] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setHint("已复制密码，请仅交付给本人。");
    } catch {
      setShown(true);
      requestAnimationFrame(() => { ref.current?.focus(); ref.current?.select(); });
      setHint("浏览器未允许复制，请手动复制选中的密码。");
    }
  }

  return (
    <div className="rounded-xl bg-slate-50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor="admin-password" className="text-xs font-semibold text-slate-700">
          {initial ? "初始密码" : "新密码"}{!issued && `（${MIN_PASSWORD_LENGTH} 至 128 位）*`}
        </label>
        {issued
          ? <button type="button" onClick={copy} className={secondary + " bg-white"}><Copy className="size-3.5" />复制密码</button>
          : <button type="button" onClick={() => {
            onChange(randomPassword());
            setHint("已生成 20 位密码，保存成功后可复制。");
          }} className={secondary + " bg-white"}><RefreshCw className="size-3.5" />随机生成</button>}
      </div>
      <div className="relative">
        <input ref={ref} name="password" id="admin-password" type={shown ? "text" : "password"} autoComplete="new-password"
          className={inputCls + " pr-10 font-mono"} value={value} readOnly={issued} required minLength={MIN_PASSWORD_LENGTH} maxLength={128}
          placeholder="手动填写或随机生成" onChange={(e) => { onChange(e.target.value); setHint(""); }} />
        <button type="button" aria-label={shown ? "隐藏密码" : "显示密码"} onClick={() => setShown(!shown)}
          className="absolute right-0 top-0 grid size-9 place-items-center text-slate-600">
          {shown ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
      <p role="status" className="mt-1.5 text-xs leading-5 text-slate-600">
        {hint || (issued ? "请通过安全渠道交给本人，关闭此窗口后无法再次查看密码。" : "保存成功后可一次性查看和复制。")}
      </p>
    </div>
  );
}

export function AdminUserModalDialog({ modal, meId, users, projects, onClose, onRefresh, onToast }: {
  modal: AdminUserModal;
  meId: string;
  users: UserItem[];
  projects: ProjectItem[];
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onToast: (message: string) => void;
}) {
  const user = modal.type === "create" ? undefined : modal.user;
  const [roles, setRoles] = useState<string[]>(() => user ? getUserRoles(user) : ["业务提交人"]);
  const [requireChange, setRequireChange] = useState(true);
  const [password, setPassword] = useState("");
  const [issued, setIssued] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const self = user?.id === meId;
  const create = modal.type === "create";
  const reset = modal.type === "reset";

  async function save(path: string, body: Record<string, unknown>, message: string) {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const result = await apiRequest<{ username?: string }>(path ? "admin/users/" + path : "admin/users", body);
      if (create || reset) {
        setIssued(result.username || user?.username || user?.id || String(body.username));
      } else {
        onClose();
        onToast(message);
      }
      await onRefresh().catch(() => onToast("操作已生效，请刷新页面查看最新信息。"));
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        onToast(e.message + "。请核对最新资料后重试。");
        onClose();
        await onRefresh().catch(() => onToast("请刷新后重新核对用户信息。"));
      } else {
        setError(e instanceof Error ? e.message : "操作失败，请重试。");
      }
    } finally {
      setSaving(false);
    }
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!reset && !roles.length) return setError("请至少选择一个平台角色。");
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    const credentials = { password, mustChangePassword: requireChange };
    if (create) {
      void save("", { ...fields, roles, ...credentials }, "新账号已创建");
    } else if (user) {
      const current = { id: user.id, version: user.version };
      if (reset) void save("reset-password", { ...current, ...credentials }, "密码已重置");
      else void save("update", { ...fields, ...current, roles, active: user.active !== false }, "用户信息和角色已更新");
    }
  }

  if (issued) return (
    <AdminDialog title={create ? "新账号已创建" : "密码已重置"} busy={false} onClose={onClose}>
      <div className="p-5 space-y-4">
        <p className="text-sm break-all">登录账号　<strong>{issued}</strong></p>
        <PasswordField issued initial={create} value={password} onChange={setPassword} />
        {requireChange && <p className="text-xs text-slate-600">用户下次登录须修改密码。</p>}
        <div className="text-right"><button className={primary} onClick={onClose}>完成</button></div>
      </div>
    </AdminDialog>
  );

  return (
    <AdminDialog title={titles[modal.type] + (user ? " · " + user.name : "")} busy={saving} onClose={onClose}>
      {modal.type !== "create" && modal.type !== "edit" && modal.type !== "reset" ? (
        <AdminUserWork action={modal.type} user={modal.user} projects={projects} users={users} isSelf={self}
          saving={saving} error={error} save={save} onClose={onClose} />
      ) : (
        <form onSubmit={submit}>
          <fieldset disabled={saving} className="p-4 sm:p-6 space-y-4 text-xs font-medium text-slate-700">
            {create && <label className="block">登录账号 *
              <input name="username" required minLength={2} maxLength={32} autoComplete="off" placeholder="小写字母或数字开头，支持点、下划线和短横线" className={inputCls} />
            </label>}
            {!reset && <>
              <div className="grid sm:grid-cols-2 gap-3">
                <label>姓名 *<input name="name" required defaultValue={user?.name} maxLength={40} className={inputCls} /></label>
                <label>所属部门或团队 *<input name="team" required defaultValue={user?.team} maxLength={40} className={inputCls} /></label>
              </div>
              <fieldset className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <legend className="mb-1.5">承担角色（可多选）*</legend>
                {ROLE_OPTIONS.map(({ value, label, hint }) => {
                  const checked = roles.includes(value);
                  return (
                    <label key={value} className={`flex items-start gap-2 p-2.5 rounded-xl border cursor-pointer ${checked ? "bg-indigo-50 border-indigo-300" : "border-slate-200"}`}>
                      <input type="checkbox" checked={checked} disabled={self && value === "系统管理员"} className="mt-0.5"
                        onChange={() => setRoles(checked ? roles.filter((r) => r !== value) : [...roles, value])} />
                      <span><strong className="block text-slate-900">{label}</strong>
                        <span className="text-slate-500 text-[11px] font-normal">{hint}</span>
                      </span>
                    </label>
                  );
                })}
              </fieldset>
            </>}
            {reset && <p className="text-amber-700">重置账号 {user?.username} 的密码将使该用户的在线会话失效。</p>}
            {(create || reset) && <>
              <PasswordField issued={false} initial={create} value={password} onChange={setPassword} />
              <label className="flex gap-2 items-center">
                <input type="checkbox" checked={requireChange} onChange={(e) => setRequireChange(e.target.checked)} />
                要求用户下次登录时修改密码
              </label>
            </>}
            <AdminError error={error} />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} className={secondary}>取消</button>
              <button type="submit" className={primary}>{saving ? "保存中…" : "确认保存"}</button>
            </div>
          </fieldset>
        </form>
      )}
    </AdminDialog>
  );
}
