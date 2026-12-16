'use strict';

// 看板和清单使用同一组结果。交接人、交付人和验收人各自取自对应记录。
const Delivery = (() => {
  // 六个正常阶段直接沿用单据编号。已终止按结论单列，不计入完成。
  function columns() {
    return [
      ...WorkStatus.phases.map((_, i) => StatusView.phase(i)),
      ...['未采纳', '已撤销', '已取消'].map((title) => ({
        title: StatusView.label(title),
        icon: 'doc',
        tone: 'slate',
      })),
    ];
  }
  const lane = (d) => (d.cancelled ? (d.stage >= 2 ? 8 : 7) : d.exception === 'reject' ? 6 : d.stage);
  const publicLog = (d) => last(permittedLogs(d));
  const defaults = () => ({
    q: '',
    group: 'all',
    project: '',
    owner: '',
    priority: '',
    sort: 'risk',
    layout: 'list',
    size: '15',
    page: 1,
    fromStage: null,
    active: null,
    expanded: null,
    stage: '',
    detail: '',
    more: false,
  });
  let state = defaults();
  const selected = () =>
    db.list.find((d) => String(d.id) === dialog.querySelector('[data-preview]')?.dataset.preview);
  const short = (date) => date?.slice(5, 10).replace('-', '/');
  const perLane = 3;
  const date = () => stamp().slice(0, 10);
  function risk(d, today = date()) {
    return StatusView.describe(d, today).flags.some((f) =>
      ['overdue', 'forecast', 'near', 'blocked'].includes(f.key)
    );
  }
  const groups = [
    ['all', '全部', () => true],
    ['todo', '待我处理', (d) => todo(d)],
    ['risk', '交付风险', (d, today) => risk(d, today)],
    ['returned', '退回修改', (d) => returned(d) && !closed(d)],
    ['change', '待定变更', (d) => waiting(d)],
    ['closed', '已结束', (d) => closed(d)],
  ];
  function search(d, q) {
    if (!q) return true;
    const people = [
      d.author,
      business(d),
      d.owner,
      nextRole(d),
      mainRole(d),
      manager(d),
      d.reason?.who,
      d.origin ? d.logs[0].who : undefined,
      ...d.rounds.flatMap((r) => [r.who, r.result?.who]),
      ...d.changes.flatMap((c) => [c.who, c.assessor, c.decider]),
    ];
    if (internal(d)) people.push(...(d.tasks || []).map((t) => t.owner));
    return [
      d.title,
      'REQ-' + d.id,
      columns()[lane(d)].title,
      stateTitle(d),
      StatusView.label(stateTitle(d)),
      Projects.label(d.project),
      d.mode ? Modes.label(d.mode) : '',
      ...people.map((id) => db.accounts[id]?.name),
    ].some((v) => v?.toLowerCase().includes(q));
  }
  function scope() {
    const q = state.q.trim().toLowerCase();
    return db.list.filter(
      (d) =>
        visible(d) &&
        (!state.project || String(d.project) === state.project) &&
        (!state.owner || (d.owner || 'none') === state.owner) &&
        (!state.priority || d.priority === state.priority) &&
        (!state.stage || lane(d) === Number(state.stage)) &&
        (!state.detail || stateTitle(d) === state.detail) &&
        search(d, q)
    );
  }
  const rank = (d, today) =>
    closed(d)
      ? 6
      : risk(d, today)
        ? d.due < today
          ? 0
          : 1
        : returned(d)
          ? 2
          : waiting(d)
            ? 3
            : todo(d)
              ? 4
              : 5;
  const byDate = (a, b) => (a.due || '9999').localeCompare(b.due || '9999');
  function matches(base = scope()) {
    const group = groups.find(([id]) => id === state.group);
    const today = date();
    const byRisk = new Map();
    const byUpdate = new Map();
    const filtered = base.filter((d) => group[2](d, today));
    for (const d of filtered) {
      if (state.sort === 'risk') byRisk.set(d, rank(d, today));
      if (state.sort === 'updated') byUpdate.set(d, publicLog(d).at);
    }
    return filtered.sort((a, b) => {
      if (state.sort === 'updated') return byUpdate.get(b).localeCompare(byUpdate.get(a)) || b.id - a.id;
      if (state.sort === 'due') return byDate(a, b) || b.id - a.id;
      if (state.sort === 'priority')
        return (
          ['高', '普通', '低'].indexOf(a.priority) - ['高', '普通', '低'].indexOf(b.priority) || byDate(a, b)
        );
      return byRisk.get(a) - byRisk.get(b) || byDate(a, b) || b.id - a.id;
    });
  }
  function button(action, html, cls = '', title = '') {
    return `<button type="button" data-board="${esc(action)}" class="${cls}" ${title ? 'aria-label="' + esc(title) + '" title="' + esc(title) + '"' : ''}>${html}</button>`;
  }
  function picker(key, label, items) {
    return `<select aria-label="${label}" data-pick="${key}">${items.map(([v, t]) => `<option value="${esc(v)}" ${v === state[key] ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
  }
  function filterBar() {
    const records = db.list.filter(visible);
    const projects = new Set(records.map((d) => d.project));
    const owners = new Set(records.map((d) => d.owner));
    const count =
      ['owner', 'priority', 'project', 'detail'].filter((k) => state[k]).length +
      Number(state.sort !== 'risk');
    const project = picker('project', '选择项目', [
      ['', '全部项目'],
      ...db.projects.flatMap((_, i) => (projects.has(i) ? [[String(i), Projects.label(i)]] : [])),
    ]);
    const owner = picker('owner', '开发跟进人', [
      ['', '全部开发'],
      ['none', db.coop ? '尚未指定开发' : '待接单'],
      ...Object.values(db.accounts)
        .filter((p) => owners.has(p.id))
        .map((p) => [p.id, p.name]),
    ]);
    const priority = picker('priority', '优先级', [
      ['', '优先级'],
      ...['高', '普通', '低'].map((v) => [v, v + '优先级']),
    ]);
    const sort = picker('sort', '排列顺序', [
      ['risk', '风险优先'],
      ['due', '承诺日升序'],
      ['priority', '优先级降序'],
      ['updated', '最近更新'],
    ]);
    const stage = picker('stage', '按阶段查看', [
      ['', '全部阶段'],
      ...columns()
        .slice(0, db.coop ? 9 : 7)
        .map((item, i) => [String(i), item.title]),
    ]);
    const detail = picker('detail', '按办理状态查看', [
      ['', '全部办理状态'],
      ...WorkStatus.states.map((s) => [s, StatusView.label(s)]),
    ]);
    return `<div class="bd-toolbar">
      <label>${icon('search', 17)}<input type="search" id="bd-search" placeholder="搜索单号、标题或人员" aria-label="搜索看板" value="${esc(state.q)}"><span aria-hidden="true">搜需求</span></label>
      ${stage}
      ${button('more', icon('gear', 16) + '筛选' + (count ? ' ' + count : ''), 'bd-more outline ' + (state.more ? 'bd-on' : ''))}
      <div class="bd-filters ${state.more ? 'expanded' : ''}">${detail}${project}${owner}${priority}${sort}</div>
      ${button('clear', icon('redo', 15) + '<span>重置</span>', 'bd-clear', '重置看板筛选')}
    </div>`;
  }
  function summary(base) {
    const today = date();
    return groups
      .map(
        ([key, label, include]) =>
          `<button type="button" data-board="group:${key}" aria-pressed="${key === state.group}" class="${key === state.group ? 'current' : ''}">
        ${label}<b>${base.filter((d) => include(d, today)).length}</b></button>`
      )
      .join('');
  }
  function view() {
    const url = new URL(location.href);
    if (volumeMode) url.searchParams.delete('volume');
    else url.searchParams.set('volume', '200');
    url.hash = 'board';
    const base = scope();
    return `<div class="delivery${db.statusPrefs?.showDates === false ? ' bd-no-dates' : ''}">
      <div class="bd-title"><div><h1>交付看板</h1>
        ${db.coop ? btn('guide', icon('layers', 14) + '协作体验', 'bd-volume') : `<a class="bd-volume" href="${esc(url.href)}">${icon('switch', 14)}${volumeMode ? '返回常规样例' : '体验 200 条'}</a>`}</div>
        <div class="bd-modes" aria-label="显示方式">${[
          ['list', 'doc', '清单'],
          ['lanes', 'board', '分栏'],
        ]
          .map(
            ([key, svg, label]) =>
              `<button data-board="layout:${key}" aria-pressed="${state.layout === key}">${icon(svg, 16)}${label}</button>`
          )
          .join('')}</div>
      </div>
      <div class="bd-controls">
        <div class="bd-scope" id="bd-summary">${summary(base)}</div>${filterBar()}
      </div>
      <div id="bd-results" class="bd-${state.layout}-mode">${results(matches(base))}</div>
    </div>`;
  }
  function cardDate(d) {
    if (d.exception === 'reject') return '决定 ' + short(d.reason.at);
    if (d.stage === 5)
      return `<span class="bd-finish">${icon('done', 14)}<span>${short(last(d.rounds)?.result?.at)}</span> <span>验收通过</span></span>`;
    if (!d.due) return d.wanted ? '期望 ' + short(d.wanted) : '尚未排期';
    return (
      `<span>承诺 ${short(d.due)}</span>` +
      (d.forecast && d.forecast !== d.due
        ? `<span class="${d.forecast > d.due ? 'late' : ''}">预计 ${short(d.forecast)}</span>`
        : '')
    );
  }
  function signals(d) {
    const chips = [StatusView.flags(d)];
    if (!closed(d) && d.scope === false && d.stage >= 2) chips.push(tag('本期范围外', 'grey'));
    return chips.join('');
  }
  function handoff(d) {
    if (d.cancelled) return person(d.reason.who) + '<span>' + stateTitle(d) + '</span>';
    if (d.exception === 'reject') return person(d.reason.who) + '<span>决定不采纳</span>';
    if (d.stage === 5) return person(last(d.rounds)?.result?.who) + '<span>已验收</span>';
    if (d.recovery && !d.transfer) return '<span>等待管理员指定接手人</span>';
    if (d.transfer && d.mode) return person(d.transfer.to) + '<span>确认接手</span>';
    const change = waiting(d);
    const mine = change ? nextRole(d) === actor && nextJob(d) === role : todo(d);
    const who = !change && taskMine(d) ? actor : nextRole(d);
    const main = change
      ? `<span class="bd-main">主单 · ${esc(StatusView.phase(d.stage).title)} ${nameOf(mainRole(d))}</span>`
      : '';
    const task =
      change && taskMine(d) ? `<span class="bd-main bd-mine">我的内部任务${icon('next', 13)}</span>` : '';
    const action = d.stage === 0 && !d.mode ? '同组可接单' : suggestions(d);
    return `${main}${Modes.queue(d) ? esc(Modes.handoff(d)) : person(who)}<span class="${mine ? 'bd-mine' : ''}">${action}${mine ? icon('next', 13) : ''}</span>${task}`;
  }
  function ticket(d) {
    const stage = StatusView.cell(d, state.layout === 'lanes');
    const priority =
      d.priority === '普通' || db.statusPrefs?.showPriority === false
        ? ''
        : `<span class="bd-prio ${d.priority === '高' ? 'high' : ''}">${icon('priority', 13)}${d.priority}</span>`;
    const project =
      db.statusPrefs?.showProject === false
        ? ''
        : `<span>${esc(db.projects[d.project])}${d.mode ? ' · ' + Modes.label(d.mode) : ''}</span>`;
    const title = `<span class="bd-subject"><strong title="${esc(d.title)}">${esc(d.title)}</strong>
        <span class="bd-meta"><code>REQ-${d.id}</code>${project}${priority}</span></span>`;
    const dates = db.statusPrefs?.showDates === false ? '' : `<span class="bd-date">${cardDate(d)}</span>`;
    const person = `<span class="bd-assignee">${handoff(d)}</span>`;
    const flags = `<span class="bd-flags">${signals(d)}</span>`;
    const body =
      state.layout === 'list'
        ? title + stage + person + dates + flags + icon('next', 15)
        : title + `<span class="bd-stamps">${stage}${flags}</span>` + dates + person;
    return button('preview:' + d.id, body, 'bd-ticket' + (state.active === d.id ? ' bd-selected' : ''));
  }

  function pager(total, pages, start) {
    const current = state.page;
    const turn = (key, label, disabled) =>
      `<button type="button" data-board="page:${key}" aria-label="${label}" ${disabled ? 'disabled' : ''}>${icon(key, 16)}</button>`;
    const relevant = new Set([1, 2, 3, pages - 1, pages, current - 1, current, current + 1]);
    let links = '',
      previous = 0;
    for (const n of [...relevant].filter((n) => n > 0 && n <= pages).sort((a, b) => a - b)) {
      if (n - previous > 1) links += '<span aria-hidden="true">…</span>';
      links += `<button type="button" data-board="page:${n}" aria-label="第 ${n} 页" ${n === current ? 'aria-current="page"' : ''}>${n}</button>`;
      previous = n;
    }
    const jump =
      pages > 1
        ? `<label class="bd-jump">
      ${current} / ${pages}${icon('down', 13)}
      <select aria-label="跳到指定页" data-pick="page">${Array.from({ length: pages }, (_, i) => `<option value="${i + 1}" ${current === i + 1 ? 'selected' : ''}>第 ${i + 1} 页</option>`).join('')}</select>
    </label>`
        : '';
    return `<div class="bd-pager">
      <span aria-live="polite">${start + 1}–${Math.min(total, start + Number(state.size))} <span> / </span> ${total} 条</span>
      ${picker(
        'size',
        '每页条数',
        ['15', '30', '50'].map((v) => [v, v + ' 条/页'])
      )}
      <div class="bd-pages">${turn('prev', '上一页', current === 1)}<div>${links}</div>
        ${jump}${turn('next', '下一页', current === pages)}</div></div>`;
  }

  // 合计和前后跳转按完整筛选结果计算，只为所在页生成行。
  function listView(list) {
    const size = Number(state.size);
    const pages = Math.ceil(list.length / size);
    const index = list.findIndex((d) => d.id === state.active);
    state.page = index >= 0 ? Math.floor(index / size) + 1 : Math.max(1, Math.min(state.page, pages));
    const start = (state.page - 1) * size;
    return `<div class="bd-head"><span>${db.statusPrefs?.showProject === false ? '需求' : '需求 / 所属项目'}</span><span>阶段 / 状态</span><span>经办人 / 下一步</span>
      ${db.statusPrefs?.showDates === false ? '' : '<span>交付时间</span>'}<span>风险及异常</span></div>
      <div class="bd-list" role="region" aria-label="交付清单" tabindex="0">${list
        .slice(start, start + size)
        .map(ticket)
        .join('')}</div>
      ${pager(list.length, pages, start)}`;
  }

  function laneView(list) {
    const lanes = columns();
    const sets = lanes.map(() => []);
    for (const d of list) sets[lane(d)].push(d);
    const stages = lanes.map((_, i) => i).filter((i) => sets[i].length);
    const exceptions = stages.filter((i) => i >= 6);
    const standard = stages.filter((i) => i < 6);
    if (!standard.length) standard.push(...exceptions.splice(0));
    if (!standard.includes(state.expanded)) state.expanded = null;
    const tabs = exceptions
      .map((i) =>
        button(
          'focus:' + i,
          icon(lanes[i].icon, 16) + esc(lanes[i].title) + `<b>${sets[i].length}</b>` + icon('next', 14),
          'ws-slate lane-' + i
        )
      )
      .join('');
    const cols = standard
      .map((i) => {
        const { title: label, icon: svg, tone } = lanes[i];
        const items = sets[i],
          count = items.length;
        const index = items.findIndex((d) => d.id === state.active);
        const begin = index < perLane ? 0 : Math.min(count - perLane, index);
        const heading = icon(svg, 16) + esc(label) + `<b>${count}</b>`;
        return `<div class="bd-lane ws-${tone} lane-${i} ${state.expanded === i ? 'expanded' : ''}">
        ${button('focus:' + i, heading + icon('next', 15), 'bd-heading', '查看' + label + '全部 ' + count + ' 条')}
        <button class="bd-toggle" data-board="toggle:${i}" aria-expanded="${state.expanded === i}" aria-label="展开或收起${label}">${icon('down', 15)}</button>
        <div class="bd-stack">${items
          .slice(begin, begin + perLane)
          .map(ticket)
          .join('')}
          ${button('full:' + i, '查看全部 ' + count + ' 条' + icon('next', 14), 'bd-all')}
        </div></div>`;
      })
      .join('');
    return `<div class="bd-lane-note"><span>共 ${list.length} 条 · 每栏最多 ${perLane} 条</span>${tabs ? `<div>${tabs}</div>` : ''}</div>
      <div class="bd-lanes cols-${standard.length}">${cols}</div>`;
  }

  function results(list) {
    const back =
      state.fromStage !== null
        ? `<div class="bd-return">
      ${button('backlanes', icon('back', 15) + '返回分栏')}<b>${esc(columns()[Number(state.stage)].title)} · ${list.length} 条</b></div>`
        : '';
    if (!list.length) return back + empty('没有符合条件的需求', button('clear', '清除全部筛选', 'soft'));
    return back + (state.layout === 'list' ? listView(list) : laneView(list));
  }

  function follow(d) {
    state.active = d.id;
    state.expanded = lane(d);
    const list = matches();
    return state.layout === 'lanes' ? list.filter((item) => lane(item) === lane(d)) : list;
  }
  function restore() {
    const row = $('#bd-results .bd-selected');
    if (!row) return;
    const container = row.closest('.bd-list, .bd-lanes');
    const box = row.getBoundingClientRect();
    const bounds = container.getBoundingClientRect();
    if (box.top < bounds.top || box.bottom > bounds.bottom) {
      container.scrollTop += box.top - bounds.top - (bounds.height - box.height) / 2;
    }
  }
  // 主单与变更可同时处于待办，只有当前视角获准的命令才能直接办理。
  function controls(d) {
    if (closed(d)) return '';
    if (d.recovery && !d.transfer) return btn('page:users', '切换到管理员指定接手人', 'primary');
    if (Modes.queue(d) && !canAct('claim', d))
      return Modes.candidates(d)
        .slice(0, 2)
        .map((u) => button('become:' + u.id, '切换到' + nameOf(u.id), 'soft'))
        .join('');
    const who = nextRole(d),
      method = primaryMethod(d);
    const actions = [];
    if (taskMine(d)) actions.push(button('tasks', '我的内部任务', 'soft'));
    if (canAct('progress', d)) actions.push(button('do:progress', '更新进展', 'outline'));
    if (canAct('return', d)) actions.push(button('do:return', '退回修改', 'danger'));
    if (canAct('accept', d)) actions.push(button('do:accept', icon('check', 15) + '验收通过', 'primary'));
    if (waiting(d) && canAct('start', d)) actions.push(button('do:start', '开始开发', 'outline'));
    if (method && canAct(method, d)) {
      const caption = d.mode ? Routing.next(d).label : waiting(d) ? suggestions(d) : mainAction(d);
      actions.push(button('do:' + method, caption, 'primary'));
    } else if (who && (actor !== who || role !== nextJob(d))) {
      const target = who === actor ? jobTitles[nextJob(d)] : nameOf(who);
      actions.push(button('become:' + who, '切换到' + target + icon('arrow', 15), 'primary'));
    }
    return actions.join('');
  }
  function nextStep(d) {
    if (d.recovery && !d.transfer)
      return '<div class="bd-step bd-stop">原办理人已停用，等待管理员在用户管理中指定接手人。</div>';
    if (d.transfer && d.mode)
      return `<div class="bd-step">${icon('arrow')}<b>下一步 · 确认接手</b>${person(d.transfer.to)}</div>`;
    if (d.cancelled)
      return `<div class="bd-step bd-stop">${d.stage >= 2 ? '经变更决定取消需求' : '业务已撤销需求'} · ${nameOf(d.reason.who)}</div>`;
    if (d.exception === 'reject')
      return `<div class="bd-step bd-stop">${icon('doc')}项目决定未采纳 · 已结束</div>`;
    if (d.stage === 5) return `<div class="bd-step bd-end">${icon('done')}业务验收通过，需求已完成</div>`;
    const who = !waiting(d) && taskMine(d) ? actor : nextRole(d);
    const items = [];
    if (waiting(d)) {
      const label = esc(StatusView.phase(d.stage).title);
      items.push(`<div class="bd-step">${icon('doc')}<b>主单 · ${label}</b>${person(mainRole(d))}</div>`);
    }
    items.push(
      `<div class="bd-step">${icon('arrow')}<b>${waiting(d) ? '变更 · ' + waiting(d).status : '下一步 · ' + suggestions(d)}</b>${Modes.queue(d) ? esc(Modes.handoff(d)) : person(who)}</div>`
    );
    if (waiting(d))
      items.push(
        `<p>变更决定前暂不能提交或通过验收。${d.stage === 4 ? '业务仍可退回修改。' : d.stage === 3 ? '开发仍可更新进展。' : ''}</p>`
      );
    if (d.stage === 0 && !d.mode)
      items.push(`<p>${esc(db.owners[d.project].team)}均可接单，默认由${nameOf(developer(d))}跟进。</p>`);
    const open = internal(d) && openTasks(d).length;
    if (open) {
      const assigned = taskMine(d) ? openTasks(d).filter((t) => t.owner === actor).length : 0;
      items.push(
        `<p>还有 ${open} 项内部任务未完成${assigned ? '，其中 ' + assigned + ' 项待我处理' : ''}。完成后才能提交验收。</p>`
      );
    }
    return `<div class="bd-steps">${items.join('')}</div>`;
  }
  function preview(d) {
    if (!d || !visible(d)) return;
    const list = follow(d),
      i = list.indexOf(d);
    const previous = $('#bd-results .bd-list, #bd-results .bd-lanes');
    if (previous) {
      const scroll = previous.scrollTop;
      $('#bd-results').innerHTML = results(state.layout === 'lanes' ? matches() : list);
      const container = $('#bd-results .bd-list, #bd-results .bd-lanes');
      if (container) container.scrollTop = scroll;
      restore();
    }
    const change = waiting(d),
      r = last(d.rounds),
      record = publicLog(d);
    const step = (label, personId, at, text) =>
      `<div class="bd-note"><h4>${label}</h4>${byline(personId, at)}<p>${esc(text)}</p></div>`;
    const prevNext =
      list.length > 1 && i !== -1
        ? `<div class="bd-siblings">${button('preview:' + list[(i + list.length - 1) % list.length].id, icon('prev'), 'icon', '上一条')}${i + 1} / ${list.length}${button('preview:' + list[(i + 1) % list.length].id, icon('next'), 'icon', '下一条')}</div>`
        : '';
    dialog.innerHTML = `<div class="bd-panel" data-preview="${d.id}">
      <div class="bd-top"><code>REQ-${d.id}</code>${prevNext}${btn('close', icon('x', 19), 'icon', '关闭预览')}</div>
      <div class="bd-content">
        <div class="title"><h2>${esc(d.title)}</h2></div><div class="ws-preview">${StatusView.cell(d)}${StatusView.flags(d)}</div>
        <div class="meta">${folder(d.project)}${priority(d)}</div>
        ${nextStep(d)}
        <dl>${
          (d.origin && d.logs[0].who !== d.author
            ? value('代建人', person(d.logs[0].who))
            : value('提交人', person(d.author))) +
          ((d.origin && d.logs[0].who !== d.author) || business(d) !== d.author
            ? value('业务经办人', person(business(d)))
            : '') +
          (d.mode ? Modes.facts(d) : value('开发跟进人', d.owner ? person(d.owner) : '尚未接单')) +
          value('承诺交付日', esc(d.due || '尚未排期')) +
          value('开发预计', esc(d.forecast || (d.forecast === '' ? '已清除' : '未填写')))
        }</dl>
        ${d.exception ? step(stateTitle(d) + ' · 原因', d.reason.who, d.reason.at, d.reason.text) : ''}
        ${change ? step('变更' + change.status, change.who, change.at, change.proposal || change.text) : ''}
        ${change?.impact ? step('开发评估', change.assessor, change.assessed, change.impact) : ''}
        ${d.standard ? `<h4>${d.stage < 2 ? '建议' : d.scope === false ? '原约定' : '本期'}验收条件</h4><p>${esc(d.standard)}</p>` : ''}
        ${r ? step('第 ' + d.rounds.length + ' 轮 · 开发交付', r.who, r.at, r.text) + Evidence.list(r.files, '本轮交付') : ''}
        ${r?.result ? step(r.result.changed ? (d.mode ? '变更决定 · 重新交付' : '项目决定 · 重新交付') : r.result.pass ? '业务验收 · 通过' : '业务验收 · 退回原因', r.result.who, r.result.at, r.result.text || '未填写补充意见') : ''}
        <h4>原始业务问题</h4><p>${esc(d.desc)}</p>
        <h4>最近办理</h4>${byline(record.who, record.at)}<p>${esc(record.label)} ${esc(record.text)}</p>
      </div>
      <div class="bd-actions">${btn('open:' + d.id, '完整详情' + icon('next', 14), 'quiet')}${controls(d)}</div>
    </div>`;
    dialog.setAttribute('aria-label', '需求预览');
    if (!dialog.open) dialog.showModal();
    dialog.querySelector('[data-do="close"]').focus({ preventScroll: true });
  }
  // 重绘可能会替换打开弹窗的那一行，原生 dialog 无法自动归还焦点。
  document.getElementById('dialog').addEventListener('close', () => {
    if (!dialog.open && dialog.querySelector('[data-preview]'))
      $('#bd-results .bd-selected')?.focus({ preventScroll: true });
  });
  function resetPage() {
    state.page = 1;
    state.active = null;
  }
  document.addEventListener('input', (e) => {
    if (e.target.id !== 'bd-search') return;
    state.q = e.target.value;
    resetPage();
    const base = scope();
    $('#bd-summary').innerHTML = summary(base);
    $('#bd-results').innerHTML = results(matches(base));
  });
  document.addEventListener('change', (e) => {
    const field = e.target.dataset.pick;
    if (!field) return;
    resetPage();
    state[field] = field === 'page' ? Number(e.target.value) : e.target.value;
    if (field === 'stage') state.fromStage = null;
    render();
    document.querySelector(`[data-pick="${field}"]`)?.focus({ preventScroll: true });
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-board]');
    if (!b) return;
    const [cmd, arg] = b.dataset.board.split(':');
    const d = selected();
    switch (cmd) {
      case 'preview':
        return preview(db.list.find((x) => String(x.id) === arg));
      case 'tasks':
        if (d && visible(d) && taskMine(d)) route('#' + d.id + '/tasks');
        return;
      case 'do':
        if (!d || !visible(d) || !canAct(arg, d)) return;
        dialog.close();
        modal(arg, undefined, d);
        if (dialog.open) {
          const form = dialog.querySelector('form[data-form]');
          if (form) form.dataset.demand = d.id;
        }
        return;
      case 'become':
        if (
          !d ||
          !(Modes.queue(d) ? Modes.mayReceive(d, arg) : nextRole(d) === arg) ||
          !switchActor(arg, nextJob(d))
        )
          return;
        state = { ...defaults(), layout: state.layout };
        render();
        preview(d);
        return;
      case 'more':
        state.more = !state.more;
        break;
      case 'group':
        state.group = arg;
        resetPage();
        break;
      case 'layout':
        if (state.layout === arg) return;
        state.layout = arg;
        if (arg === 'lanes' && state.fromStage !== null) {
          state.stage = state.fromStage;
          state.fromStage = null;
        }
        break;
      case 'page':
        state.active = null;
        state.page = arg === 'next' ? state.page + 1 : arg === 'prev' ? state.page - 1 : Number(arg);
        break;
      case 'toggle':
        state.expanded = state.expanded === Number(arg) ? null : Number(arg);
        state.active = null;
        break;
      case 'focus':
      case 'full':
        state.fromStage = state.stage;
        state.stage = arg;
        state.expanded = Number(arg);
        state.layout = 'list';
        resetPage();
        break;
      case 'backlanes':
        state.stage = state.fromStage;
        state.fromStage = null;
        state.layout = 'lanes';
        break;
      case 'clear':
        state = { ...defaults(), layout: state.layout, size: state.size };
        break;
    }
    render();
    if (cmd === 'page' || cmd === 'toggle' || cmd === 'more' || cmd === 'group') {
      const target = document.querySelector('[data-board="' + b.dataset.board + '"]:enabled');
      (target || $('.bd-list'))?.focus({ preventScroll: true });
    }
  });
  return {
    view,
    follow,
    restore,
    reset: () => {
      state = defaults();
    },
  };
})();
