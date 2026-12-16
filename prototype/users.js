'use strict';

// 目录只处理演练账号。交接计数与办理记录直接来自同一份需求数据。
const Directory = (() => {
  const roles = {
    biz: ['业务提交人', '提交需求、补充信息与业务验收'],
    get dev() {
      return [db.coop ? '开发人员' : '交付负责人', '接单评估、跟进开发与提交交付'];
    },
    lead: ['项目负责人', '安排排期、决定变更与保存基线'],
    admin: ['系统管理员', '配置账号、项目和运维，不默认获得单据阅读权限'],
  };
  const filters = {
    all: ['全部', () => true],
    active: ['已启用', (u) => u.active],
    inactive: ['已停用', (u) => !u.active],
    pending: ['有在办', (u) => workload(u).count > 0],
    change: ['待改密', (u) => u.active && u.mustChange],
  };
  const state = {};
  function reset() {
    Object.assign(state, { query: '', team: '', role: '', status: 'all' });
  }
  reset();

  const accounts = () => Object.values(db.accounts);
  const recoveries = (u) =>
    db.coop && !u.active
      ? db.list.filter((d) => !closed(d) && d.owner === u.id && d.recovery?.from === u.id)
      : [];
  const canManage = () =>
    (!db.coop || role === 'admin') &&
    db.accounts?.[actor]?.active &&
    db.accounts[actor].roles.includes('admin');
  // 保留原提交人和已结单的经办人。交付单与任务按单号去重，但任务的交接单独计数。
  function workload(u) {
    const active = db.list.filter((d) => !closed(d));
    const biz = db.list.filter(
      (d) =>
        business(d) === u.id &&
        (!closed(d) ||
          (d.mode && d.mode !== 'managed' && d.changes.some((c) => c.status === '放到下期' && !c.nextId)))
    );
    const tasks = active.flatMap((d) => (d.tasks || []).filter((t) => t.owner === u.id && !t.done));
    const dev = active.filter((d) => d.owner === u.id || d.tasks?.some((t) => t.owner === u.id && !t.done));
    const projects = db.projects.filter((_, i) => {
      const p = db.owners[i];
      return (
        [p.manager, p.owner].includes(u.id) || (db.coop && (p.proxy === u.id || p.members.includes(u.id)))
      );
    });
    return { biz, dev, tasks, projects, count: biz.length + dev.length };
  }
  function candidate(u, to, job, rows) {
    if (!to || u.id === to.id || !to.active || !to.roles.includes(job)) return false;
    if (!db.coop) return true;
    return rows.every((d) => {
      if (job === 'dev') return Modes.mayReceive(d, to.id);
      return (
        ![d.owner, d.transfer?.to, last(d.rounds)?.who].includes(to.id) &&
        !openTasks(d).some((task) => task.owner === to.id) &&
        db.owners[d.project].members.some((id) => id !== to.id && enabled(id, 'dev'))
      );
    });
  }
  // 优先一次交接全部。跨项目没有共同接手人时按名单逐个选择。
  function groups(u, job, rows) {
    if (!rows.length) return [];
    const key = job === 'biz' ? 'bizTarget' : 'target';
    const available = (rows) => accounts().filter((a) => candidate(u, a, job, rows));
    const common = available(rows);
    if (!db.coop || common.length || rows.length === 1) return [{ key, rows, targets: common }];
    return [...new Set(rows.map((d) => d.project))].map((pid) => {
      const items = rows.filter((d) => d.project === pid);
      return { key: key + '-' + pid, rows: items, targets: available(items), project: db.projects[pid] };
    });
  }
  function reassign(d, job, at) {
    if (!d.mode || closed(d)) return;
    // 暂停后的确认顺序为开发、业务、负责人。更换经办人时从该职责重新确认。
    if ((job === 'dev' && d.resumeDev) || d.resumeBiz) {
      if (job === 'dev') delete d.resumeDev;
      delete d.resumeBiz;
      d.logs.push({ at, who: actor, label: '重新确认恢复', text: '人员变更，请接手人重新确认恢复。' });
    }
    if (d.transfer) {
      delete d.transfer;
      d.logs.push({ at, who: actor, label: '取消原交接', text: '人员变更，原交接已失效。' });
    }
    if (d.stage <= 1 && d.proposal) {
      delete d.proposal;
      delete d.assessment;
      d.standard = '';
      d.reviewed = false;
      d.logs.push({ at, who: actor, label: '重新评估首约', text: '人员变更，请复核验收条件与建议日期。' });
    }
    const c = waiting(d);
    if (!c) return;
    if (job === 'dev') {
      if (c.assessor)
        (c.revisions ||= []).push({
          who: c.assessor,
          at: c.assessed,
          label: '交接前的开发评估',
          text: [c.impact, c.suggestedDue && '建议日 ' + c.suggestedDue].filter(Boolean).join(' · '),
        });
      if (c.consent)
        (c.revisions ||= []).push({ ...c.consent, label: '交接前业务意见 · ' + c.consent.choice });
      c.status = '待评估';
      for (const key of ['impact', 'suggestedDue', 'assessor', 'assessed', 'consent']) delete c[key];
      d.logs.push({ at, who: actor, label: '变更转回复评', text: '请新开发人员复核影响。' });
    } else if (c.consent && c.status === '待决策') {
      (c.revisions ||= []).push({ ...c.consent, label: '交接前业务意见 · ' + c.consent.choice });
      c.status = '待业务确认';
      delete c.consent;
      d.logs.push({ at, who: actor, label: '变更重新确认', text: '请新业务经办人复核调整内容。' });
    }
  }
  const waitingOnBusiness = (d) => nextJob(d) === 'biz';
  const roleNames = (list) => list.map((r) => roles[r][0]).join('、');
  const avatar = (u) => `<span class="avatar ${u.roles[0]}" aria-hidden="true">${esc([...u.name][0])}</span>`;
  const action = (act, label, uid = '', css = '', attrs = '') =>
    `<button type="button" class="${css}" data-user-action="${act}" data-user-uid="${esc(uid)}" ${attrs}>${label}</button>`;
  const identity = (u, includeTeam = false) =>
    `${avatar(u)}<span><b>${esc(u.name)}</b>${u.id === actor ? '<small class="ud-self">我</small>' : ''}<code>${esc(u.username)}</code>${includeTeam ? `<small>${esc(u.team)}</small>` : ''}</span>`;
  const status = (u) =>
    `<span class="ud-state ${u.active ? 'ud-on' : ''}">${u.active ? '已启用' : '已停用'}</span>` +
    (u.active && u.mustChange ? '<small class="ud-change">待改密</small>' : '');

  function row(u) {
    const { biz, dev, tasks, projects, count } = workload(u);
    const pending = recoveries(u).length;
    const handover = pending
      ? action('recover', '恢复办理', u.id)
      : count
        ? action('handover', '交接', u.id)
        : '';
    const edit = action('edit', '编辑', u.id);
    const password = action('password', '重置密码', u.id);
    const emergency = db.coop && u.active && dev.length ? action('suspend', '紧急停用', u.id, 'ud-red') : '';
    const disable = u.active
      ? action('disable', '停用', u.id, 'ud-red') + emergency
      : pending
        ? ''
        : action('enable', '启用', u.id);
    return `<tr data-user-id="${esc(u.id)}">
      <td>${action('profile', identity(u, true), u.id, 'ud-person', 'title="查看账号详情和操作记录"')}</td>
      <td data-label="角色"><div class="ud-roles">${u.roles.map((r) => `<span>${roles[r][0]}</span>`).join('')}</div></td>
      <td data-label="状态"><div>${status(u)}${pending ? `<small class="ud-change">待恢复 ${pending} 条</small>` : ''}</div></td>
      <td data-label="活跃会话">${u.sessions || 0}</td>
      <td data-label="业务在办"><div>${biz.length ? `${biz.length} 条<small>待处理 ${biz.filter(waitingOnBusiness).length}</small>` : '—'}</div></td>
      <td data-label="交付在办"><div>${dev.length ? dev.length + ' 条' : '—'}${tasks.length ? `<small>含 ${tasks.length} 项任务</small>` : ''}</div></td>
      <td data-label="${db.coop ? '关联项目' : '负责项目'}">${projects.length ? action('projects', projects.length + ' 个', u.id, 'ud-link', 'title="前往项目管理"') : '—'}</td>
      <td><div class="ud-ops">${edit}${handover}${u.id === actor ? '' : password + disable}${action('detail', '详情', u.id)}</div></td>
    </tr>`;
  }

  function results() {
    const q = state.query.trim().toLowerCase();
    const list = accounts().filter(
      (u) =>
        (!state.role || u.roles.includes(state.role)) &&
        (!state.team || u.team === state.team) &&
        [u.name, u.username, u.team].some((s) => s.toLowerCase().includes(q))
    );
    const filtered = list.filter(filters[state.status][1]);
    const tabs = Object.entries(filters)
      .map(
        ([key, [name, match]]) =>
          `<button type="button" data-user-filter="status" value="${key}" aria-pressed="${key === state.status}">${name} <span>${list.filter(match).length}</span></button>`
      )
      .join('');
    return (
      `<div class="ud-statuses" role="group" aria-label="账号状态">${tabs}</div>` +
      (filtered.length
        ? `<table aria-label="用户目录"><thead><tr>${['账号 / 团队', '承担角色', '账号状态', '会话', '业务在办', '交付在办', db.coop ? '关联项目' : '负责项目', '操作'].map((name) => `<th scope="col">${name}</th>`).join('')}</tr></thead>
          <tbody>${filtered.map(row).join('')}</tbody></table>`
        : `<div class="empty">${icon('users', 30)}<h3>没有符合条件的账号</h3>${action('clear', '清除筛选', '', 'soft')}</div>`)
    );
  }

  function select(type, label, choices) {
    return `<select aria-label="${label}" data-user-filter="${type}"><option value="">${label}</option>
      ${choices.map(([key, text]) => `<option value="${esc(key)}" ${state[type] === key ? 'selected' : ''}>${esc(text)}</option>`).join('')}</select>`;
  }

  function view() {
    if (!canManage()) return '<section>暂无用户管理权限</section>';
    const users = accounts();
    const teams = [...new Set(users.map((u) => u.team))];
    const sessions = users.reduce((total, u) => total + u.sessions, 0);
    return `<div class="titlebar"><div><h1>用户管理</h1><p>${users.length} 个账号 · ${teams.length} 个团队 · ${sessions} 个活跃会话</p></div>
      <div class="ud-tools">${action('permissions', '角色权限', '', 'outline')}${action('create', icon('plus') + '新建账号', '', 'primary')}</div></div>
      <section class="ud-list"><div class="ud-controls">
        <label class="query">${icon('search')}<input type="search" data-user-filter="query" aria-label="搜索用户" placeholder="搜索姓名、登录账号或团队" value="${esc(state.query)}"></label>
        ${select(
          'role',
          '全部角色',
          Object.entries(roles).map(([k, v]) => [k, v[0]])
        )}
        ${select(
          'team',
          '全部团队',
          teams.map((t) => [t, t])
        )}
        ${action('clear', icon('redo', 14) + '清除', '', 'quiet')}
      </div><div id="ud-results">${results()}</div></section>`;
  }

  // 取消职责和停用遵循相同依赖。只有交接流程会改动已有需求的跟进人。
  function dependencies(u, keep, transferring = false, team = u.team, emergency = false) {
    const issues = [];
    if (u.id === actor && !keep.includes('admin'))
      issues.push('当前管理员不能停用本人或取消自己的管理权限。');
    const projects = db.projects.filter((_, i) => {
      const p = db.owners[i];
      if (db.coop) {
        if (
          (p.manager === u.id || (p.proxy === u.id && p.proxyUntil >= stamp().slice(0, 10))) &&
          !keep.includes('lead')
        )
          return true;
        if (keep.includes('dev') || !p.members.includes(u.id)) return false;
        const remaining = p.members.filter((id) => id !== u.id && enabled(id, 'dev'));
        return (
          (!emergency && p.owner === u.id) ||
          !remaining.length ||
          db.list.some((d) => d.project === i && !closed(d) && !remaining.some((id) => id !== business(d)))
        );
      }
      return (
        (p.manager === u.id && !keep.includes('lead')) ||
        (p.owner === u.id && (!keep.includes('dev') || (team !== u.team && team !== p.team)))
      );
    });
    if (projects.length)
      issues.push(
        (db.coop
          ? '请先到项目管理调整负责人、代理、推荐开发或补充可接单成员。'
          : '请先到项目管理更换负责人或默认开发负责人。') +
          '涉及项目为' +
          projects.join('、') +
          '。'
      );
    const work = workload(u);
    if (!transferring && !keep.includes('biz') && work.biz.length)
      issues.push(`此人有 ${work.biz.length} 条业务需求尚未结束，请先交接业务工作。`);
    if (!transferring && !keep.includes('dev') && work.dev.length)
      issues.push('此人还有在办需求或任务，请先交接工作再移除交付角色。');
    return { issues, projects };
  }

  function open(title, content, cmd = '', uid = '', submit = '', danger = false) {
    const dialog = document.querySelector('#dialog');
    const footer = `<div class="actions">${action('close', '取消', '', 'outline')}<button type="submit" class="${danger ? 'reject' : 'primary'}">${submit}</button></div>`;
    dialog.innerHTML = `<div class="ud-modal">
      <div class="section-head"><h2 id="ud-title">${esc(title)}</h2>${action('close', icon('x', 19), '', 'icon', 'aria-label="关闭"')}</div>
      ${cmd ? `<form data-user-form="${cmd}" data-user-uid="${esc(uid)}" autocomplete="off">${content}<div class="ud-error" role="alert" hidden></div>${footer}</form>` : content}
      </div>`;
    dialog.setAttribute('aria-labelledby', 'ud-title');
    if (!dialog.open) {
      dialog.addEventListener(
        'close',
        () => {
          if (dialog.open || !dialog.querySelector('.ud-modal')) return;
          dialog.removeAttribute('aria-labelledby');
          dialog.replaceChildren();
        },
        { once: true }
      );
      dialog.showModal();
    }
    dialog.scrollTop = 0;
    (dialog.querySelector('input:not([readonly]),select') || dialog.querySelector('button')).focus();
  }

  const force = (first) =>
    `<label class="ud-check"><input name="mustChange" type="checkbox" checked>${first ? '首次' : '下次'}登录时必须修改密码</label>`;
  function passwordField(label, issued = false) {
    const id = issued ? 'ud-issued-password' : 'ud-password';
    return `<div class="ud-password">
      <label for="${id}">${label}</label>
      <div class="ud-password-row">
        <input id="${id}" type="password" autocomplete="new-password" spellcheck="false"
          ${issued ? 'readonly' : 'name="password" required minlength="10" maxlength="128" placeholder="输入 10 至 128 位密码"'}>
        ${action('reveal', '显示', '', 'ud-link', 'aria-pressed="false"')}
        ${issued ? action('copy', '复制密码', '', 'soft') : action('generate', '随机生成', '', 'soft')}
      </div>
      <small role="status">${issued ? '关闭后无法再次查看。如未保存，请重置密码。' : '仅用于原型体验，请勿输入真实密码。'}</small>
    </div>`;
  }

  function revealPassword(input, show) {
    input.type = show ? 'text' : 'password';
    const toggle = input.parentElement.querySelector('[data-user-action="reveal"]');
    toggle.textContent = show ? '隐藏' : '显示';
    toggle.setAttribute('aria-pressed', String(show));
  }

  function credentials(account, password, first) {
    open(
      first ? '账号已创建' : '密码已重置',
      `<div class="ud-summary">登录账号　<b>${esc(account.username)}</b> · ${esc(account.name)}</div>
       ${passwordField(first ? '初始密码' : '新密码', true)}
       <p>${account.mustChange ? '已要求下次登录时修改密码。' : '下次登录时无需强制改密。'}本次为模拟操作，不会发送账号信息。</p>
       <div class="actions">${action('done', '完成', '', 'primary')}</div>`
    );
    // 限本次结果弹窗使用。关闭时由 open 的 close 回调移除节点。
    document.querySelector('#ud-issued-password').value = password;
  }

  async function passwordAction(button, cmd) {
    const area = button.closest('.ud-password');
    const input = area.querySelector('input');
    const hint = area.querySelector('small');
    if (cmd === 'reveal') return revealPassword(input, input.type === 'password');
    if (cmd === 'generate') {
      const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#%_-+';
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      input.value = Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('');
      revealPassword(input, false);
      hint.textContent = '已生成 16 位模拟密码，提交后可查看和复制。';
      return;
    }
    try {
      await navigator.clipboard.writeText(input.value);
      hint.textContent = '已复制密码。关闭后无法再次查看。';
    } catch {
      if (!input.isConnected) return;
      revealPassword(input, true);
      input.focus();
      input.select();
      hint.textContent = '浏览器未允许复制，请手动复制选中的密码。';
    }
  }
  const roleInfo = (selected) =>
    Object.entries(roles)
      .map(([key, [title, desc]]) => {
        const check = selected
          ? `<input type="checkbox" name="roles" value="${key}" ${selected.includes(key) ? 'checked' : ''}>`
          : '';
        const tag = selected ? 'label' : 'div';
        return `<${tag}>${check}<span><b>${title}</b><small>${desc}</small></span></${tag}>`;
      })
      .join('');

  function editor(u) {
    const input = (key, label, max, attrs = '') =>
      `<label>${label}<input required name="${key}" maxlength="${max}" value="${esc(u?.[key])}" ${attrs}></label>`;
    const teams = [...new Set(accounts().map((a) => a.team))]
      .map((team) => `<option value="${esc(team)}"></option>`)
      .join('');
    open(
      u ? '编辑账号' : '新建账号',
      `<div class="fields">${input('name', '姓名', 40)}${input('username', '登录账号', 32, u ? 'readonly' : 'placeholder="如 chen.yan"')}</div>
      ${u ? '' : passwordField('初始密码')}
      ${input('team', '所属部门 / 团队', 40, 'list="ud-teams" placeholder="选择团队或输入新名称"')}<datalist id="ud-teams">${teams}</datalist>
      <fieldset><legend>承担角色（可多选）</legend><div class="ud-permissions">${roleInfo(u?.roles || ['biz'])}</div></fieldset>
      ${u ? '' : force(true)}`,
      u ? 'edit' : 'create',
      u?.id,
      u ? '保存更改' : '创建账号'
    );
  }

  function detail(u) {
    const { biz, dev, tasks, projects, count } = workload(u);
    const pending = recoveries(u).length;
    const history = u.history.map((h) => `<li><time>${esc(h.at)}</time>${esc(h.text)}</li>`).join('');
    open(
      '账号详情',
      `<div class="ud-summary"><div class="ud-person">${identity(u)}</div>${status(u)}</div>
      <dl>${[
        ['部门 / 团队', u.team],
        ['承担角色', roleNames(u.roles)],
        ['创建日期', u.created],
        ['活跃会话', u.sessions],
        ['业务在办', `${biz.length} 条 · 待补资料或验收 ${biz.filter(waitingOnBusiness).length} 条`],
        ['交付在办', `${dev.length} 条 · 未完成任务 ${tasks.length} 项`],
        [db.coop ? '关联项目' : '负责项目', projects.join('、') || '无'],
        ['下次登录改密', u.mustChange ? '需要' : '无需'],
      ]
        .map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`)
        .join('')}</dl>
      <div class="ud-tools">${action('edit', '编辑账号', u.id, 'soft')}${pending ? action('recover', '恢复办理', u.id, 'outline') : count ? action('handover', '交接工作', u.id, 'outline') : ''}
      ${u.id === actor ? '' : action('password', '重置密码', u.id, 'outline') + (pending ? '' : action(u.active ? 'disable' : 'enable', u.active ? '停用' : '启用', u.id, u.active ? 'danger' : 'outline'))}</div>
      <h3>操作记录</h3><ul>${history || '<li>暂无操作记录</li>'}</ul>`
    );
  }

  function suspension(u) {
    const { biz, dev, tasks } = workload(u);
    const rows = dev.filter((d) => d.owner === u.id);
    const { issues, projects } = dependencies(u, [], true, u.team, true);
    if (!u.active || !rows.length) issues.push('仅启用且负责在办需求的开发人员可紧急停用。');
    if (biz.length) issues.push('请先交接此人的业务需求。');
    if (tasks.length) issues.push('请先交接或完成此人的内部任务。');
    if (u.roles.includes('admin') && !eligible('admin').some((a) => a.id !== u.id))
      issues.push('请先启用另一名管理员。');
    const recommended = db.projects.filter((_, i) => db.owners[i].owner === u.id);
    return { rows, issues, projects, recommended };
  }
  function suspend(u) {
    const { rows, issues, projects, recommended } = suspension(u);
    if (issues.length)
      return open(
        '暂时无法紧急停用',
        issues.map((s) => `<p>${esc(s)}</p>`).join('') +
          `<div class="actions">${action('close', '返回', '', 'outline')}${projects.length ? action('projects', '前往项目管理', '', 'primary') : action('handover', '交接工作', u.id, 'primary')}</div>`
      );
    return open(
      '紧急停用 · ' + u.name,
      `<div class="ud-error" role="alert">停用后将立即结束 ${u.sessions} 个会话并暂停 ${rows.length} 条需求，取消原交接。${recommended.length ? '将取消以下项目的推荐开发并发布新版本，原单版本不变。' + esc(recommended.join('、')) + '。' : ''}</div>
      <div class="ud-transfer"><b>${rows.map((d) => 'REQ-' + d.id).join('、')}</b><p>请在此账号行点击「恢复办理」逐单指定接手人。对方确认后，该单恢复。全部恢复前无法重新启用账号。</p></div>
      <label>停用原因（仅管理员可见）<input required maxlength="150" name="reason" placeholder="请填写原因，无需填写敏感信息"></label>
      <label class="ud-check"><input type="checkbox" name="ack" required>我已核对受影响的需求和项目，同意紧急停用</label>`,
      'suspend',
      u.id,
      '确认紧急停用',
      true
    );
  }
  function recover(u) {
    const rows = recoveries(u);
    const available = rows.filter((d) => !d.transfer);
    const waiting = rows
      .filter((d) => d.transfer)
      .map((d) => `<li>REQ-${d.id} · 待${nameOf(d.transfer.to)}确认，截止 ${esc(d.transfer.expires)}</li>`)
      .join('');
    const intro = `<p>${esc(u.name)}的账号已停用。请逐单指定开发人员，确认前保留原办理人记录。拒绝或过期后可重新指定。</p>${waiting ? '<ul>' + waiting + '</ul>' : ''}`;
    if (!available.length) return open('恢复办理', rows.length ? intro : '暂无待恢复的需求。');
    open(
      '恢复办理 · 待指定 ' + available.length + ' 条',
      intro +
        `<label>待恢复需求<select required name="request">${available.map((d) => `<option value="${d.id}">REQ-${d.id} · ${esc(db.projects[d.project])} · ${d.transferHours || 24} 小时内确认</option>`).join('')}</select></label>
      <label>接手人<select required name="target"></select></label>
      <div class="ud-transfer" hidden>暂无合格人选，请补充其他启用的项目开发人员。${action('projects', '前往项目管理', '', 'ud-link')}</div>`,
      'recover',
      u.id,
      '发送接手邀请'
    );
    const form = document.querySelector('[data-user-form="recover"]');
    const { request, target } = form.elements;
    function update() {
      const choices = Modes.candidates(available.find((d) => String(d.id) === request.value));
      target.innerHTML =
        '<option value="">请选择项目开发人员</option>' +
        choices
          .map(
            (a) =>
              `<option value="${esc(a.id)}">${esc(a.name)} · ${esc(a.team)}（${esc(a.username)}）</option>`
          )
          .join('');
      form.querySelector('.ud-transfer').hidden = !!choices.length;
      form.querySelector('button[type=submit]').disabled = !choices.length;
    }
    request.addEventListener('change', update);
    update();
  }
  function confirm(cmd, u) {
    if (db.coop && cmd === 'suspend') return suspend(u);
    if (db.coop && (cmd === 'recover' || (recoveries(u).length && ['enable', 'handover'].includes(cmd))))
      return recover(u);
    const name = esc(u.name);
    if (cmd === 'password') {
      if (u.id === actor) return open('无法重置本人密码', '请使用个人改密入口。');
      return open(
        '重置密码',
        `<p>将为 <b>${name}</b> 模拟重置临时密码，并结束此账号的 ${u.sessions} 个活跃会话。</p>` +
          passwordField('新密码') +
          force(false),
        cmd,
        u.id,
        '确认重置'
      );
    }
    if (cmd === 'enable')
      return open(
        '启用账号',
        `<p>恢复 <b>${name}</b> 的登录权限，保留原有角色。已转出的工作仍由接手人负责。</p>`,
        cmd,
        u.id,
        '确认启用'
      );
    const stop = cmd === 'disable';
    const { biz, dev, tasks, count } = workload(u);
    const { issues, projects } = dependencies(u, stop ? [] : u.roles, true);
    if (issues.length)
      return open(
        '暂时无法停用',
        `<b>${name}</b>${issues.map((s) => `<p>${esc(s)}</p>`).join('')}
        <p>另有业务在办 ${biz.length} 条、交付在办 ${dev.length} 条。更换项目负责人后再停用，或先单独交接工作。</p>
        <div class="actions">${action('close', '返回', '', 'outline')}${projects.length ? action('projects', '前往项目管理', '', 'primary') : ''}</div>`
      );

    const partial = !stop && biz.length && dev.length;
    function assignment(job, { key, rows, targets, project }) {
      const isBiz = job === 'biz';
      const label = (project ? esc(project) + ' · ' : '') + (isBiz ? '业务接手人' : '交付接手人');
      const hint = isBiz
        ? '由接手人补充资料、提出变更和验收，保留原提交人署名。'
        : `同步交接 ${rows.reduce((n, d) => n + d.tasks.filter((t) => t.owner === u.id && !t.done).length, 0)} 项未完成任务，保留过往交付记录和已完成任务。`;
      const choices = targets
        .map(
          (a) => `<option value="${esc(a.id)}">${esc(a.name)} · ${esc(a.team)}（${esc(a.username)}）</option>`
        )
        .join('');
      const picker = targets.length
        ? `<label>${label}<select name="${key}" ${partial ? '' : 'required'}>
          <option value="">${partial ? '暂不转交此项' : '请选择' + label}</option>${choices}</select></label>`
        : db.coop
          ? `<div class="ud-error">${label}暂无合适人选。请核对项目成员及角色，避免业务与开发由同一人办理。
          ${action('projects', '前往项目管理', '', 'ud-link')}</div>`
          : `<div class="ud-error">没有其他已启用的${roles[job][0]}，请启用账号或为接手人添加对应角色。
          ${action('directory', '查看用户目录', '', 'ud-link')}</div>`;
      return `<div class="ud-transfer"><details><summary>${isBiz ? '业务' : '交付'}在办 · ${rows.length} 条需求</summary>
        <small>${rows.map((d) => 'REQ-' + d.id).join('、')}</small></details><p>${hint}</p>${picker}</div>`;
    }
    const title = stop ? (count ? '交接并停用' : '停用账号') : '交接工作';
    open(
      title,
      `<p>${name} · ${esc(u.team)}${count ? '' : ' · 暂无在办需求'}</p>
      ${groups(u, 'biz', biz)
        .map((g) => assignment('biz', g))
        .join('')}${groups(u, 'dev', dev)
        .map((g) => assignment('dev', g))
        .join('')}
      ${db.coop && count ? '<p>请在双方已确认后登记交接。保存后立即生效，原单待确认的开发交接将取消，未决提案须重新复核。</p>' : ''}
      <div class="summary">${stop ? `停用后将结束 ${u.sessions} 个活跃会话，此账号将无法登录。` : '只交接所选工作，原账号继续启用。'}</div>`,
      cmd,
      u.id,
      '确认' + title,
      stop
    );
    if (!partial && document.querySelector('.ud-transfer .ud-error')) {
      document.querySelector('.ud-modal [type="submit"]').disabled = true;
    }
  }

  function submit(form) {
    if (!canManage()) return;
    const { userForm: cmd, userUid: uid } = form.dataset;
    const u = db.accounts[uid],
      data = new FormData(form);
    const text = (key) => String(data.get(key) || '').trim();
    const mustChange = data.has('mustChange');
    const at = stamp();
    const log = (account, text) =>
      account.history.unshift({ at, text: db.accounts[actor].name + ' · ' + text });
    const fail = (msg, recovery = '') => {
      const error = form.querySelector(':scope > .ud-error');
      error.textContent = msg;
      if (recovery) error.insertAdjacentHTML('beforeend', recovery);
      error.hidden = false;
      error.scrollIntoView({ block: 'nearest' });
    };
    let message, issuedTo;
    const password = data.get('password');
    if (cmd === 'create' || cmd === 'password') {
      if (!password?.trim() || [...password].length < 10 || [...password].length > 128)
        return fail('密码应为 10 至 128 个字符，不能全为空白。');
    }
    if (cmd !== 'create' && !u) return fail('此账号已不存在，请刷新目录。');
    if (cmd === 'suspend' && db.coop) {
      const { rows, issues, recommended } = suspension(u);
      if (issues.length) return fail(issues.join(' '));
      const reason = text('reason');
      if (!reason || !data.has('ack')) return fail('请填写停用原因，并确认影响。');
      u.active = false;
      u.sessions = 0;
      ProjectSettings.removeRecommendations(uid, at);
      for (const d of rows) {
        reassign(d, 'dev', at);
        d.recovery = { from: uid, at, reason };
        d.logs.push({
          at,
          who: actor,
          label: '紧急停用',
          text: '开发人员账号已停用，暂停办理，等待管理员指定接手人。',
        });
      }
      log(
        u,
        `紧急停用 · ${reason} · 暂停 ${rows.map((d) => 'REQ-' + d.id).join('、')}${recommended.length ? ' · 取消推荐 ' + recommended.join('、') : ''}`
      );
      message = `已停用，${rows.length} 条需求待恢复。请点击「恢复办理」指定接手人。`;
      reset();
    } else if (cmd === 'recover' && db.coop) {
      const d = recoveries(u).find((d) => String(d.id) === text('request'));
      const target = db.accounts[text('target')];
      if (!d || d.transfer || !candidate(u, target, 'dev', [d]))
        return fail('办理状态或成员已变化，请重新选择需求与合格接手人。');
      const expires = new Date(Date.now() + (d.transferHours || 24) * 3600000)
        .toLocaleString('sv-SE')
        .slice(0, 16);
      d.transfer = {
        from: uid,
        to: target.id,
        who: actor,
        job: 'admin',
        at,
        expires,
        recovery: true,
        reason: '恢复暂停的办理工作',
      };
      d.logs.push({
        at,
        who: actor,
        label: '指定接手人',
        text: `${u.name} → ${target.name} · 请于 ${expires} 前确认。`,
      });
      message = `REQ-${d.id} 已邀请${target.name}接手，待本人确认`;
      log(u, message);
      log(target, message);
    } else if (cmd === 'create' || cmd === 'edit') {
      const name = text('name'),
        team = text('team'),
        username = text('username').toLowerCase(),
        selected = data.getAll('roles');
      if (!name || !team) return fail('请填写姓名和所属团队。');
      if (!selected.length) return fail('请至少选择一个角色。');
      if (cmd === 'create') {
        if (!/^[a-z0-9][a-z0-9._-]{1,31}$/.test(username))
          return fail('登录账号须为 2 至 32 位，以字母或数字开头，可含小写字母、数字、点、下划线和短横线。');
        if (accounts().some((a) => a.username.toLowerCase() === username))
          return fail('登录账号已存在，请更换账号。');
        const id = 'u' + crypto.getRandomValues(new Uint32Array(2)).join('');
        const created = {
          id,
          username,
          name,
          team,
          roles: selected,
          active: true,
          mustChange,
          sessions: 0,
          created: at.slice(0, 10),
          history: [],
        };
        db.accounts = { [id]: created, ...db.accounts };
        log(created, '创建账号，授予' + roleNames(selected));
        issuedTo = created;
      } else {
        const { issues, projects } = dependencies(u, selected, false, team);
        if (issues.length) {
          const recovery = projects.length
            ? action('projects', '前往项目管理', '', 'ud-link')
            : workload(u).count
              ? action('handover', '交接工作', uid, 'ud-link')
              : '';
          return fail(issues.join(' '), recovery);
        }
        const changes = [];
        if (name !== u.name) changes.push('姓名改为' + name);
        if (team !== u.team) changes.push('团队改为' + team);
        // 保留原有角色顺序，以免单纯编辑姓名时误改主角色。
        const ordered = u.roles
          .filter((r) => selected.includes(r))
          .concat(selected.filter((r) => !u.roles.includes(r)));
        if (roleNames(u.roles) !== roleNames(ordered)) changes.push('角色改为' + roleNames(ordered));
        Object.assign(u, { name, team, roles: ordered });
        if (changes.length) log(u, changes.join('，'));
        message = '已保存账号信息';
      }
      reset();
    } else if (cmd === 'password') {
      if (uid === actor) return fail('不能重置本人密码。');
      u.sessions = 0;
      u.mustChange = mustChange;
      issuedTo = u;
      message = '已模拟重置密码，原会话失效';
      log(u, message + (mustChange ? '，下次登录需改密' : ''));
    } else if (cmd === 'enable') {
      if (recoveries(u).length) return fail('请先完成待恢复需求的交接。');
      u.active = true;
      message = '已启用账号';
      log(u, message);
    } else {
      const stop = cmd === 'disable';
      const { issues } = dependencies(u, stop ? [] : u.roles, true);
      if (issues.length) return fail(issues.join(' '));
      if (!u.active) return fail('此账号已停用。');
      const { biz, dev, tasks } = workload(u);
      const assignments = [];
      for (const [job, work] of [
        ['biz', biz],
        ['dev', dev],
      ]) {
        for (const group of groups(u, job, work)) {
          const id = text(group.key);
          if (!stop && !id) continue;
          const target = group.targets.find((a) => a.id === id);
          if (!target) return fail('请重新选择合格的' + roles[job][0] + '。');
          assignments.push({ job, target, rows: group.rows });
        }
      }
      if (!stop && !assignments.length) return fail('请至少选择一名接手人。');
      const notes = [];
      for (const { job, target, rows } of assignments) {
        if (job === 'biz') {
          const toBiz = target;
          for (const d of rows) {
            d.bizOwner = toBiz.id;
            reassign(d, job, at);
            d.logs.push({ who: actor, at, label: '业务交接', text: u.name + ' → ' + toBiz.name });
          }
          log(toBiz, `接手 ${u.name} 的 ${rows.length} 条业务需求`);
          notes.push(`已转交 ${rows.length} 条业务需求给${toBiz.name}`);
        } else {
          const toDev = target;
          let moved = 0;
          for (const d of rows) {
            const mainOwner = d.owner === uid;
            if (mainOwner) {
              d.owner = toDev.id;
              if (d.mode) d.assignmentVersion = (d.assignmentVersion || 0) + 1;
              reassign(d, job, at);
            }
            for (const t of d.tasks || []) {
              if (t.owner === uid && !t.done) {
                t.owner = toDev.id;
                moved++;
              }
            }
            d.logs.push({
              who: actor,
              at,
              label: mainOwner ? '工作交接' : '内部任务交接',
              internal: !mainOwner,
              text: u.name + ' → ' + toDev.name,
            });
          }
          log(toDev, `接手 ${u.name} 的 ${rows.length} 条在办需求，含 ${moved} 项未完成任务`);
          notes.push(`已转交 ${rows.length} 条需求给${toDev.name}`);
        }
      }
      if (stop) {
        u.active = false;
        u.sessions = 0;
        notes.push('已停用账号');
      }
      message = notes.join('，');
      log(u, message);
    }
    // save 会统一复查交接双方资格，并按原发起人记入提醒。
    save();
    render();
    if (issuedTo) return credentials(issuedTo, password, cmd === 'create');
    form.closest('dialog').close();
    toast(message);
  }

  function refresh() {
    document.querySelector('#ud-results').innerHTML = results();
  }
  document.addEventListener('input', (e) => {
    if (!e.target.matches('#directory [data-user-filter]')) return;
    state[e.target.dataset.userFilter] = e.target.value;
    refresh();
  });
  document.addEventListener('click', (e) => {
    const status = e.target.closest('#directory button[data-user-filter="status"]');
    if (status) {
      state.status = status.value;
      refresh();
      document.querySelector(`#directory button[value="${state.status}"]`).focus({ preventScroll: true });
      return;
    }
    const b = e.target.closest('[data-user-action]');
    if (!b || !document.querySelector('#directory')) return;
    const cmd = b.dataset.userAction,
      u = db.accounts[b.dataset.userUid];
    switch (cmd) {
      case 'generate':
      case 'reveal':
      case 'copy':
        return passwordAction(b, cmd);
      case 'done':
      case 'close':
        return b.closest('dialog').close();
      case 'clear':
        reset();
        render();
        return;
      case 'permissions':
        return open(
          '角色权限',
          `<div class="ud-permissions">${roleInfo()}</div><p>可同时承担多个角色，实际可见范围由提交、项目和交付关系共同决定。</p>`
        );
      case 'directory':
        b.closest('dialog').close();
        reset();
        return render();
      case 'projects':
        b.closest('dialog')?.close();
        return navigate('projects');
      case 'create':
        return editor();
      case 'edit':
        return editor(u);
      case 'profile':
      case 'detail':
        return detail(u);
      default:
        return confirm(cmd, u);
    }
  });
  document.addEventListener(
    'submit',
    (e) => {
      if (!e.target.matches('#dialog form[data-user-form]')) return;
      e.preventDefault();
      e.stopPropagation();
      if (document.querySelector('#directory')) submit(e.target);
    },
    true
  );
  return { view, reset };
})();
