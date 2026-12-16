/** 后端 /api/state 及业务单据核心类型定义 */

export type RoleName = "业务提交人" | "交付负责人" | "项目负责人" | "系统管理员";

export type PageKey =
  | "requests"
  | "team"
  | "projects"
  | "scope"
  | "baselines"
  | "changes"
  | "home"
  | "admin_users"
  | "admin_projects"
  | "admin_display"
  | "admin_settings";

export type CollaborationMode = "direct" | "pool" | "managed" | "legacy";

export interface PhaseStyle {
  tone: string;
  icon: string;
}

export interface DisplayPrefs {
  phases: PhaseStyle[];
  aliases: Record<string, string>;
  nearDays: number;
  showProject: boolean;
  showDates: boolean;
  showPriority: boolean;
}

export interface DisplaySettings {
  version: number;
  prefs: DisplayPrefs;
  defaults: DisplayPrefs;
  states: string[];
  titles: string[];
  fixed: string[];
}

export interface Presentation extends PhaseStyle {
  phase: number;
  title: string;
  state: string;
  label: string;
  ended: boolean;
  stopped: boolean;
  flags: { key: string; label: string; tone: string }[];
}

export interface DeliveryRound {
  who: string;
  at: string;
  text: string;
  legacy?: boolean;
  due?: string;
  acceptance?: string;
  files?: AttachmentItem[];
  result?: { who: string; at: string; text: string; pass?: boolean; changed?: boolean };
}

export interface Workload {
  project: string;
  role: "biz" | "dev";
  requestIds: string[];
  targets: string[];
}


export interface UserItem {
  id: string;
  version?: number;
  name: string;
  role: RoleName;
  roles?: RoleName[];
  team: string;
  color: string;
  active?: boolean;
  mustChangePassword?: boolean;
  pendingWorkCount?: number;
  businessCount?: number;
  workloads?: Workload[];
  recoveryRequests?: { id: string; project: string; version: number; to: string; expires: string; reason: string }[];
  username?: string;
  activeSessions?: number;
  createdAt?: string;
}

export interface CommentItem {
  id: string;
  author: string;
  text: string;
  at: string;
  files?: AttachmentItem[];
}

export interface ProjectItem {
  id: string;
  version?: number;
  scopeVersion?: number;
  name: string;
  color: string;
  team: string;
  owner: string;
  manager: string;
  mode: CollaborationMode;
  members: string[];
  proxy: string;
  proxyUntil: string;
  hours: number;
  transferHours: number;
  effectiveManager: string;
  openCount?: number;
  leadRequiredCount?: number;
  history?: (Partial<ProjectItem> & { at?: string; by?: string })[];
}

export interface TaskItem {
  id: number;
  title: string;
  owner: string;
  done: boolean;
}

export interface SnapshotInfo {
  acceptance?: string;
  due?: string;
  title?: string;
  description?: string;
  scope?: boolean;
}

export interface ChangeRecord {
  id: number;
  author: string;
  proposal: string;
  reason: string;
  acceptance: string;
  status: "待评估" | "待业务确认" | "待决策" | "本期增加" | "放到下期" | "维持原约定" | "已撤回" | "已取消" | "已暂缓";
  kind?: "调整交付约定" | "暂停需求" | "取消需求";
  review?: string;
  nextId?: string;
  converted?: boolean;
  pastReason?: string;
  consent?: { who: string; at: string; choice: string; note: string };
  revisions?: (Partial<ChangeRecord> & { who: string; note: string })[];
  withdrawn?: string;
  withdrawalNote?: string;
  at: string;
  before?: SnapshotInfo;
  after?: SnapshotInfo;
  impact?: string;
  due?: string;
  assessor?: string;
  assessed?: string;
  decider?: string;
  decided?: string;
  decisionNote?: string;
  decisionBefore?: SnapshotInfo;
}

export interface EventRecord {
  actor: string;
  text: string;
  at: string;
  scopeChanged?: boolean;
}

export interface AttachmentItem {
  id: string;
  name: string;
}

export interface RequestRecord {
  id: string;
  title: string;
  project: string;
  author: string;
  owner: string;
  status: string;
  priority: "高" | "普通" | "低";
  description: string;
  acceptance: string;
  originalExpectation?: string;
  wanted: string;
  preferred: string;
  presentation: Presentation;
  nextStep: { actor: string; action: string; label: string };
  mode?: CollaborationMode;
  policyVersion?: number;
  assignedAt?: string;
  hours?: number;
  transferHours?: number;
  bizOwner?: string;
  review?: string;
  stoppedFrom?: string;
  pausedFrom?: string;
  cancelled?: boolean;
  resumeBiz?: string;
  resumeDev?: string;
  origin?: { id: string; change: number };
  rounds?: DeliveryRound[];
  proposal?: {
    who: string; at: string; acceptance: string; due: string; confirmed: boolean;
    begin: boolean; note: string; pastReason?: string; confirmedBy?: string; confirmedAt?: string;
  };
  transfer?: {
    from: string; to: string; who: string; at: string; reason: string; expires: string;
    recovery?: boolean; taskIds?: number[];
  };
  recovery?: { from: string; at: string };
  due: string;
  forecastDue?: string;
  note: string;
  reviewed?: boolean;
  scope: boolean;
  related: string;
  relatedProgress?: {
    status: string;
    due: string;
  };
  tasks: TaskItem[];
  changes: ChangeRecord[];
  events: EventRecord[];
  comments?: CommentItem[];
  attachments: AttachmentItem[];
  actions: string[];
  version: number;
  created: string;
  updated: string;
}

export interface BaselineSnapshotItem {
  id: string;
  title: string;
  acceptance: string;
  due: string;
  description?: string;
}

export interface BaselineRecord {
  id: string;
  project: string;
  name: string;
  at: string;
  owner: string;
  items: BaselineSnapshotItem[];
}

export interface AppStateData {
  workspaceVersion: number;
  clock?: string;
  display: DisplaySettings;
  platformVersion?: number;
  me: string;
  myUsername?: string;
  mustChangePassword?: boolean;
  users: UserItem[];
  projects: ProjectItem[];
  statuses: string[];
  requests: RequestRecord[];
  baselines: BaselineRecord[];
  pages: PageKey[];
  home: PageKey;
  canCreate: boolean;
  revision: number;
}
