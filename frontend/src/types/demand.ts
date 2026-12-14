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
  | "admin_settings";

export interface UserItem {
  id: string;
  name: string;
  role: RoleName;
  roles?: RoleName[];
  team: string;
  color: string;
  active?: boolean;
  mustChangePassword?: boolean;
  pendingWorkCount?: number;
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
  name: string;
  color: string;
  team: string;
  owner: string;
  manager: string;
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
  status: "待评估" | "待决策" | "本期增加" | "放到下期" | "维持原约定";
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
