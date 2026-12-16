import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft, ChevronLeft, ChevronRight, Download, Kanban, List, Search, SlidersHorizontal, X,
} from "lucide-react";
import { buildRoleGroups } from "../lib/role-queues";
import { exportRequestsCsv, getOpenChange, isRiskRequest } from "../lib/workflow-rules";
import type { AppStateData, PageKey, RequestRecord } from "../types/demand";
import { BoardPreview } from "./board-preview";
import { KanbanBoard } from "./kanban-board";
import { RequestTable } from "./request-table";
import { EmptyState } from "./ui-badges";
import { modeLabel } from "./work-status";

interface WorkspaceBoardProps {
  data: AppStateData;
  currentPage: PageKey;
  selectedProject: string;
  viewMode: "list" | "kanban";
  onViewModeChange: (mode: "list" | "kanban") => void;
  onSelectRequest: (id: string, tab?: string) => void;
  onQuickCommand: (id: string, cmd: string, item?: number) => void;
}

const initial = {
  query: "", stage: "", state: "", owner: "", priority: "", attention: "", sort: "risk",
};
const priority = { 高: 3, 普通: 2, 低: 1 };
const selectStyle = "min-w-0 max-w-full h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700 focus:border-indigo-500";
const pagerStyle = "grid size-8 cursor-pointer place-items-center rounded-md border border-slate-200 bg-white hover:bg-slate-50 disabled:cursor-default disabled:opacity-40";

function attentionRank(r: RequestRecord) {
  if (r.presentation.ended) return 6;
  if (r.presentation.flags.some(f => f.key === "overdue" || f.key === "blocked")) return 0;
  if (isRiskRequest(r)) return 1;
  if (r.presentation.flags.some(f => f.key === "returned")) return 2;
  if (getOpenChange(r)) return 3;
  return r.actions.includes(r.nextStep.action) ? 4 : 5;
}

export function WorkspaceBoard(props: WorkspaceBoardProps) {
  return <Board key={JSON.stringify([props.currentPage, props.selectedProject, props.data.me])} {...props} />;
}

function Board({
  data, currentPage, selectedProject, viewMode, onViewModeChange, onSelectRequest, onQuickCommand,
}: WorkspaceBoardProps) {
  const [group, setGroup] = useState("all");
  const [filters, setFilters] = useState(initial);
  const [more, setMore] = useState(false);
  const [pageSize, setPageSize] = useState(15);
  const [pageNum, setPageNum] = useState(1);
  const [fromStage, setFromStage] = useState<string | null>(null);
  const [expanded, setExpanded] = useState("");
  const [activeId, setActiveId] = useState("");
  const [previewing, setPreviewing] = useState(false);
  const results = useRef<HTMLDivElement>(null);
  const { titles, fixed, states, prefs } = data.display;
  const config = useMemo(() => buildRoleGroups(data, currentPage), [data, currentPage]);

  // 角色页只从后端已授权的单据中收窄范围。业务交接后原提交人仍可追踪。
  const projects = useMemo(() => new Map(data.projects.map(p => [p.id, p])), [data.projects]);
  const projectRows = useMemo(() => data.requests.filter(r => {
    if (selectedProject && r.project !== selectedProject) return false;
    if (currentPage === "requests") return r.author === data.me || r.bizOwner === data.me;
    if (currentPage === "projects") return projects.get(r.project)?.effectiveManager === data.me;
    return true;
  }), [data.requests, data.me, currentPage, selectedProject, projects]);

  const owners = useMemo(() => {
    const ids = new Set(projectRows.map(r => r.owner));
    return data.users.filter(u => ids.has(u.id));
  }, [projectRows, data.users]);

  const matches = useMemo(() => {
    const q = filters.query.trim().toLowerCase();
    const names = new Map(data.users.map(u => [u.id, u.name]));
    return projectRows.filter(r => {
      const view = r.presentation;
      if (filters.stage && view.title !== filters.stage) return false;
      if (filters.state && view.state !== filters.state) return false;
      if (filters.priority && r.priority !== filters.priority) return false;
      if (filters.owner && (r.owner || "-") !== filters.owner) return false;
      if (filters.attention === "risk" && !isRiskRequest(r)) return false;
      if (filters.attention === "change" && !getOpenChange(r)) return false;
      if (filters.attention === "returned" && !view.flags.some(f => f.key === "returned")) return false;
      if (filters.attention === "any" && !view.flags.length) return false;
      if (!q) return true;
      const people = [
        r.author, r.bizOwner, r.owner, r.nextStep.actor,
        ...r.tasks.map(t => t.owner),
        ...r.changes.flatMap(c => [c.author, c.assessor, c.decider]),
        ...(r.rounds || []).flatMap(round => [round.who, round.result?.who]),
      ];
      return [
        r.id, r.title, projects.get(r.project)?.name, modeLabel(r.mode),
        view.title, view.state, view.label, r.nextStep.label,
        ...view.flags.map(f => f.label), ...people.map(id => names.get(id || "")),
      ].some(value => value?.toLowerCase().includes(q));
    });
  }, [data.users, projectRows, projects, filters]);

  const groups = useMemo(() => [
    { key: "all", label: "全部可见", count: matches.length, hint: "符合当前筛选的全部需求" },
    ...config.groups.map(g => ({ ...g, count: matches.filter(g.test).length })),
  ], [config, matches]);

  const rows = useMemo(() => {
    const current = config.groups.find(g => g.key === group);
    const result = current ? matches.filter(current.test) : matches.slice();
    const ranks = new Map<RequestRecord, number>();
    if (filters.sort === "risk") for (const r of result) ranks.set(r, attentionRank(r));
    return result.sort((a, b) => {
      const recent = b.updated.localeCompare(a.updated) || b.id.localeCompare(a.id);
      if (filters.sort === "updated") return recent;
      if (filters.sort === "priority") return priority[b.priority] - priority[a.priority] || recent;
      const due = (a.due || "9999").localeCompare(b.due || "9999");
      if (filters.sort === "due") return due || recent;
      return ranks.get(a)! - ranks.get(b)! || due || recent;
    });
  }, [config, group, matches, filters.sort]);

  const activeIndex = activeId ? rows.findIndex(r => r.id === activeId) : -1;
  const active = rows[activeIndex];
  const siblings = viewMode === "kanban" && active
    ? rows.filter(r => r.presentation.title === active.presentation.title) : rows;
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = active ? Math.floor(activeIndex / pageSize) + 1 : Math.min(pageNum, pages);
  const start = (page - 1) * pageSize;
  const extraCount = [filters.owner, filters.priority, filters.attention, filters.sort !== "risk"].filter(Boolean).length;
  const hasFilters = !!(filters.query || filters.stage || filters.state || extraCount || group !== "all");

  useEffect(() => {
    // 一次轮询可能让原单退出当前范围；预览不能继续显示旧副本。
    if (!active && activeId) {
      setPreviewing(false);
      setActiveId("");
    }
  }, [active, activeId]);

  function resetPage(n = 1) {
    setPageNum(n);
    setActiveId("");
    setPreviewing(false);
  }

  function update(key: keyof typeof initial, value: string) {
    if (key === "stage") setFromStage(null);
    setFilters(prev => ({ ...prev, [key]: value }));
    resetPage();
  }

  function reset() {
    setGroup("all");
    setFilters(initial);
    setFromStage(null);
    setExpanded("");
    setMore(false);
    resetPage();
  }

  function switchView(mode: WorkspaceBoardProps["viewMode"]) {
    if (mode === viewMode) return;
    if (mode === "kanban") {
      if (fromStage !== null) update("stage", fromStage);
      if (active) setExpanded(active.presentation.title);
    }
    onViewModeChange(mode);
  }

  function drill(title: string) {
    setFromStage(filters.stage);
    setFilters(prev => ({ ...prev, stage: title }));
    setExpanded(title);
    resetPage();
    onViewModeChange("list");
  }

  function preview(id: string) {
    setActiveId(id);
    setPreviewing(true);
  }

  function closePreview() {
    setPreviewing(false);
    if (active) {
      setPageNum(page);
      setExpanded(active.presentation.title);
    }
    requestAnimationFrame(() => {
      const button = results.current?.querySelector<HTMLButtonElement>('[data-active="true"] [data-preview-id], [data-preview-id][data-active="true"]');
      button?.focus({ preventScroll: true });
      button?.scrollIntoView({ block: "nearest" });
    });
  }

  function turn(n: number) {
    resetPage(n);
    results.current?.scrollIntoView({ block: "start" });
  }

  return (
    <div className="board-workspace min-w-0 space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">{config.title}</h1>
          <p className="mt-1 text-xs text-slate-500 sm:text-sm">
            {data.projects.length ? config.subtitle : "暂无可用项目，请联系管理员配置接收项目与团队。"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-200/70 p-0.5">
            {(["list", "kanban"] as const).map(mode => (
              <button key={mode} type="button" onClick={() => switchView(mode)}
                aria-pressed={viewMode === mode}
                className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 text-xs font-medium text-slate-600 transition aria-pressed:bg-white aria-pressed:text-slate-900 aria-pressed:shadow-2xs">
                {mode === "list" ? <><List className="size-4" />列表</> : <><Kanban className="size-4" />看板</>}
              </button>
            ))}
          </div>
          <button type="button" disabled={!rows.length} onClick={() => exportRequestsCsv(rows, data)}
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            <Download className="size-4" />导出 CSV
          </button>
        </div>
      </div>
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="board-groups grid grid-cols-2 gap-1 border-b border-slate-100 p-2">
          {groups.map(card => (
            <button key={card.key} type="button" data-act="board" data-val={card.key}
              title={card.hint} aria-pressed={group === card.key} onClick={() => { setGroup(card.key); resetPage(); }}
              className={`${card.key !== "all" ? "metric-card " : ""}flex min-w-0 cursor-pointer items-center justify-between gap-1 rounded-lg px-3 py-2 text-xs text-slate-600 transition hover:bg-slate-50 aria-pressed:bg-indigo-50 aria-pressed:text-indigo-800`}>
              <span className="metric-label font-medium">{card.label}</span>
              <span className="metric-num text-base font-semibold tabular-nums">{card.count}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 p-3">
          <div className="relative min-w-0 basis-56 grow">
            <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
            <input id="list-query" type="search" value={filters.query} onChange={e => update("query", e.target.value)}
              aria-label="搜索看板" placeholder="搜索单号、标题或人员"
              className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50/60 pr-3 pl-9 text-xs text-slate-900 focus:border-indigo-500 focus:bg-white" />
          </div>
          <select aria-label="按阶段筛选" className={selectStyle} value={filters.stage} onChange={e => update("stage", e.target.value)}>
            <option value="">全部阶段</option>
            {[...new Set([...titles, ...fixed])].map(title => <option key={title}>{title}</option>)}
          </select>
          <select aria-label="按办理状态筛选" className={selectStyle} value={filters.state} onChange={e => update("state", e.target.value)}>
            <option value="">全部办理状态</option>
            {states.map(state => <option key={state} value={state}>{prefs.aliases[state] || state}</option>)}
          </select>
          <button type="button" aria-expanded={more} onClick={() => setMore(!more)}
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs text-slate-700 hover:bg-slate-50 aria-expanded:bg-indigo-50 aria-expanded:text-indigo-700">
            <SlidersHorizontal className="size-3.5" />更多筛选{extraCount ? ` · ${extraCount}` : ""}
          </button>
          {hasFilters && <button type="button" onClick={reset}
            className="inline-flex h-9 cursor-pointer items-center gap-1 px-2 text-xs text-slate-600 hover:text-indigo-700">
            <X className="size-3.5" />重置
          </button>}
          {more && (
            <div className="flex w-full flex-wrap items-center gap-2">
              <select className={selectStyle} aria-label="按开发跟进人筛选" value={filters.owner} onChange={e => update("owner", e.target.value)}>
                <option value="">全部开发</option>
                <option value="-">尚未指定开发</option>
                {owners.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
              <select className={selectStyle} aria-label="按优先级筛选" value={filters.priority} onChange={e => update("priority", e.target.value)}>
                <option value="">全部优先级</option>
                {Object.keys(priority).map(p => <option key={p} value={p}>{p}优先级</option>)}
              </select>
              <select className={selectStyle} aria-label="按风险及异常筛选" value={filters.attention} onChange={e => update("attention", e.target.value)}>
                <option value="">风险及异常</option>
                <option value="risk">仅看风险</option><option value="returned">验收退回</option>
                <option value="change">待定变更</option><option value="any">全部提醒</option>
              </select>
              <select className={selectStyle} aria-label="排序方式" value={filters.sort} onChange={e => update("sort", e.target.value)}>
                <option value="risk">风险优先</option><option value="updated">最近更新</option>
                <option value="due">承诺日升序</option><option value="priority">优先级降序</option>
              </select>
            </div>
          )}
        </div>
        <div ref={results} className="scroll-mt-16 rounded-b-xl border-t border-slate-100">
          {fromStage !== null && viewMode === "list" && (
            <div className="flex items-center gap-3 px-3 py-2 text-xs text-slate-600">
              <button type="button" onClick={() => switchView("kanban")}
                className="inline-flex min-h-8 cursor-pointer items-center gap-1 font-medium text-indigo-700">
                <ArrowLeft className="size-4" />返回分栏
              </button>
              <span>{filters.stage} · {rows.length} 条</span>
            </div>
          )}
          {!rows.length ? (
            <EmptyState title={projectRows.length ? "没有匹配的需求" : "当前范围暂无需求"}
              desc={hasFilters ? "尝试放宽筛选条件或切换分组。" : selectedProject ? "可切换至其他项目查看。" : undefined}
              action={hasFilters && <button type="button" className="cursor-pointer text-xs font-semibold text-indigo-700" onClick={reset}>清除筛选</button>} />
          ) : viewMode === "list" ? (
            <>
              <RequestTable rows={rows.slice(start, start + pageSize)} data={data} activeId={activeId}
                onPreview={preview} onSelect={onSelectRequest} onQuickCommand={onQuickCommand} />
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 p-3 text-xs text-slate-600">
                <span aria-live="polite" className="tabular-nums">
                  {start + 1}–{Math.min(start + pageSize, rows.length)} / 共 {rows.length} 条
                </span>
                <select aria-label="每页条数" className={selectStyle} value={pageSize}
                  onChange={e => { setPageSize(Number(e.target.value)); turn(1); }}>
                  {[15, 30, 50].map(n => <option key={n} value={n}>{n} 条/页</option>)}
                </select>
                <div className="flex items-center gap-1.5">
                  <button type="button" className={pagerStyle} aria-label="上一页" disabled={page === 1} onClick={() => turn(page - 1)}>
                    <ChevronLeft className="size-4" />
                  </button>
                  <select aria-label="跳到指定页" className={selectStyle} value={page} onChange={e => turn(Number(e.target.value))}>
                    {Array.from({ length: pages }, (_, i) => <option key={i} value={i + 1}>{i + 1} / {pages}</option>)}
                  </select>
                  <button type="button" className={pagerStyle} aria-label="下一页" disabled={page === pages} onClick={() => turn(page + 1)}>
                    <ChevronRight className="size-4" />
                  </button>
                </div>
              </div>
            </>
          ) : (
            <KanbanBoard rows={rows} data={data} activeId={activeId} onPreview={preview}
              expanded={previewing && active ? active.presentation.title : expanded}
              setExpanded={setExpanded} onDrill={drill} />
          )}
        </div>
      </div>
      {previewing && active && (
        <BoardPreview rows={siblings} index={siblings.indexOf(active)} data={data}
          onPreview={preview} onClose={closePreview}
          onSelect={(id, tab) => { setPreviewing(false); onSelectRequest(id, tab); }}
          onQuickCommand={(id, cmd, item) => { setPreviewing(false); onQuickCommand(id, cmd, item); }} />
      )}
    </div>
  );
}
