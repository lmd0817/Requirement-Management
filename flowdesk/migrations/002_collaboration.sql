-- 旧项目和已导入数据保持原流程。发布只改变后续单据的模板与时限。
ALTER TABLE projects
    ALTER COLUMN owner DROP NOT NULL,
    ALTER COLUMN manager DROP NOT NULL,
    ADD COLUMN mode TEXT NOT NULL DEFAULT 'legacy'
        CHECK (mode IN ('legacy', 'direct', 'pool', 'managed')),
    ADD COLUMN members JSONB NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(members) = 'array'),
    ADD COLUMN proxy TEXT REFERENCES users(id),
    ADD COLUMN proxy_until TEXT NOT NULL DEFAULT '',
    ADD COLUMN hours INTEGER NOT NULL DEFAULT 24 CHECK (hours BETWEEN 1 AND 720),
    ADD COLUMN transfer_hours INTEGER NOT NULL DEFAULT 24 CHECK (transfer_hours BETWEEN 1 AND 720),
    ADD COLUMN history JSONB NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(history) = 'array'),
    ADD CONSTRAINT projects_mode_roles CHECK (
        (mode <> 'legacy' OR owner IS NOT NULL)
        AND (mode NOT IN ('legacy', 'managed') OR manager IS NOT NULL)
        AND (mode = 'legacy' OR jsonb_array_length(members) > 0)
        AND (proxy IS NULL OR (manager IS NOT NULL AND manager <> proxy AND proxy_until <> ''))
    );

CREATE INDEX requests_biz_owner ON requests ((body ->> 'bizOwner'));
