'use strict';

// 项目索引固定。改名和调整团队均不改变历史需求的项目归属。
const Projects = (() => {
  const code = (i) => 'P-' + String(i + 1).padStart(3, '0');
  const canManage = () => role === 'admin' && enabled(actor, 'admin');
  const members = (team) => eligible('dev').filter((u) => team && u.team === team);
  const receivers = (i) =>
    db.coop
      ? eligible('dev').filter((u) => db.owners[i]?.members.includes(u.id))
      : members(db.owners[i]?.team);
  function label(i) {
    const p = db.owners[i];
    return p
      ? [db.projects[i], code(i), p.team, db.accounts[p.manager]?.name].filter(Boolean).join(' · ')
      : '未找到项目';
  }

  function row(i) {
    const p = db.owners[i];
    const candidates = receivers(i);
    const ready = candidates.some((a) => a.id === p.owner) && enabled(p.manager, 'lead');
    const count = db.list.filter((d) => d.project === i).length;
    const bases = db.snapshots.filter((s) => s.project === i).length;
    return `<article class="pj-row" data-project-id="${i}">
      <div class="pj-name">${folder(i)}
        <small><code>${code(i)}</code> · ${count} 条需求 · ${bases} 份基线</small>
      </div>
      <div><small>接收团队</small><b>${esc(p.team)}</b>
        <small class="${ready ? 'pj-ready' : 'pj-warn'}">${ready ? candidates.length + ' 人可接单' : '接单配置待修正'}</small></div>
      <div><small>默认开发负责人</small>${person(p.owner)}</div>
      <div><small>项目负责人</small>${person(p.manager)}</div>
      ${btn('rename:' + i, '编辑项目', 'outline')}
    </article>`;
  }

  function view() {
    if (!canManage()) return '<section>暂无项目管理权限</section>';
    if (db.coop) return ProjectSettings.view(code);
    return `<div class="titlebar"><div><h1>项目管理</h1>
        <p>团队成员均可认领新单，默认开发负责跟进。项目负责人可直接指派。</p></div>
        ${btn('projectNew', icon('plus') + '新建项目', 'primary')}</div>
      <section class="pj-list">${db.projects.map((_, i) => row(i)).join('') || empty('暂无项目', '请先配置项目负责人和交付团队。')}</section>`;
  }

  function open(i) {
    if (!canManage()) return toast('仅系统管理员可修改项目。');
    if (db.coop) return ProjectSettings.open(i, code);
    const isNew = !Number.isInteger(i);
    const index = isNew ? db.projects.length : i;
    const old = db.owners[index];
    if (!isNew && !old) return toast('未找到该项目，请重新打开项目管理。');
    const managers = eligible('lead');
    const teams = [...new Set(eligible('dev').map((a) => a.team))];
    const choices = (people, selected) =>
      people
        .map(
          (a) =>
            `<option value="${esc(a.id)}" ${a.id === selected ? 'selected' : ''}>${esc(a.name)} · ${esc(a.team)}（${esc(a.username)}）</option>`
        )
        .join('');
    const dlg = document.querySelector('#dialog');
    const preferredTeam = old?.team || db.owners[0]?.team || teams[0] || '';
    dlg.innerHTML = `<div class="pj-editor">
      <div class="section-head"><h2 id="pj-title">${isNew ? '新建' : '编辑'}项目　<code>${code(index)}</code></h2>
        ${btn('close', icon('x', 19), 'icon', '关闭')}</div>
      <form data-project-form>
        <label>项目名称<input name="name" required maxlength="50" value="${esc(db.projects[index] || '')}" placeholder="如 现场巡检"></label>
        <label>接收团队<input name="team" required maxlength="40" list="pj-teams" value="${esc(preferredTeam)}" placeholder="输入或选择已有交付团队">
          <datalist id="pj-teams">${teams.map((t) => `<option value="${esc(t)}"></option>`).join('')}</datalist>
        </label>
        <label>默认开发负责人<select name="owner" required></select></label>
        <label>项目负责人<select name="manager" required>${choices(managers, old?.manager)}</select></label>
        <div class="pj-preview" role="status"></div>
        <div class="pj-error" role="alert" hidden></div>
        <div class="actions">${btn('close', '取消', 'outline')}<button type="submit" class="primary">保存项目</button></div>
      </form>
    </div>`;
    dlg.setAttribute('aria-labelledby', 'pj-title');
    dlg.addEventListener(
      'close',
      () => {
        if (dlg.getAttribute('aria-labelledby') === 'pj-title') dlg.removeAttribute('aria-labelledby');
      },
      { once: true }
    );
    const form = dlg.querySelector('form');
    const { name, owner, team, manager } = form.elements;
    const preview = form.querySelector('.pj-preview');
    const error = form.querySelector('.pj-error');
    const submit = form.querySelector('[type="submit"]');
    const normalize = (value) => value.trim().normalize('NFKC').replace(/\s+/g, ' ').toLowerCase();

    function updateTeam() {
      const people = members(team.value.trim());
      owner.innerHTML = choices(people, old?.owner);
      owner.disabled = !people.length;
    }

    function validate() {
      const group = team.value.trim();
      const people = members(group);
      const active = people.some((u) => u.id === owner.value);
      const lead = enabled(manager.value, 'lead');
      preview.classList.toggle('pj-blocked', !active || !lead);
      if (!active || !lead) {
        preview.innerHTML = `<b>${!active ? '此团队暂无可接单的开发人员' : '暂无可选的项目负责人'}</b>
          <p>${!active ? '请改选已有交付团队，或在用户管理中为本团队添加并启用交付负责人。' : '请先为成员添加项目负责人角色并启用账号。'}</p>
          ${btn('page:users', '前往用户管理', 'outline')}`;
      } else {
        preview.innerHTML = `<b>${esc(group)} · ${people.length} 人可接单</b>
          <p>${people.map((u) => nameOf(u.id)).join('、')}</p>
          <p>默认由 <b>${nameOf(owner.value)}</b> 跟进。<b>${nameOf(manager.value)}</b> 负责指派、排期和变更决策。</p>
          ${old ? '<p>未接单需求随接收团队调整。已有跟进人保持不变，更换跟进人请到用户管理交接或在单内改派。</p>' : ''}`;
      }
      const key = normalize(name.value);
      const duplicate = db.projects.findIndex((p, j) => j !== index && normalize(p) === key);
      const conflict = duplicate >= 0 && (isNew || key !== normalize(db.projects[index]));
      error.hidden = !conflict;
      error.textContent = conflict
        ? '已有同名项目「' + label(duplicate) + '」。请使用能区分业务范围的名称。'
        : '';
      submit.disabled = !active || !lead || conflict;
      return !submit.disabled;
    }

    updateTeam();
    validate();
    form.addEventListener('input', (e) => {
      if (e.target === team) updateTeam();
      validate();
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!canManage() || !validate()) return;
      if (!name.value.trim()) {
        error.hidden = false;
        error.textContent = '请填写有效的项目名称。';
        name.focus();
        return;
      }
      db.projects[index] = name.value.trim();
      db.owners[index] = { manager: manager.value, owner: owner.value, team: team.value.trim() };
      save();
      dlg.close();
      render();
      toast((isNew ? '已创建项目 ' : '已更新项目 ') + code(index));
    });
    dlg.showModal();
    dlg.scrollTop = 0;
    name.focus();
  }

  return { view, open, label, receivers };
})();
