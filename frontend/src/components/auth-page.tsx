import React, { useState } from "react";
import { ArrowRight, FolderKanban, Inbox, Layers, Shield, ShieldCheck } from "lucide-react";
import { apiRequest, setToken } from "../lib/api-client";

interface AuthPageProps {
  demo: boolean;
  initialNotice?: string;
  onSuccess: () => Promise<void>;
}

const DEMO_USERS = [
  {
    account: "business",
    role: "业务人员",
    person: "苏晴 · 财务部",
    desc: "提交业务需求、补充说明并核对验收结果",
    Icon: Inbox,
  },
  {
    account: "delivery",
    role: "开发人员",
    person: "陈思远 · 数据产品组",
    desc: "接单评估标准、拆分内部任务与提交交付物",
    Icon: Layers,
  },
  {
    account: "project",
    role: "项目负责人",
    person: "林知远 · 项目管理部",
    desc: "指派跟进、排期承诺、审批变更与范围基线",
    Icon: FolderKanban,
  },
  {
    account: "admin",
    role: "系统管理员",
    person: "系统管理员 · 系统运维部",
    desc: "管理平台用户账号、角色权限与项目配置",
    Icon: Shield,
  },
];

export function AuthPage({ demo, initialNotice = "", onSuccess }: AuthPageProps) {
  const requested = demo ? new URLSearchParams(location.search).get("account") : null;
  const matched = DEMO_USERS.find((u) => u.account === requested)?.account || "";
  const [username, setUsername] = useState(matched);
  const [password, setPassword] = useState("");
  const [error, setError] = useState(initialNotice);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError("");
    try {
      const res = await apiRequest<{ token: string }>("session", {
        username,
        password,
      });
      setToken(res.token);
      await onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : "登录失败, 请重试");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="h-16 bg-white/80 backdrop-blur-md border-b border-slate-200 px-6 lg:px-12 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <img src="/mark.svg" alt="" className="h-7 w-7" />
          <span className="text-lg font-bold tracking-tight text-slate-900">Flowdesk</span>
          <span className="h-4 w-px bg-slate-200 mx-1" />
          <span className="text-xs font-medium text-slate-500">企业需求与交付协同工作台</span>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
          <ShieldCheck className="h-4 w-4 text-indigo-600" />
          {demo ? "演示工作区" : "企业工作区"}
        </span>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className={`w-full ${demo ? "max-w-4xl grid grid-cols-1 md:grid-cols-12" : "max-w-md"} bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden`}>
          <section className="md:col-span-7 p-8 sm:p-10">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">登录工作台</h1>
            <p className="text-sm text-slate-500 mt-1.5">
              请输入管理员分配的账号和密码。
            </p>

            <form id="signin-form" onSubmit={handleSubmit} className="mt-7 space-y-5">
              <div>
                <label htmlFor="login-username" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  账号
                </label>
                <input
                  name="username"
                  id="login-username"
                  required
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={80}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={demo ? "请输入账号或选择体验角色" : "请输入登录账号"}
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 transition"
                />
              </div>

              <div>
                <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  密码
                </label>
                <input
                  name="password"
                  id="login-password"
                  type="password"
                  required
                  autoComplete="current-password"
                  maxLength={256}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="请输入登录密码"
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 transition"
                />
              </div>

              {error && (
                <p
                  role="alert"
                  className="text-xs text-rose-600 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2"
                >
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-10 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-medium transition shadow-xs cursor-pointer"
              >
                {submitting ? "正在验证..." : "登录"}
              </button>
            </form>
          </section>

          {demo && <aside className="md:col-span-5 bg-slate-50/80 border-t md:border-t-0 md:border-l border-slate-200 p-7 sm:p-8 flex flex-col justify-center">
            <h2 className="text-sm font-semibold text-slate-900">快速体验账号</h2>
            <p className="text-xs text-slate-500 mt-1 mb-4">
              点击角色卡可填入内置账号。多个标签页或设备可同时登录不同账号测试协作。
            </p>
            <div className="space-y-2.5">
              {DEMO_USERS.map(({ account, role, person, desc, Icon }) => {
                const active = username === account;
                return (
                  <button
                    key={account}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setUsername(account);
                      setPassword("");
                      const pwInput = document.querySelector<HTMLInputElement>(
                        '#signin-form [name="password"]',
                      );
                      pwInput?.focus();
                    }}
                    className={`w-full flex items-start gap-3 p-3 rounded-xl border text-left transition cursor-pointer ${
                      active
                        ? "bg-indigo-50/70 border-indigo-300 ring-1 ring-indigo-500/20"
                        : "bg-white border-slate-200/80 hover:border-slate-300 hover:bg-white"
                    }`}
                  >
                    <span
                      className={`h-8 w-8 rounded-lg grid place-items-center shrink-0 ${
                        active ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="flex items-center justify-between">
                        <strong className="text-xs font-semibold text-slate-900">{role}</strong>
                        <code className="text-[11px] font-mono text-slate-400">{account}</code>
                      </span>
                      <span className="block text-[11px] text-slate-500 mt-0.5">{person}</span>
                      <span className="block text-[11px] text-slate-400 mt-0.5 line-clamp-1">
                        {desc}
                      </span>
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-slate-300 self-center shrink-0" />
                  </button>
                );
              })}
            </div>
          </aside>}
        </div>
      </main>
    </div>
  );
}
