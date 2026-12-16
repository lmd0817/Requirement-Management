-- 首次安装仅创建空工作区。用户和项目由开通流程或显式导入创建。
CREATE TABLE users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    roles TEXT NOT NULL DEFAULT '[]',
    team TEXT NOT NULL,
    color TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0, 1)),
    created_at TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0)
);

CREATE TABLE accounts (
    username TEXT PRIMARY KEY,
    actor TEXT NOT NULL UNIQUE REFERENCES users(id) DEFERRABLE INITIALLY DEFERRED,
    salt BYTEA NOT NULL,
    verifier BYTEA NOT NULL
);

CREATE TABLE sessions (
    token TEXT PRIMARY KEY,
    actor TEXT NOT NULL REFERENCES users(id),
    expires_at BIGINT NOT NULL
);
CREATE INDEX sessions_actor ON sessions (actor);
CREATE INDEX sessions_expiry ON sessions (expires_at);

CREATE TABLE login_failures (
    username TEXT PRIMARY KEY,
    fails INTEGER NOT NULL DEFAULT 0,
    locked_until BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    color TEXT NOT NULL,
    team TEXT NOT NULL,
    owner TEXT NOT NULL REFERENCES users(id),
    manager TEXT NOT NULL REFERENCES users(id),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    scope_version INTEGER NOT NULL DEFAULT 1 CHECK (scope_version > 0)
);

-- 保留历史 JSON 记录。生成列与业务正文同步，便于按项目筛选并阻止误删。
CREATE TABLE requests (
    id TEXT PRIMARY KEY,
    body JSONB NOT NULL CHECK ((body ->> 'id') IS NOT DISTINCT FROM id),
    project_id TEXT GENERATED ALWAYS AS (body ->> 'project') STORED NOT NULL REFERENCES projects(id)
);
CREATE INDEX requests_project_status ON requests (project_id, (body ->> 'status'));
CREATE INDEX requests_author ON requests ((body ->> 'author'));
CREATE INDEX requests_owner ON requests ((body ->> 'owner'));
CREATE INDEX requests_tasks ON requests USING gin ((body -> 'tasks') jsonb_path_ops);

CREATE TABLE baselines (
    id TEXT PRIMARY KEY,
    body JSONB NOT NULL CHECK ((body ->> 'id') IS NOT DISTINCT FROM id),
    project_id TEXT GENERATED ALWAYS AS (body ->> 'project') STORED NOT NULL REFERENCES projects(id)
);
CREATE INDEX baselines_project ON baselines (project_id);

CREATE TABLE files (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    data BYTEA NOT NULL
);

CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE revision (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    value BIGINT NOT NULL
);
INSERT INTO revision (id, value) VALUES (1, 1);

CREATE TABLE counters (
    kind TEXT PRIMARY KEY,
    value BIGINT NOT NULL CHECK (value >= 0)
);
INSERT INTO counters (kind, value) VALUES ('request', 1000), ('baseline', 0);

CREATE TABLE idempotency (
    actor TEXT NOT NULL REFERENCES users(id),
    key TEXT NOT NULL,
    digest TEXT NOT NULL,
    request_id TEXT NOT NULL REFERENCES requests(id) DEFERRABLE INITIALLY DEFERRED,
    PRIMARY KEY (actor, key)
);

CREATE TABLE audit_log (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    target TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_time ON audit_log (created_at);
