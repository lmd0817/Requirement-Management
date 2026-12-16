'use strict';

// 范围按当前负责项目授权。基线保存当时的事实，变更按原单内的顺序编号。
const Planning = (() => {
  // 原单沿用创建时的流程版本。项目任命和临时代理每次办理时重新判断。
  const coordinated = (d) => !d.mode || d.mode === 'managed';
  const manages = (pid) =>
    role === 'lead' &&
    enabled(actor, 'lead') &&
    (db.coop
      ? db.owners[pid]?.mode === 'managed' && Modes.manager({ project: pid, mode: 'managed' }) === actor
      : db.owners[pid]?.manager === actor);
  const inProject = (d) => coordinated(d) && manages(d.project) && visible(d) && !d.cancelled;
  const scoped = (d) => inProject(d) && d.stage >= 2 && d.scope !== false;
  const method = (d) =>
    ({ 待评估: 'impact', 待业务确认: 'consent', 待决策: 'decide' })[waiting(d)?.status] || '';
  const job = (d) => ({ impact: 'dev', consent: 'biz', decide: coordinated(d) ? 'lead' : 'biz' })[method(d)];
  const followUpBy = (d) => (coordinated(d) ? manager(d) : business(d));
  const frozen = (d) => d.mode && (d.recovery || d.transfer);
  const canConvert = (d) =>
    !frozen(d) &&
    enabled(actor, role) &&
    visible(d) &&
    actor === followUpBy(d) &&
    role === (coordinated(d) ? 'lead' : 'biz');
  const find = (id) => db.list.find((d) => d.id === Number(id) && visible(d));
  const projectIds = () =>
    db.projects
      .map((_, i) => i)
      .filter((i) => (page === 'changes' ? db.list.some((d) => d.project === i && visible(d)) : manages(i)));
  const label = (id) => esc(Projects.label(id));
  const optionsFor = (ids, selected) =>
    ids
      .map((id) => `<option value="${id}" ${id === selected ? 'selected' : ''}>${label(id)}</option>`)
      .join('');
  const action = (key, text, cls = 'soft') =>
    `<button type="button" class="${cls}" data-plan="${esc(key)}">${text}</button>`;
  const origin = (d, index) => `REQ-${d.id} · 变更 ${index + 1}`;
  const changeLabel = (c) =>
    tag(
      esc(c.status),
      {
        待评估: 'amber',
        待业务确认: 'amber',
        待决策: 'amber',
        本期增加: 'green',
        已暂缓: 'amber',
        已取消: 'grey',
        放到下期: 'purple',
        维持原约定: 'grey',
      }[c.status] || 'grey'
    );
  const summary = (body) => `<div class="summary pl-summary">${body}</div>`;
  // 变更状态来自申请本身。当前主单的阶段和风险单独展示，不写入历史基线。
  function orderState(d) {
    // 记录逐次展示申请结论，避免把当前未决变更误标在过往申请上。
    const risks = StatusView.describe(d)
      .flags.filter((f) => f.key !== 'change' && f.key !== 'stopped')
      .map((f) => tag(esc(f.label), f.tone))
      .join('');
    return `<span class="pl-order"><small>主单当前状态</small>${StatusView.cell(d)}
      ${risks ? `<span class="pl-flags">${risks}</span>` : ''}</span>`;
  }
  const terms = (title, text, date, dateLabel = '承诺日') =>
    `<div><small>${title}</small><p>${esc(text || '未记录')}</p><b>${dateLabel} ${esc(date || '未记录')}</b></div>`;
  const denied = () => toast('没有办理权限，或记录已更新。请重新查看。');

  let filters = {};
  const reset = () => {
    filters = { db, actor, role, page, pid: -1, status: '', q: '' };
  };
  const matches = (pid, ...values) =>
    (filters.pid === -1 || filters.pid === pid) &&
    values.join(' ').toLowerCase().includes(filters.q.trim().toLowerCase());

  function view() {
    if (db !== filters.db || actor !== filters.actor || role !== filters.role || page !== filters.page)
      reset();
    const ids = projectIds();
    if (!ids.includes(filters.pid)) filters.pid = -1;
    const base = page === 'base';
    const ledger = page === 'changes';
    const note = ledger
      ? '每次申请单独留档，放到下期的事项可继续跟进。'
      : base
        ? '按项目保存本期承诺，查看版本之间的新增、移出与调整。'
        : '已排期的需求可调整本期归属。移出本期仍保留承诺与待办。';
    const heading = `<div class="titlebar"><div><h1>${pages[page]}</h1><p>${note}</p></div>${
      !ledger && ids.length ? btn('baseline', icon('plus') + '保存基线', 'primary') : ''
    }</div>`;
    if (!ids.length && !ledger) {
      return heading + `<section>${empty('暂无负责项目', '请联系管理员指定项目负责人。')}</section>`;
    }
    const states = ledger
      ? [
          '待评估',
          ...(db.coop ? ['待业务确认', '已暂缓', '已取消', '已撤回'] : []),
          '待决策',
          '本期增加',
          '维持原约定',
          '放到下期',
          '下期待转单',
          '下期已转单',
        ]
      : ['本期范围', '已移出', '本期已完成'];
    const choice = `<select aria-label="筛选项目" data-plan-filter="pid"><option value="-1">全部项目</option>${optionsFor(ids, filters.pid)}</select>`;
    const state = `<select aria-label="${ledger ? '变更状态' : '范围状态'}" data-plan-filter="status">
      <option value="">${ledger ? '全部变更状态' : '全部范围状态'}</option>
      ${states.map((k) => `<option ${k === filters.status ? 'selected' : ''}>${k}</option>`).join('')}</select>`;
    return `<div class="pl-work">${heading}<div class="pl-filters">
      <label class="query">${icon('search')}<input type="search" aria-label="搜索${pages[page]}" value="${esc(filters.q)}"
        data-plan-filter="q" placeholder="${base ? '搜索基线、版本或保存人' : ledger ? '搜索单号、标题或变更内容' : '搜索单号或需求标题'}"></label>
      ${choice}${base ? '' : state}${action('clear', icon('redo', 15) + '重置', 'quiet')}
      </div><section id="pl-results">${results()}</section></div>`;
  }

  function results() {
    if (page === 'changes') return ledgerRows();
    if (page === 'base') return baselineRows();
    const list = db.list.filter(
      (d) =>
        d.stage >= 2 && inProject(d) && matches(d.project, 'REQ-' + d.id, d.title, db.projects[d.project])
    );
    const included = list.filter(scoped);
    const done = included.filter((d) => d.stage === 5).length;
    const filtered = list.filter(
      (d) =>
        !filters.status ||
        (filters.status === '已移出'
          ? !scoped(d)
          : scoped(d) && (filters.status !== '本期已完成' || d.stage === 5))
    );
    const rows = filtered.map((d) => {
      const inScope = scoped(d);
      const latest = [...d.logs].reverse().find((l) => ['纳入本期', '移出本期'].includes(l.label));
      return `<article class="pl-row">${btn(
        'open:' + d.id,
        `<span><small>REQ-${d.id}　${label(d.project)}</small><strong>${esc(d.title)}</strong>
         <small>${inScope ? '本期' : '已移出'} · 承诺 ${esc(d.due)}${latest ? ' · ' + esc(latest.label) + '原因 ' + esc(latest.text || '未记录') : ''}</small>
         <span class="pl-flags">${StatusView.flags(d)}</span></span>${StatusView.cell(d)}`,
        'pl-main'
      )}
        ${frozen(d) ? '<small>交接期间暂不可调整</small>' : btn('scope:' + d.id, inScope ? '移出本期' : '纳入本期', inScope ? 'outline' : 'soft')}</article>`;
    });
    return `<div class="pl-overview"><span>本期 <b>${included.length}</b> 条 · 已完成 <b>${done}</b> 条 · 已移出 ${list.length - included.length} 条</span>
      ${action('bases', '查看基线' + icon('next', 14), 'quiet')}</div>${rows.join('') || empty('没有符合条件的已排期需求')}`;
  }

  function adjustScope(d) {
    if (!d || frozen(d) || !inProject(d) || d.stage < 2) return denied();
    const title = scoped(d) ? '移出本期' : '纳入本期';
    pop(
      title,
      summary(
        `<b>REQ-${d.id} · ${esc(d.title)}</b><p>${title}只影响本期统计与之后的基线，已保存的基线不变。承诺日 ${esc(d.due)}、验收条件及当前待办均保留。</p>`
      ) + field('reason', '范围调整原因', 'area'),
      'scope:' + d.id,
      '确认' + title
    );
  }

  const currentItems = (pid) =>
    db.list
      .filter((d) => d.project === pid && scoped(d))
      .map(({ id, title, due, standard }) => ({ id, title, due, standard }));
  const versions = (pid) => db.snapshots.filter((s) => s.project === pid && manages(pid));
  const code = (s) => `BL-${String(s.id).padStart(3, '0')}`;
  function baselineRows() {
    return (
      db.snapshots
        .map((s, i) => {
          if (
            !manages(s.project) ||
            !matches(s.project, s.title, code(s), 'V' + s.version, db.accounts[s.who]?.name)
          )
            return '';
          return btn(
            'snapshot:' + i,
            `<span>${tag('V' + s.version, 'blue')} <b>${esc(s.title)}</b>
        <small>${code(s)}　${label(s.project)}　${s.items.length} 条</small></span>
        <span>保存人 · ${nameOf(s.who)}<small>${esc(s.at)}</small></span>${icon('next', 16)}`,
            'pl-version'
          );
        })
        .join('') || empty('暂无符合条件的范围基线', '选择负责的项目，保存已纳入本期的需求。')
    );
  }
  function capture() {
    const ids = db.projects.map((_, i) => i).filter(manages);
    if (!ids.length) return denied();
    const chosen = ids.includes(filters.pid)
      ? filters.pid
      : (ids.find((pid) => currentItems(pid).length) ?? ids[0]);
    pop(
      '保存范围基线',
      field('title', '基线名称') +
        `<label>项目<select name="project">${optionsFor(ids, chosen)}</select></label><div class="pl-preview" aria-live="polite"></div>`,
      'baseline',
      '保存基线'
    );
    const form = dialog.querySelector('form');
    const preview = () => {
      const pid = Number(form.elements.project.value);
      const items = currentItems(pid);
      form.querySelector('.pl-preview').innerHTML = items.length
        ? summary(
            `<b>V${versions(pid).length + 1} · 本期范围 ${items.length} 条</b><p>${nameOf(actor)} 保存每条需求的验收条件和承诺日期。</p>` +
              items.map((row) => `<p>REQ-${row.id}　${esc(row.title)}</p>`).join('')
          )
        : summary('该项目本期暂无需求，请选择其他项目或先纳入本期。');
      form.querySelector('.actions .primary').disabled = !items.length;
    };
    form.elements.project.addEventListener('change', preview);
    preview();
  }

  function snapshot(index) {
    const s = db.snapshots[index];
    if (!s || !manages(s.project)) return denied();
    const alternatives = versions(s.project).filter((v) => v !== s);
    pop(
      `V${s.version} · ${s.title}`,
      `<div class="pl-comparison"><small>${code(s)}　${label(s.project)}<br>保存人 · ${nameOf(s.who)}　${esc(s.at)}</small>
       <label>对照版本<select name="compare"><option value="">当前范围</option>${alternatives
         .map((v) => `<option value="${v.id}">V${v.version} · ${esc(v.title)}</option>`)
         .join('')}</select></label>
       <div class="pl-diff" aria-live="polite"></div></div>`
    );
    const selectVersion = dialog.querySelector('[name=compare]');
    const compare = () => {
      if (!manages(s.project)) return dialog.close();
      const to = alternatives.find((v) => String(v.id) === selectVersion.value);
      const before = new Map(s.items.map((item) => [item.id, item]));
      const after = new Map((to ? to.items : currentItems(s.project)).map((item) => [item.id, item]));
      const kinds = ['新增', '移出', '调整', '未变'];
      const rows = [...new Set([...before.keys(), ...after.keys()])]
        .map((id) => {
          const a = before.get(id),
            b = after.get(id);
          const kind = !a ? 0 : !b ? 1 : a.standard !== b.standard || a.due !== b.due ? 2 : 3;
          const title = `REQ-${id}　${esc((a || b).title)}`;
          const link =
            find(id)?.project === s.project ? btn('open:' + id, title + icon('next', 14), 'pl-link') : title;
          return {
            kind,
            row: `<article><div class="section-head">${link}${tag(kinds[kind], ['green', 'red', 'amber', 'grey'][kind])}</div>
          <div class="pl-pair">${a ? terms('V' + s.version, a.standard, a.due) : '<small>未纳入</small>'}
          ${b ? terms(to ? 'V' + to.version : '当前', b.standard, b.due) : '<small>未纳入</small>'}</div></article>`,
          };
        })
        .sort((a, b) => a.kind - b.kind);
      dialog.querySelector('.pl-diff').innerHTML =
        `<div class="pl-overview">V${s.version} → ${to ? 'V' + to.version : '当前范围'}
        <b>${kinds.map((k, i) => k + ' ' + rows.filter((r) => r.kind === i).length).join(' · ')}</b></div>` +
        rows.map((r) => r.row).join('');
    };
    selectVersion.addEventListener('change', compare);
    compare();
  }

  // 原单决定谁转单，新单采用项目最新发布的配置。
  function nextStep(d, c, index) {
    if (c.status !== '放到下期') return '';
    if (c.nextId) {
      const next = find(c.nextId);
      return `<div class="pl-follow">${next ? action('request:' + next.id, '查看新单 REQ-' + next.id + icon('next', 14)) : '已转新单'}
        <small>${nameOf(c.nextBy)} · ${esc(c.nextAt)}</small></div>`;
    }
    return `<div class="pl-follow"><small>下期待转单 · ${frozen(d) ? '交接完成后继续' : nameOf(followUpBy(d)) + ' 跟进'}</small>
      ${canConvert(d) ? action(`convert:${d.id}:${index}`, '转为新需求') : ''}</div>`;
  }
  function ledgerRows() {
    const all = db.list
      .filter(visible)
      .flatMap((d) => d.changes.map((c, i) => ({ d, c, i })))
      .filter(({ d, c, i }) =>
        matches(
          d.project,
          origin(d, i),
          d.title,
          c.proposal,
          c.reason,
          c.text,
          c.impact,
          c.note,
          db.accounts[c.who]?.name
        )
      );
    const pending = (c) => c.status === '放到下期' && !c.nextId;
    const rows = all
      .filter(({ c }) => {
        if (filters.status === '下期待转单') return pending(c);
        if (filters.status === '下期已转单') return !!c.nextId;
        return !filters.status || filters.status === c.status;
      })
      .sort((a, b) => b.c.at.localeCompare(a.c.at) || b.i - a.i);
    const parts = rows.map(
      ({ d, c, i }) =>
        `<article class="pl-change" data-record="${d.id}-${i}">${btn(
          'open:' + d.id,
          `<span><small>${origin(d, i)}　${label(d.project)}</small><strong>${esc(d.title)}</strong>
       <span>${esc(c.proposal || c.text)}</span><small>${nameOf(c.who)} · ${esc(c.at)}</small></span>
       ${orderState(d)}<span class="pl-decision"><small>本次变更</small>${changeLabel(c)}</span>${icon('next', 16)}`,
          'pl-main'
        )}
       ${nextStep(d, c, i)}</article>`
    );
    return `<div class="pl-overview"><b>共 ${rows.length} 项变更</b>
      ${action('next', '下期待转单 · ' + all.filter(({ c }) => pending(c)).length, 'pl-link')}</div>
      ${parts.join('') || empty('暂时没有匹配的变更', action('clear', '查看全部'))}`;
  }

  const special = (c) => ['暂停需求', '取消需求'].includes(c.kind);
  const proposal = (c, d) =>
    `<div class="pl-pair">${terms(d ? '当前验收条件' : '原验收条件', d ? d.standard : c.before, d ? d.due : c.oldDue)}
     ${
       special(c)
         ? `<div><small>申请处理</small><p>${esc(c.kind)}</p><b>${c.kind === '暂停需求' ? '复核日 ' + esc(c.review) : '同意后终止需求，保留历史'}</b></div>`
         : terms('拟调整为', c.text, c.suggestedDue || (c.status === '待评估' ? '待评估' : ''), '开发建议日')
     }</div>`;
  const applicant = (c) =>
    summary(`<small>${nameOf(c.who)} 发起变更　${esc(c.at)}</small>
    ${c.proposal && c.proposal !== c.text ? '<b>' + esc(c.proposal) + '</b>' : ''}<p>申请原因　${esc(c.reason)}</p>`);
  const opinion = (who, at, label, text) =>
    `<div class="pl-opinion"><small>${label} · ${nameOf(who)}　${esc(at)}</small><p>${esc(text)}</p></div>`;
  const consentOpinion = (c) =>
    c.consent
      ? opinion(c.consent.who, c.consent.at, '业务意见 · ' + esc(c.consent.choice), c.consent.text)
      : '';
  const canWithdraw = (d, c) =>
    d.mode &&
    !frozen(d) &&
    !closed(d) &&
    visible(d) &&
    enabled(actor, role) &&
    waiting(d) === c &&
    c.who === actor &&
    (!c.requesterRole || role === c.requesterRole) &&
    (isBusiness(d) || isOwner(d) || isLead(d));
  function withdraw(d, i) {
    const c = d?.changes[i];
    if (!c || !canWithdraw(d, c)) return denied();
    pop(
      '撤回变更',
      `<form class="pl-withdraw">${applicant(c)}
      ${summary('撤回后按最新办理进度继续，已发生的验收退回及开发进展不会被覆盖。')}
      ${field('note', '撤回原因', 'area')}
      <div class="actions">${btn('close', '取消', 'outline')}<button class="reject">确认撤回</button></div></form>`
    );
    dialog.querySelector('.pl-withdraw').addEventListener('submit', (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      if (find(d.id) !== d || !canWithdraw(d, c)) return explain(form, '变更已处理或权限已更新，无法撤回。');
      const text = form.elements.note.value.trim();
      if (!text) return explain(form, '请填写撤回原因。');
      const at = stamp();
      Object.assign(c, { status: '已撤回', withdrawn: { who: actor, at, text } });
      d.logs.push({ label: '撤回变更', text, at, who: actor });
      save();
      dialog.close();
      render();
      toast('已撤回变更，原约定保持不变');
    });
  }
  function history(d) {
    const rows = d.changes
      .map(
        (c, i) =>
          `<article class="change pl-change" data-change="${d.id}-${i}" tabindex="-1">
      <div class="section-head"><b>变更 ${i + 1}</b>${changeLabel(c)}</div>
      ${opinion(c.who, c.at, '变更申请', c.proposal || c.text)}
      <p>申请原因　${esc(c.reason)}</p>${proposal(c)}
      ${(c.revisions || []).map((r) => opinion(r.who, r.at, r.label, r.text)).join('')}
      ${c.impact ? opinion(c.assessor, c.assessed, '开发评估', c.impact) : ''}
      ${consentOpinion(c)}
      ${c.note ? opinion(c.decider, c.decided, coordinated(d) ? '项目决定' : '业务决定', c.note) : ''}
      ${c.withdrawn ? opinion(c.withdrawn.who, c.withdrawn.at, '变更撤回', c.withdrawn.text) : ''}
      ${c.newDue ? `<p>决定后交付日　${esc(c.newDue)}${c.rework ? ' · 需重新交付' : ''}</p>` : ''}
      ${c.pastReason ? `<p>历史补录　${esc(c.pastReason)}</p>` : ''}
      ${canWithdraw(d, c) ? action('withdraw:' + d.id + ':' + i, '撤回变更', 'outline') : ''}
      ${nextStep(d, c, i)}</article>`
      )
      .reverse();
    return `<section class="pl-history"><div class="section-head"><h2>变更记录</h2>
      ${canChange(d) ? btn('change', '提出变更', 'soft') : ''}</div>
      ${rows.join('') || empty('暂无变更', '范围调整与审批意见会保留在这里。')}</section>`;
  }

  function targetFor(d, author) {
    const p = db.owners[d.project];
    const next = { project: d.project, author, mode: p.mode };
    const members = Modes.candidates(next);
    if (!members.length) return { error: '没有可承接这张需求的项目开发人员，请先调整项目成员。' };
    if (p.mode === 'managed' && !enabled(Modes.manager(next), 'lead'))
      return { error: '暂时没有有效的项目负责人，请先修复项目任命。' };
    const direct = p.mode === 'direct';
    const options = members
      .map(
        (u) =>
          `<option value="${esc(u.id)}" ${direct && (members.length === 1 || u.id === p.owner) ? 'selected' : ''}>${esc(u.name)} · ${esc(u.team)}</option>`
      )
      .join('');
    const info = direct
      ? '只有指定开发可接单。'
      : p.mode === 'pool'
        ? esc(p.team) + ' 共享待认领，意向仅供参考。'
        : '由' + nameOf(Modes.manager(next)) + '指派，意向仅供参考。';
    return {
      html: `<label>${direct ? '指定开发' : '期望对接人（选填）'}<select name="developer" ${direct ? 'required' : ''}>
        <option value="">${direct ? '请选择开发人员' : '不指定意向'}</option>${options}</select></label>
        <small>${esc(Modes.label(p.mode))} · V${p.version} · ${info}</small>`,
    };
  }

  function convert(d, i) {
    const c = d?.changes[i];
    if (!c || !canConvert(d) || c.status !== '放到下期' || c.nextId) return denied();
    const config = db.owners[d.project];
    if (!config) return pop('暂时无法转单', '项目信息不可用，请联系管理员。');
    const version = config.version;
    const people = eligible('biz').filter((u) => coordinated(d) || u.id === actor);
    if (!people.length) return pop('暂时无法转单', '暂无可用的业务经办人，请管理员先启用业务账号。');
    const prior = business(d);
    const valid = enabled(prior, 'biz');
    const choices = people
      .map(
        (u) =>
          `<option value="${esc(u.id)}" ${u.id === prior ? 'selected' : ''}>${esc(u.name)} · ${esc(u.username)}</option>`
      )
      .join('');
    pop(
      '转为新需求',
      `<form class="pl-convert">${summary(`${origin(d, i)}　${label(d.project)}
      <p>${d.mode ? '新单按最新项目配置提交' : '新单进入接单队列'}，原单约定和验收状态保留。</p>`)}
      ${field('title', '新需求标题', 'text', d.title)}
      ${valid ? '' : '<p>原业务经办人已不可用，请重新选择。</p>'}
      <label>新单业务经办人<select name="author" required><option value="">请选择业务经办人</option>${choices}</select></label>
      ${d.mode ? '<div class="pl-destination" aria-live="polite"></div>' : ''}
      ${field('wanted', '期望使用日', 'date', '', false)}
      ${summary('期望结果　' + esc(c.text))}
      <div class="actions">${btn('close', '取消', 'outline')}<button class="primary">确认转单</button></div></form>`
    );
    const form = dialog.querySelector('.pl-convert');
    if (d.mode) {
      const update = () => {
        const dest = targetFor(d, form.elements.author.value);
        form.querySelector('.pl-destination').innerHTML = dest.error ? summary(dest.error) : dest.html;
        form.querySelector('.primary').disabled = !!dest.error;
      };
      form.elements.author.addEventListener('change', update);
      update();
    }
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (
        !canConvert(d) ||
        find(d.id) !== d ||
        c.nextId ||
        c.status !== '放到下期' ||
        config !== db.owners[d.project] ||
        config.version !== version
      )
        return explain(form, '变更已处理或负责人已更新，请重新查看。');
      const { title, author, wanted, developer } = form.elements;
      if (!title.value.trim()) return explain(form, '请填写新需求标题。');
      if (!enabled(author.value, 'biz') || (!coordinated(d) && author.value !== actor))
        return explain(form, '请选择可用的业务经办人。');
      if (d.mode) {
        const issue = Modes.validate(
          { project: d.project, policyVersion: String(version), recipient: developer?.value },
          author.value
        );
        if (issue) return explain(form, issue);
      } else if (!Projects.receivers(d.project).some((u) => u.id === db.owners[d.project].owner))
        return explain(form, '项目接单配置已失效，请联系管理员确认接收团队与默认开发。');
      const next = createDemand(
        {
          title: title.value.trim(),
          project: d.project,
          priority: d.priority,
          wanted: wanted.value,
          desc: (c.proposal || c.text) + '\n' + c.reason,
          goal: c.text,
        },
        author.value
      );
      if (d.mode) Modes.bind(next, developer?.value || '');
      next.origin = { id: d.id, change: i + 1 };
      const at = stamp();
      Object.assign(c, { nextId: next.id, nextAt: at, nextBy: actor });
      next.logs[0] = {
        who: actor,
        at,
        label: coordinated(d) ? '项目负责人代建下期需求' : '业务提交下期需求',
        text: origin(d, i),
      };
      d.logs.push({ who: actor, at, label: '下期变更已转单', text: `变更 ${i + 1} → REQ-${next.id}` });
      save();
      dialog.close();
      // 切换模式后，原负责人未必有新单权限，不自动切换到其他人员的账号。
      if (visible(next)) route('#' + next.id);
      else render();
      toast('已转为新需求 REQ-' + next.id);
    });
  }

  const same = (a, b) => a.trim().replace(/\s+/g, ' ') === b.trim().replace(/\s+/g, ' ');
  const needsConsent = (d, c) =>
    d.mode === 'managed' && (special(c) || !same(c.text, d.standard) || c.suggestedDue !== d.due);
  const approved = (d, c) =>
    !needsConsent(d, c) || (c.consent?.choice === '同意调整' && c.consent.who === business(d));
  function choices(d, c) {
    const items = ['维持原约定'];
    if (!special(c)) items.push('放到下期');
    if (approved(d, c)) items.push(special(c) ? '同意' + c.kind : '本期增加');
    if (d.mode) items.push('退回重评');
    return items;
  }

  function decision(d, c) {
    pop(
      '决定变更',
      applicant(c) +
        proposal(c, d) +
        opinion(c.assessor, c.assessed, '开发评估', c.impact) +
        consentOpinion(c) +
        (approved(d, c)
          ? ''
          : summary('当前业务经办人尚未同意这项调整，无法直接采纳。若要继续协商，请退回开发重新评估。')) +
        select('decision', '处理方式', choices(d, c)) +
        `<div class="pl-adjust">
      ${field('due', '新承诺交付日', 'date', c.suggestedDue || d.due)}
      <label class="pl-check"><input type="checkbox" name="rework">即使验收条件未变，也要求重新交付</label>
      </div><div class="summary pl-impact" aria-live="polite"></div>` +
        field('text', '决策说明', 'area', '', true, '请说明决定的依据'),
      'decide',
      '确认决定'
    );
    const form = dialog.querySelector('form');
    const { decision, due, rework } = form.elements;
    const changed = !same(c.text, d.standard);
    const adjust = () => {
      const adding = decision.value === '本期增加';
      const optIn = adding && d.stage === 4 && !changed;
      form.querySelector('.pl-adjust').hidden = !adding;
      due.disabled = !adding;
      due.required = adding;
      // 日期须使用开发评估、业务确认过的版本，另议日期时退回重评。
      due.readOnly = !!d.mode;
      rework.disabled = !optIn;
      rework.parentElement.hidden = !optIn;
      if (!adding || due.value === d.due) form.querySelector('.date-warning')?.remove();
      const repeat = adding && d.stage === 4 && (changed || rework.checked);
      let impact;
      if (decision.value === '退回重评')
        impact = '说明需要修改的内容，开发重新评估后再确认。当前承诺保持不变。';
      else if (decision.value === '同意暂停需求')
        impact = '保留当前办理阶段，暂停交付和验收。恢复时需重新确认，承诺日期不自动顺延。';
      else if (decision.value === '同意取消需求') impact = '此需求将终止，历史材料、意见和办理记录保留。';
      else if (decision.value === '放到下期')
        impact =
          '本期约定不变。进入下期清单，由' + (coordinated(d) ? '项目负责人' : '业务经办人') + '跟进转单。';
      else if (!adding) impact = '保留现有验收条件、承诺日期和办理进度。';
      else if (!changed && due.value === d.due && !repeat)
        impact = '验收条件、承诺日期均未变化。确认后按「维持原约定」记录，保持原办理进度。';
      else {
        impact =
          (changed ? '验收条件有调整。' : '验收条件未变。') +
          (due.value === d.due ? '承诺日期不变。' : `交付日由 ${d.due} 调整为 ${due.value || '待填写'}。`);
        if (repeat) impact += '本轮不再验收，退回开发重新交付。请在决策说明中写明重交理由。';
        else if (d.stage === 4) impact += '继续本轮验收。';
        if (d.forecast) impact += '开发预计日期将清空，请重新评估。';
      }
      form.querySelector('.pl-impact').textContent = impact;
    };
    form.addEventListener('input', adjust);
    adjust();
  }

  function open(cmd, n, d) {
    if (cmd === 'scope') return adjustScope(find(n));
    if (cmd === 'baseline') return capture();
    if (cmd === 'snapshot') return snapshot(n);
    if (!canAct(cmd, d)) return denied();
    const c = waiting(d);
    if (cmd === 'change') {
      pop(
        '提出变更',
        summary('当前承诺 ' + esc(d.due) + ' · ' + esc(d.standard)) +
          (d.mode ? select('kind', '申请类型', ['调整交付约定', '暂停需求', '取消需求']) : '') +
          `<div class="pl-terms">${field('proposal', '变更内容', 'text', '', false, '未填写时使用调整后的验收条件')}
          ${field('text', '调整后的验收条件', 'area', d.standard)}</div>` +
          (d.mode ? field('review', '暂停复核日', 'date') : '') +
          field('reason', '变更原因', 'area'),
        cmd,
        '申请变更'
      );
      if (d.mode) {
        const { kind, review, text, proposal } = dialog.querySelector('form').elements;
        const adjust = () => {
          const regular = kind.value === '调整交付约定';
          text.closest('.pl-terms').hidden = !regular;
          text.disabled = proposal.disabled = !regular;
          text.required = regular;
          review.required = kind.value === '暂停需求';
          review.disabled = review.parentElement.hidden = !review.required;
          review.min = stamp().slice(0, 10);
        };
        kind.addEventListener('change', adjust);
        adjust();
      }
    } else if (cmd === 'impact') {
      pop(
        '评估变更',
        applicant(c) +
          proposal(c, d) +
          field('text', '影响评估', 'area') +
          (special(c) ? '' : field('due', '建议交付日', 'date', d.due)),
        cmd,
        '提交评估'
      );
    } else if (cmd === 'consent') {
      pop(
        '确认变更方案',
        applicant(c) +
          proposal(c, d) +
          opinion(c.assessor, c.assessed, '开发评估', c.impact) +
          select('choice', '业务意见', ['同意调整', '不同意调整', '退回重评']) +
          field('text', '意见说明', 'area') +
          summary('同意后交项目负责人决定。不同意时不能改动原约定，退回重评由开发重新评估。'),
        cmd,
        '提交业务意见'
      );
    } else decision(d, c);
  }

  function reassess(c, who, at, text, log) {
    const records = (c.revisions ||= []);
    records.push({
      who: c.assessor,
      at: c.assessed,
      label: '上次开发评估',
      text: c.impact + (special(c) ? '' : ' · 建议日 ' + c.suggestedDue),
    });
    if (c.consent) records.push({ ...c.consent, label: '上次业务意见 · ' + c.consent.choice });
    records.push({ who, at, label: '退回重评', text });
    for (const key of ['impact', 'suggestedDue', 'assessor', 'assessed', 'consent']) delete c[key];
    c.status = '待评估';
    log('退回变更重评', text);
    return '已退回开发重新评估';
  }

  function submit({ cmd, arg, d, x, form, at, who, log }) {
    if (cmd === 'scope') {
      const row = find(arg);
      if (!row || frozen(row) || !inProject(row) || row.stage < 2)
        return explain(form, '请重新核对负责项目和需求状态。');
      row.scope = !scoped(row);
      row.logs.push({ at, who, label: row.scope ? '纳入本期' : '移出本期', text: x.reason });
      return row.scope ? '已纳入本期，保留原承诺' : '已移出本期，保留原承诺';
    }
    if (cmd === 'baseline') {
      const pid = Number(x.project);
      if (!manages(pid)) return explain(form, '仅项目负责人可以保存本项目基线。');
      const items = currentItems(pid);
      if (!items.length) return explain(form, '该项目本期暂无需求，请选择其他项目。');
      db.snapshots.unshift({
        id: db.snapshots.length + 1,
        version: versions(pid).length + 1,
        project: pid,
        title: x.title,
        who,
        at,
        items,
      });
      filters.pid = pid;
      filters.q = '';
      filters.status = '';
      return '已保存范围基线 V' + db.snapshots[0].version;
    }
    if (!canAct(cmd, d)) return explain(form, '当前无法办理此变更，请重新查看。');
    const c = waiting(d);
    if (cmd === 'change') {
      if (d.mode && !['调整交付约定', '取消需求', '暂停需求'].includes(x.kind))
        return explain(form, '请选择变更申请类型。');
      if (x.kind === '暂停需求' && (!x.review || x.review < stamp().slice(0, 10)))
        return explain(form, '请填写今天或之后的复核日期。');
      const proposal = special(x) ? x.kind : x.proposal || x.text;
      d.changes.push({
        who,
        at,
        ...(d.mode ? { kind: x.kind, review: x.review, requesterRole: role } : {}),
        text: special(x) ? d.standard : x.text,
        reason: x.reason,
        proposal,
        before: d.standard,
        oldDue: d.due,
        status: '待评估',
      });
      log('提出变更', proposal);
      return '已提交给开发跟进人评估';
    } else if (cmd === 'impact') {
      Object.assign(c, {
        impact: x.text,
        suggestedDue: special(c) ? d.due : x.due,
        assessor: who,
        assessed: at,
        status: '待决策',
      });
      if (needsConsent(d, c)) c.status = '待业务确认';
      log('完成变更评估', x.text + (special(c) ? '' : ' · 建议交付日 ' + x.due));
      if (c.status === '待业务确认') return '已提交给业务经办人确认调整方案';
      return coordinated(d) ? '已提交给项目负责人决定' : '已提交给业务经办人决定';
    } else if (cmd === 'consent') {
      if (x.choice === '退回重评') return reassess(c, who, at, x.text, log);
      if (!['同意调整', '不同意调整'].includes(x.choice)) return explain(form, '请选择业务意见。');
      c.consent = { who, at, text: x.text, choice: x.choice };
      c.status = '待决策';
      log('业务意见 · ' + x.choice, x.text);
      return '已提交给项目负责人决定';
    } else {
      if (!choices(d, c).includes(x.decision)) return explain(form, '本次变更不支持该处理方式，请重新查看。');
      if (x.decision === '退回重评') return reassess(c, who, at, x.text, log);
      if (special(c) && x.decision === '同意' + c.kind) {
        const cancel = c.kind === '取消需求';
        if (!cancel && c.review < stamp().slice(0, 10))
          return explain(form, '复核日期已过，请保留原约定并重新提出申请。');
        d.exception = cancel ? 'reject' : 'defer';
        d.cancelled = cancel;
        d.reason = { text: x.text, who, at, review: c.review };
        Object.assign(c, { status: cancel ? '已取消' : '已暂缓', decider: who, decided: at, note: x.text });
        log('变更决定 · ' + c.status, x.text + (cancel ? '' : ' · 复核日 ' + c.review));
        return '需求' + c.status;
      }
      const adding = x.decision === '本期增加';
      if (d.mode && adding && x.due !== c.suggestedDue)
        return explain(form, '当前日期与评估方案不符，需要调整请退回重评。');
      const changed = !same(c.text, d.standard);
      const rework = adding && d.stage === 4 && (changed || !!x.rework);
      const apply = adding && (changed || d.due !== x.due || rework);
      if (apply && d.due !== x.due && pastDate(form, x.due)) return false;
      const status = adding && !apply ? '维持原约定' : x.decision;
      Object.assign(c, {
        status,
        decider: who,
        decided: at,
        note: x.text,
        rework,
        newDue: apply ? x.due : d.due,
        pastReason: apply && x.due !== d.due ? x.pastReason : '',
      });
      if (apply) {
        d.standard = c.text;
        d.due = x.due;
        if (d.forecast) d.forecast = '';
        if (rework) {
          d.stage = 3;
          last(d.rounds).result = {
            who,
            at,
            changed: true,
            text: (coordinated(d) ? '项目' : '业务') + '决定重新交付。' + x.text,
          };
        }
      }
      log('变更决定 · ' + status, x.text + (c.pastReason ? ' · 历史补录 ' + c.pastReason : ''));
      if (status === '放到下期') return '已加入变更记录中的下期清单';
      return rework ? '已退回开发重新交付' : '已确认 · ' + status;
    }
  }

  document.addEventListener('input', (e) => {
    const key = e.target.dataset.planFilter;
    if (!key) return;
    filters[key] = key === 'pid' ? Number(e.target.value) : e.target.value;
    $('#pl-results').innerHTML = results();
  });
  document.addEventListener('click', (e) => {
    const control = e.target.closest('[data-plan]');
    if (!control) return;
    const [cmd, id, index] = control.dataset.plan.split(':');
    if (cmd === 'convert') return convert(find(id), Number(index));
    if (cmd === 'withdraw') return withdraw(find(id), Number(index));
    if (cmd === 'request') return find(id) ? route('#' + id) : denied();
    if (cmd === 'bases') {
      const pid = filters.pid;
      navigate('base');
      filters.pid = pid;
    } else if (cmd === 'next') filters.status = '下期待转单';
    else if (cmd === 'clear') reset();
    render();
  });
  // 台账中同一需求可出现多次，打开时定位点击的那一条。
  document.addEventListener(
    'click',
    (e) => {
      const record = e.target.closest('[data-record]')?.dataset.record;
      if (!record || !e.target.closest('.pl-main')) return;
      requestAnimationFrame(() => {
        const row = $(`[data-change="${record}"]`);
        if (row && row.parentElement.querySelectorAll('.change').length > 1) {
          row.focus({ preventScroll: true });
          row.scrollIntoView({ block: 'center' });
        }
      });
    },
    true
  );
  return { view, history, open, submit, job, method, canConvert, reassess };
})();
