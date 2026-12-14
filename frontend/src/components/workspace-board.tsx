import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Kanban,
  List,
  Search,
  X,
} from "lucide-react";
import { buildRoleGroups } from "../lib/role-queues";
import { exportRequestsCsv, getHandoff, isRiskRequest } from "../lib/workflow-rules";
import type { AppStateData, PageKey } from "../types/demand";
import { KanbanBoard } from "./kanban-board";
import { RequestTable } from "./request-table";

interface WorkspaceBoardProps {
  data: AppStateData;
  currentPage: PageKey;
  selectedProject: string;
  viewMode: "list" | "kanban";
  onViewModeChange: (mode: "list" | "kanban") => void;
  onSelectRequest: (id: string, tab?: string) => void;
  onQuickCommand: (id: string, cmd: string, item?: number) => void;
}

export function WorkspaceBoard({
  data,
  currentPage,
  selectedProject,
  viewMode,
  onViewModeChange,
  onSelectRequest,
  onQuickCommand,
}: WorkspaceBoardProps) {
  const [boardKey, setBoardKey] = useState<string>("auto");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [onlyRisk, setOnlyRisk] = useState(false);
  const [sortBy, setSortBy] = useState<"updated" | "due" | "priority">("updated");
  const [pageSize, setPageSize] = useState<number>(15);
  const [pageNum, setPageNum] = useState<number>(1);

  // 切换不同角色工作台时重置分组与页码
  useEffect(() => {
    setBoardKey("auto");
    setPageNum(1);
  }, [currentPage]);

  const projectRows = useMemo(
    () => data.requests.filter((r) => !selectedProject || r.project === selectedProject),
    [data.requests, selectedProject],
  );

  const config = useMemo(() => buildRoleGroups(data, currentPage), [data, currentPage]);

  const counts = useMemo(
    () => config.groups.map((g) => ({ ...g, count: projectRows.filter(g.test).length })),
    [config.groups, projectRows],
  );

  const activeGroupKey = useMemo(() => {
    if (boardKey !== "auto") return boardKey;
    const priorityMatch = counts.find((c) => c.key === config.defaultKey && c.count > 0);
    if (priorityMatch) return priorityMatch.key;
    const firstNonEmpty = counts.find((c) => c.count > 0);
    return firstNonEmpty ? firstNonEmpty.key : "all";
  }, [boardKey, counts, config.defaultKey]);

  const activeGroup = counts.find((g) => g.key === activeGroupKey);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const prioWeight: Record<string, number> = { 高: 3, 普通: 2, 低: 1 };

    return projectRows
      .filter((r) => {
        if (activeGroup && !activeGroup.test(r)) return false;
        if (statusFilter && r.status !== statusFilter) return false;
        if (priorityFilter && r.priority !== priorityFilter) return false;
        if (onlyRisk && !isRiskRequest(r)) return false;
        if (q) {
          const pName = data.projects.find((p) => p.id === r.project)?.name || "";
          const ownerName = data.users.find((u) => u.id === r.owner)?.name || "";
          const actorName = getHandoff(r, data.users, data.projects).actor;
          const haystack = `${r.id} ${r.title} ${pName} ${ownerName} ${actorName}`.toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === "due") {
          if (!a.due && !b.due) return b.updated.localeCompare(a.updated);
          if (!a.due) return 1;
          if (!b.due) return -1;
          return a.due.localeCompare(b.due);
        }
        if (sortBy === "priority") {
          const diff = (prioWeight[b.priority] || 0) - (prioWeight[a.priority] || 0);
          return diff !== 0 ? diff : b.updated.localeCompare(a.updated);
        }
        return b.updated.localeCompare(a.updated) || b.id.localeCompare(a.id);
      });
  }, [projectRows, activeGroup, statusFilter, priorityFilter, onlyRisk, query, sortBy, data]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(pageNum, totalPages);
  const pagedRows =
    viewMode === "list"
      ? filtered.slice((safePage - 1) * pageSize, safePage * pageSize)
      : filtered;

  const hasFilters = Boolean(query || statusFilter || priorityFilter || onlyRisk);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">{config.title}</h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">{config.subtitle}</p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex p-0.5 rounded-lg bg-slate-200/70 border border-slate-200">
            <button
              type="button"
              onClick={() => onViewModeChange("list")}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer ${
                viewMode === "list" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <List className="h-3.5 w-3.5" />列表
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange("kanban")}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer ${
                viewMode === "kanban" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Kanban className="h-3.5 w-3.5" />看板
            </button>
          </div>

          <button
            type="button"
            onClick={() => exportRequestsCsv(filtered, data)}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 transition cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-slate-500" />导出 CSV
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <button
          type="button"
          data-act="board"
          data-val="all"
          aria-pressed={activeGroupKey === "all"}
          onClick={() => {
            setBoardKey("all");
            setPageNum(1);
          }}
          className={`p-3.5 rounded-xl border text-left transition cursor-pointer ${
            activeGroupKey === "all"
              ? "bg-indigo-50/70 border-indigo-300 ring-1 ring-indigo-500/20"
              : "bg-white border-slate-200 hover:border-slate-300"
          }`}
        >
          <div className="text-xs font-medium text-slate-500">全部可见</div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{projectRows.length}</div>
          <div className="text-[11px] text-slate-400 mt-1">当前筛选范围总单数</div>
        </button>

        {counts.map((card) => {
          const active = activeGroupKey === card.key;
          return (
            <button
              key={card.key}
              type="button"
              data-act="board"
              data-val={card.key}
              aria-pressed={active}
              onClick={() => {
                setBoardKey(card.key);
                setPageNum(1);
              }}
              className={`metric-card p-3.5 rounded-xl border text-left transition cursor-pointer ${
                active
                  ? "bg-indigo-50/70 border-indigo-300 ring-1 ring-indigo-500/20"
                  : "bg-white border-slate-200 hover:border-slate-300"
              }`}
            >
              <div className="metric-label text-xs font-medium text-slate-500 flex items-center justify-between">
                <span>{card.label}</span>
                {card.key === "late" && card.count > 0 && <span className="h-2 w-2 rounded-full bg-rose-500" />}
              </div>
              <div className="metric-num text-2xl font-bold text-slate-900 tabular-nums mt-1">{card.count}</div>
              <div className="text-[11px] text-slate-400 mt-1 truncate">{card.hint}</div>
            </button>
          );
        })}
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="p-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
            <div className="relative w-full sm:w-64">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="list-query"
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPageNum(1);
                }}
                placeholder="搜索名称、单号或人员..."
                className="w-full h-8 pl-8 pr-3 rounded-lg border border-slate-200 bg-slate-50/60 focus:bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <select
              aria-label="按状态筛选"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPageNum(1);
              }}
              className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 focus:outline-none focus:border-indigo-500"
            >
              <option value="">全部状态</option>
              {data.statuses.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>

            <select
              aria-label="按优先级筛选"
              value={priorityFilter}
              onChange={(e) => {
                setPriorityFilter(e.target.value);
                setPageNum(1);
              }}
              className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 focus:outline-none focus:border-indigo-500"
            >
              <option value="">全部优先级</option>
              <option value="高">高优先级</option>
              <option value="普通">普通</option>
              <option value="低">低</option>
            </select>

            <button
              type="button"
              onClick={() => {
                setOnlyRisk((v) => !v);
                setPageNum(1);
              }}
              className={`inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border text-xs font-medium transition cursor-pointer ${
                onlyRisk ? "bg-rose-50 border-rose-200 text-rose-700" : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
              }`}
            >
              <AlertTriangle className="h-3.5 w-3.5" />仅看风险
            </button>

            {hasFilters && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setStatusFilter("");
                  setPriorityFilter("");
                  setOnlyRisk(false);
                  setPageNum(1);
                }}
                className="inline-flex items-center gap-1 h-8 px-2 text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />重置
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="inline-flex items-center gap-1 text-xs text-slate-500">
              <ArrowUpDown className="h-3.5 w-3.5" />排序
            </span>
            <select
              aria-label="排序方式"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as "updated" | "due" | "priority")}
              className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 focus:outline-none focus:border-indigo-500"
            >
              <option value="updated">最近更新</option>
              <option value="due">交付日期 (由近到远)</option>
              <option value="priority">优先级 (由高到低)</option>
            </select>
          </div>
        </div>

        {viewMode === "list" ? (
          <>
            <RequestTable rows={pagedRows} data={data} onSelect={onSelectRequest} onQuickCommand={onQuickCommand} />
            <div className="px-4 py-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
              <div className="flex items-center gap-3">
                <span className="tabular-nums">
                  共 <strong className="text-slate-800">{filtered.length}</strong> 条 · 当前显示{" "}
                  {filtered.length ? (safePage - 1) * pageSize + 1 : 0}–{Math.min(safePage * pageSize, filtered.length)}
                </span>
                <select
                  aria-label="每页条数"
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPageNum(1);
                  }}
                  className="h-7 px-2 rounded border border-slate-200 bg-white text-xs text-slate-600"
                >
                  <option value={15}>15 条/页</option>
                  <option value={30}>30 条/页</option>
                  <option value={50}>50 条/页</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPageNum((p) => Math.max(1, p - 1))}
                  className="h-7 w-7 grid place-items-center rounded-md border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  aria-label="上一页"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <span className="px-2 tabular-nums font-medium text-slate-700">
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPageNum((p) => Math.min(totalPages, p + 1))}
                  className="h-7 w-7 grid place-items-center rounded-md border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  aria-label="下一页"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="p-3.5 bg-slate-50/50">
            <KanbanBoard rows={filtered} data={data} onSelect={onSelectRequest} onQuickCommand={onQuickCommand} />
          </div>
        )}
      </div>
    </div>
  );
}
