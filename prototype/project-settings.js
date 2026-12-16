'use strict';

// 新演练区的项目按版本发布，单据保存流程版本，成员资格和委托实时校验。
const ProjectSettings = (() => {
  const templates = ['direct', 'pool', 'managed'];
  const cases = (i) =>
    db.list.filter(
      (d) => d.project === i && (!closed(d) || d.changes.some((c) => c.status === '放到下期' && !c.nextId))
    );
  const needsLead = (i, mode) => mode === 'managed' || cases(i).some((d) => d.mode === 'managed');
  const today = () => stamp().slice(0, 10);
  const hasProxy = (p) => p.proxy && enabled(p.proxy, 'lead') && p.proxyUntil >= today();

  function view(code) {
    const row = (p, i) => {
      const open = cases(i);
      const count = Projects.receivers(i).length;
      const ready = count && (!needsLead(i, p.mode) || enabled(p.manager, 'lead'));
      return `<article class="pj-row ps-row" data-project-id="${i}">
        <div class="pj-name">${folder(i)}<small><code>${code(i)}</code> · 在办 ${open.length} 条</small></div>
        <div><small>新单协作模式 · V${p.version}</small>${tag(Modes.label(p.mode), p.mode === 'managed' ? 'amber' : p.mode === 'pool' ? 'green' : 'blue')}</div>
        <div><small>${esc(p.team)} · ${count} 名开发</small><b class="${ready ? '' : 'pj-warn'}">${!ready ? '请检查接收设置' : p.owner ? '推荐 ' + nameOf(p.owner) : '未指定推荐人'}</b></div>
        <div><small>项目负责人</small>${p.manager ? person(p.manager) : '无需配置'}
        ${hasProxy(p) ? `<small>${nameOf(p.proxy)} 代理至 ${esc(p.proxyUntil)}</small>` : ''}</div>
        ${btn('rename:' + i, '编辑项目', 'outline')}
      </article>`;
    };
    return `<div class="titlebar"><div><h1>项目管理</h1><p>按项目配置协作模式、开发成员和接单提醒。发布后，新需求按新版本执行。</p></div>
      ${btn('projectNew', icon('plus') + '新建项目', 'primary')}</div>
      <section class="pj-list">${db.owners.map(row).join('') || empty('暂无项目', '请先创建项目并选择开发成员。')}</section>`;
  }
  function describe(p) {
    const members = p.members.map((id) => db.accounts[id].name);
    return [
      p.team + ' · ' + members.join('、'),
      p.owner ? '推荐 ' + db.accounts[p.owner].name : '不设推荐人',
      p.manager ? '负责人 ' + db.accounts[p.manager].name : '',
      p.proxy ? '代理 ' + db.accounts[p.proxy].name + ' 至 ' + p.proxyUntil : '',
      `接单提醒 ${p.hours || 24} 小时，交接期限 ${p.transferHours || 24} 小时`,
    ]
      .filter(Boolean)
      .join(' · ');
  }
  function publishVersion(index, name, p, at, note = '') {
    const old = db.owners[index];
    const version = old?.version;
    const entry = {
      version: p.version,
      mode: p.mode,
      at,
      by: db.accounts[actor].name,
      detail: name + ' · ' + describe(p) + note,
    };
    const history = old?.history?.length
      ? old.history
      : old
        ? [{ mode: old.mode, version, by: '初始配置', detail: db.projects[index] + ' · ' + describe(old) }]
        : [];
    p.history = [entry, ...history];
    db.projects[index] = name;
    db.owners[index] = p;
  }
  function removeRecommendations(uid, at) {
    db.owners.forEach((p, index) => {
      if (p.owner !== uid) return;
      publishVersion(
        index,
        db.projects[index],
        { ...p, version: p.version + 1, owner: '' },
        at,
        ' · 紧急停用，取消推荐'
      );
    });
  }
  function open(i, code) {
    const isNew = !Number.isInteger(i);
    const index = isNew ? db.projects.length : i;
    const old = db.owners[index];
    if (!isNew && !old) return toast('未找到项目，请刷新后重试。');
    const version = old?.version || 0;
    const current = cases(index);
    const legacy = current.filter((d) => d.mode === 'managed').length;
    const people = eligible('dev');
    const leads = eligible('lead');
    const teams = [...new Set(people.map((u) => u.team))];
    const initialTeam = old?.team || teams[0] || '';
    const memberIds = old?.members || people.filter((u) => u.team === initialTeam).map((u) => u.id);
    people.sort((a, b) => Number(memberIds.includes(b.id)) - Number(memberIds.includes(a.id)));
    const options = (list, selected) =>
      list
        .map(
          (u) =>
            `<option value="${esc(u.id)}" ${selected === u.id ? 'selected' : ''}>${esc(u.name)} · ${esc(u.team)}（${esc(u.username)}）</option>`
        )
        .join('');
    const numeric = (key, title) =>
      `<label>${title}（小时）<input name="${key}" type="number" required min="1" max="720" value="${esc(old?.[key] || 24)}"></label>`;
    const history = (old?.history || [])
      .map(
        (h) =>
          `<li><b>V${esc(h.version)} · ${esc(Modes.label(h.mode))}</b>　${esc(h.by)}　<time>${esc(h.at)}</time><p>${esc(h.detail)}</p></li>`
      )
      .join('');
    dialog.innerHTML = `<div class="pj-editor ps-editor">
      <div class="section-head"><h2 id="ps-title">${isNew ? '新建' : '编辑'}项目　<code>${code(index)}</code></h2>
        ${btn('close', icon('x', 19), 'icon', '关闭')}</div>
      <form data-project-form>
        <div class="ps-inputs">
          <div class="fields">
            <label>项目名称<input name="name" required maxlength="50" value="${esc(db.projects[index] || '')}" placeholder="如 现场巡检"></label>
            <label>协作模式<select name="mode" required>${templates.map((m) => `<option value="${m}" ${m === old?.mode ? 'selected' : ''}>${Modes.label(m)}</option>`).join('')}</select></label>
          </div>
          <div class="fields">
            <label>接收团队<input name="team" required maxlength="40" list="pj-teams" value="${esc(initialTeam)}" placeholder="请输入团队名称"></label>
            <datalist id="pj-teams">${teams.map((t) => `<option value="${esc(t)}"></option>`).join('')}</datalist>
            <label>推荐开发（选填）<select name="owner"></select></label>
          </div>
          <fieldset><legend>项目开发成员</legend>
            <small>可跨团队选择。只有勾选的启用成员可接单，业务经办人不能接自己的需求。</small>
            <div class="ps-people">${people.map((u) => `<label><input type="checkbox" name="members" value="${esc(u.id)}" ${memberIds.includes(u.id) ? 'checked' : ''}><span>${esc(u.name)}<small>${esc(u.team)} · ${esc(u.username)}</small></span></label>`).join('') || '暂无可选开发人员'}</div>
          </fieldset>
          <div class="fields ps-leads" hidden>
            <label>项目负责人<select name="manager"><option value="">请选择负责人</option>${options(leads, old?.manager)}</select></label>
            <label>代理人（选填）<select name="proxy"><option value="">不设代理</option>${options(leads, old && hasProxy(old) ? old.proxy : '')}</select></label>
            <label hidden>代理截止日（含当日）<input type="date" name="proxyUntil" min="${today()}" value="${esc(old?.proxyUntil || '')}"></label>
            <small hidden>发布后代理人立即代办派单、排期与变更决策。截止日后回到负责人。</small>
          </div>
          <details class="ps-advanced"><summary>提醒与交接时限</summary><div class="fields">${numeric('hours', '未接单提醒')}${numeric('transferHours', '交接确认期限')}</div></details>
          ${old ? `<details class="ps-history"><summary>发布记录 · 当前 V${version}</summary><ol>${history || `<li>V${version} · ${Modes.label(old.mode)} · 初始配置</li>`}</ol></details>` : ''}
        </div>
        <div class="pj-preview" role="status"></div>
        <div class="pj-error" role="alert" hidden></div>
        <div class="actions">${btn('close', '取消', 'outline')}<button type="button" class="outline" data-edit hidden>返回修改</button><button class="primary" type="submit">预览并发布</button></div>
      </form>
    </div>`;
    dialog.setAttribute('aria-labelledby', 'ps-title');
    dialog.addEventListener(
      'close',
      () => {
        if (dialog.getAttribute('aria-labelledby') === 'ps-title') dialog.removeAttribute('aria-labelledby');
      },
      { once: true }
    );
    const form = dialog.querySelector('form');
    const { mode, owner, manager, proxy, proxyUntil, hours, transferHours, name, team } = form.elements;
    const error = form.querySelector('.pj-error');
    const preview = form.querySelector('.pj-preview');
    const publish = form.querySelector('button.primary');
    const edit = form.querySelector('[data-edit]');
    const ids = () => new FormData(form).getAll('members');
    const normalize = (value) => value.trim().normalize('NFKC').replace(/\s+/g, ' ').toLowerCase();

    function updateFields() {
      const lead = mode.value === 'managed' || legacy > 0;
      form.querySelector('.ps-leads').hidden = !lead;
      manager.disabled = proxy.disabled = !lead;
      manager.required = lead;
      proxyUntil.disabled = !lead || !proxy.value;
      proxyUntil.required = !proxyUntil.disabled;
      proxyUntil.parentElement.hidden = proxyUntil.disabled;
      proxyUntil.parentElement.nextElementSibling.hidden = proxyUntil.disabled;
      for (const key of [hours, transferHours]) {
        if (!key.validity.valid) key.closest('details').open = true;
      }
    }
    function updateOwner(selected) {
      const members = ids();
      owner.innerHTML =
        '<option value="">不设推荐人</option>' +
        options(
          people.filter((u) => members.includes(u.id)),
          selected
        );
    }
    function read() {
      return {
        mode: mode.value,
        version: version + 1,
        team: team.value.trim(),
        members: ids(),
        owner: owner.value,
        manager: manager.disabled ? '' : manager.value,
        proxy: proxy.disabled ? '' : proxy.value,
        proxyUntil: proxyUntil.disabled ? '' : proxyUntil.value,
        hours: Number(hours.value),
        transferHours: Number(transferHours.value),
      };
    }
    function check(p) {
      const key = normalize(name.value);
      if (key && db.projects.some((title, j) => j !== index && key === normalize(title)))
        return '项目名称已存在，请使用不同的名称。';
      if (!templates.includes(p.mode)) return '请选择一种协作模式。';
      if (!p.members.length || p.members.some((id) => !enabled(id, 'dev')))
        return '至少选择一名已启用的开发人员。';
      if (p.owner && !p.members.includes(p.owner)) return '推荐开发须属于本项目的开发成员。';
      if (needsLead(index, p.mode) && !enabled(p.manager, 'lead')) return '请指定一名已启用的项目负责人。';
      if (p.proxy && (!enabled(p.proxy, 'lead') || p.proxy === p.manager))
        return '代理人必须是另一名已启用的项目负责人。';
      if (p.proxy && (!p.proxyUntil || p.proxyUntil < today()))
        return '请填写有效的代理截止日，或移除过期代理。';
      if (![p.hours, p.transferHours].every((v) => Number.isInteger(v) && v >= 1 && v <= 720))
        return '提醒和交接期限须为 1 至 720 小时之间的整数。';
      for (const d of cases(index)) {
        if (!closed(d) && !d.recovery && d.owner && !p.members.includes(d.owner))
          return `REQ-${d.id} 仍由 ${db.accounts[d.owner].name} 跟进，请先完成交接或保留该成员。`;
        if (d.transfer && !p.members.includes(d.transfer.to))
          return `REQ-${d.id} 正在交接，请保留候选人或先取消交接。`;
        if (d.tasks.some((t) => !t.done && old?.members.includes(t.owner) && !p.members.includes(t.owner)))
          return `REQ-${d.id} 有未完成的内部任务，请先安排任务交接。`;
        if (!p.members.some((id) => id !== business(d)))
          return `REQ-${d.id} 的业务经办人不能自验，请增加其他开发成员。`;
      }
      return '';
    }
    function previewConfig(ready = false) {
      updateFields();
      const p = read();
      const problem = check(p);
      error.hidden = !problem;
      error.textContent = problem;
      if (problem && (!people.length || (needsLead(index, p.mode) && !leads.length)))
        error.insertAdjacentHTML('beforeend', btn('page:users', '前往用户管理', 'outline'));
      publish.disabled = !!problem;
      const lead = hasProxy(p) ? p.proxy : p.manager;
      const path = {
        direct: '业务指定项目开发 → 指定人接单并承诺 → 开发交付 → 业务验收',
        pool: `${esc(p.team)}共享队列 → 一人认领并承诺 → 开发交付 → 业务验收`,
        managed: `${nameOf(lead)}派单 → 开发评估 → ${nameOf(lead)}确认排期 → 开发交付 → 业务验收`,
      }[p.mode];
      preview.innerHTML = `<b>${ready ? '确认发布 ' + esc(name.value.trim()) + ' · ' : ''}V${p.version} · ${Modes.label(p.mode)}</b>
        <p>${path}</p>
        ${ready && old ? `<p>当前　V${old.version} · ${Modes.label(old.mode)} · ${esc(describe(old))}</p>` : ''}
        ${ready ? `<p>发布后　${esc(describe(p))}</p>` : ''}
        ${old ? `<p>新单使用 V${p.version}。在办 ${current.length} 条保留原流程和期限，成员、负责人及代理即时更新。</p>` : ''}
        ${legacy && p.mode !== 'managed' ? `<p>仍有 ${legacy} 条统筹单，须保留负责人或改派给其他负责人。</p>` : ''}`;
      return !problem;
    }
    function editing(editing) {
      form.querySelector('.ps-inputs').hidden = !editing;
      edit.hidden = editing;
      publish.textContent = editing ? '预览并发布' : '确认发布';
      previewConfig(!editing);
      dialog.scrollTop = 0;
      (editing ? name : publish).focus();
    }
    updateOwner(old?.owner);
    edit.addEventListener('click', () => editing(true));
    form.addEventListener('input', (e) => {
      if (e.target.name === 'members') updateOwner(owner.value);
      previewConfig();
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!db.coop || role !== 'admin' || !enabled(actor, 'admin')) return toast('仅系统管理员可发布配置。');
      if (!previewConfig(!edit.hidden)) return editing(true);
      if (!name.value.trim() || !team.value.trim()) {
        error.textContent = '请填写有效的项目名称和接收团队。';
        error.hidden = false;
        return;
      }
      if (edit.hidden) return editing(false);
      if ((db.owners[index]?.version || 0) !== version) return toast('项目已有新版本，请重新打开核对。');
      const p = read();
      publishVersion(index, name.value.trim(), p, stamp());
      save();
      dialog.close();
      render();
      toast(`已发布 ${code(index)} · V${p.version}，新单按${Modes.label(p.mode)}办理。`);
    });
    dialog.showModal();
    editing(true);
  }
  return { view, open, removeRecommendations };
})();
