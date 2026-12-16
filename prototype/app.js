'use strict';

const $ = (query) => document.querySelector(query);
const app = $('#app'),
  dialog = $('#dialog');
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const last = (arr) => arr[arr.length - 1];
const paths = {
  home: 'M3 10 12 3l9 7v10H3z M9 20v-7h6v7',
  inbox: 'M3 13 6 5h12l3 8v6H3z M3 13h5l2 3h4l2-3h5',
  doc: 'M5 3h10l4 4v14H5z M14 3v5h5M9 12h6M9 16h4',
  board: 'M3 4h18v16H3z M9 4v16m6-16v16M6 8v3m6-3v6m6-6v2',
  branch: 'M6 8v8m0-1c0-5 12 0 12-7M6 3a2.5 2.5 0 1 0 .1 0M6 16a2.5 2.5 0 1 0 .1 0M18 3a2.5 2.5 0 1 0 .1 0',
  layers: 'm2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  graph: 'M4 19V9m5 10V4m6 15v-7m5 7V7',
  folder: 'M2 6a2 2 0 0 1 2-2h6l2 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z',
  users: 'M9 4a4 4 0 1 0 .1 0M2 20v-2q0-4 7-4t7 4v2M16 4q6 4 0 8m2 3q4 1 4 5',
  gear: 'M3 6h12m4 0h2M3 12h3m4 0h11M3 18h9m4 0h5M17 4a2 2 0 1 0 .1 0M8 10a2 2 0 1 0 .1 0M14 16a2 2 0 1 0 .1 0',
  search: 'M10 3a7 7 0 1 0 .1 0M15 15l6 6',
  plus: 'M5 12h14M12 5v14',
  x: 'M6 6l12 12M6 18 18 6',
  back: 'M20 12H4m7-7-7 7 7 7',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  prev: 'm15 6-6 6 6 6',
  next: 'm9 6 6 6-6 6',
  down: 'm6 9 6 6 6-6',
  switch: 'M3 8h17l-4-4M21 16H4l4 4',
  redo: 'M3 4v6h6M3 10a9 9 0 1 1 2 8',
  check: 'm4 12 5 5L20 6',
  done: 'M12 2a10 10 0 1 0 .1 0 M7.5 12l3 3 6-6',
  box: 'm3 7 9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5',
  hand: 'M12 2 4 5v6q0 7 8 11 8-4 8-11V5zM8 11l3 3 5-5',
  clock: 'M12 2a10 10 0 1 0 .1 0M12 7v5l3 2',
  message: 'M3 5h18v13H9l-5 3v-3H3z M7 10h10m-10 4h6',
  link: 'M10 13a4 4 0 0 0 6 .4l4-4a4 4 0 0 0-6-6l-2 2M14 11a4 4 0 0 0-6-.4l-4 4a4 4 0 0 0 6 6l2-2',
  priority: 'M5 19v-4m6 4V9m6 10V4',
  menu: 'M3 6h18M3 12h18M3 18h18',
  calendar: 'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4',
  tickdoc: 'M5 3h14v18H5zM9 12l2 2 4-4',
  eye: 'M2 12q10-16 20 0-10 16-20 0M12 9a3 3 0 1 0 .1 0',
  bell: 'M4 17q2-2 2-7c0-9 12-9 12 0q0 5 2 7zM10 20q2 3 4 0',
};
const icon = (name, size = 17) =>
  `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${name === 'priority' ? 3 : 1.8}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
const btn = (action, label, css = '', title = '') =>
  `<button type="button" data-do="${esc(action)}" class="${css}" ${title ? 'aria-label="' + esc(title) + '" title="' + esc(title) + '"' : ''}>${label}</button>`;
const nameOf = (who) => esc(db.accounts[who]?.name || '未指派');
const av = (who) => {
  const account = db.accounts[who];
  if (!account) return '';
  return `<span aria-hidden="true" class="avatar ${account.roles[0]}">${esc([...account.name][0])}</span>`;
};
const person = (who) => `<span class="person">${av(who)}${nameOf(who)}</span>`;
const tag = (label, c = '') => `<span class="tag ${c}">${label}</span>`;
const folder = (p) =>
  `<span class="project"><i class="p${p % 3}">${icon('folder', 15)}</i>${esc(db.projects[p])}</span>`;
const priority = (d) =>
  `<span class="priority ${d.priority === '高' ? 'high' : ''}">${icon('priority', 15)}${d.priority}优先级</span>`;
const value = (k, v) => `<div class="pair"><dt>${k}</dt><dd>${v}</dd></div>`;
const stamp = () => new Date().toLocaleString('sv-SE').slice(0, 16);
const format = (at) => at?.slice(5) || '—';
const entry = () => db.list.find((d) => d.id === current);
const waiting = WorkStatus.pendingChange;
const returned = WorkStatus.returnedRound;
function switchActor(uid, job) {
  if (!enabled(uid, job)) return false;
  actor = uid;
  role = job;
  if (job === 'admin') db.adminView = uid;
  db.viewer = { actor, role };
  save();
  return true;
}
function roleChoices() {
  return Object.values(db.accounts)
    .filter((u) => u.active)
    .flatMap((u) => u.roles.map((job) => ({ uid: u.id, job })))
    .sort((a, b) => Number(b.uid === b.job) - Number(a.uid === a.job))
    .map(({ uid, job }) =>
      btn(
        'role:' + uid + (job === uid ? '' : '@' + job),
        av(uid) +
          `<span>${nameOf(uid)}<small>${jobTitles[job]} · ${esc(db.accounts[uid].team)}</small></span>` +
          icon(uid === actor && job === role ? 'check' : 'next'),
        'choice'
      )
    )
    .join('');
}
const pages = {
  guide: '体验路径',
  todo: '待我处理',
  mine: '我的需求',
  board: '交付看板',
  changes: '变更记录',
  scope: '项目范围',
  base: '范围基线',
  trends: '统计趋势',
  users: '用户管理',
  projects: '项目管理',
  settings: '运维设置',
  display: '状态与看板',
};
const icons = {
  todo: 'inbox',
  mine: 'doc',
  board: 'board',
  changes: 'branch',
  scope: 'folder',
  base: 'layers',
  trends: 'graph',
  users: 'users',
  projects: 'folder',
  settings: 'gear',
  display: 'board',
};
const demoParams = new URLSearchParams(location.search);
const coopMode = demoParams.get('modes') === '1';
const volumeMode = !coopMode && demoParams.get('volume') === '200';
if (coopMode) {
  jobTitles.dev = '开发人员';
  pages.guide = '协作体验';
}
const key = coopMode
  ? 'flowdesk-prototype-modes-1'
  : volumeMode
    ? 'flowdesk-prototype-volume-1'
    : 'flowdesk-prototype-2';
function newWorkspace() {
  const data = prepareWorkspace(initialData());
  return coopMode ? Modes.seed(data) : volumeMode ? volumeWorkspace(data) : data;
}
let db,
  role = 'biz',
  actor = 'biz',
  current = null,
  page = 'mine',
  tab = 'detail',
  round,
  filter = '',
  query = '',
  project = -1,
  toastTimer;
try {
  db = JSON.parse(sessionStorage.getItem(key));
} catch {}
db = db ? prepareWorkspace(db) : newWorkspace();
if (enabled(db.viewer?.actor, db.viewer?.role)) ({ actor, role } = db.viewer);
else if (!enabled(actor, role)) {
  actor = eligible('biz')[0]?.id || eligible('admin')[0].id;
  role = enabled(actor, 'biz') ? 'biz' : 'admin';
}
save();
function save() {
  if (db.coop) db.list.forEach(Routing.reconcile);
  Notices.sync();
  try {
    sessionStorage.setItem(key, JSON.stringify(db));
    return true;
  } catch {
    toast('本次浏览器存储空间不足，刷新后可能丢失改动。');
    return false;
  }
}
function toast(text) {
  $('#message').textContent = text;
  $('#message').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#message').classList.remove('show'), 2600);
}
function route(hash, replace = false) {
  if (replace) history.replaceState(null, '', hash);
  else if (location.hash !== hash) history.pushState(null, '', hash);
  readRoute();
}
function readRoute() {
  if (dialog.open) dialog.close();
  const path = location.hash.slice(1).split('/');
  const target = path[0] || (db.coop ? 'guide' : '1004');
  const d = db.list.find((item) => String(item.id) === target);
  if (!d && !Object.hasOwn(pages, target)) {
    route('#mine', true);
    return;
  }
  const previous = actor + '/' + role;
  current = d?.id;
  if (d) {
    if (
      (page === 'guide' && !db.coop) ||
      (role !== 'admin' && ['projects', 'settings', 'users', 'display'].includes(page))
    )
      page = 'mine';
    if (role === 'admin' || !visible(d)) {
      if (db.coop) {
        route(role === 'admin' ? '#users' : '#mine', true);
        toast('当前身份不能查看此单，请切换至有权限的账号。');
        return;
      }
      switchActor(business(d), 'biz') || switchActor(manager(d), 'lead');
      page = 'mine';
    }
    tab =
      ['comments', 'log', 'changes'].includes(path[1]) || (path[1] === 'tasks' && internal(d))
        ? path[1]
        : 'detail';
    round = d.rounds.length - 1;
  } else {
    if (['users', 'projects', 'settings', 'display'].includes(target)) {
      const preferred = db.adminView || 'admin';
      switchActor(preferred, 'admin') || switchActor(eligible('admin')[0].id, 'admin');
    } else if (role === 'admin' && target !== 'guide') {
      switchActor(eligible('biz')[0]?.id, 'biz') || switchActor(eligible('lead')[0]?.id, 'lead');
    }
    if (['scope', 'base', 'trends'].includes(target) && role !== 'lead')
      switchActor(eligible('lead')[0]?.id, 'lead');
    if (page !== target) {
      filter = '';
      query = '';
      project = -1;
    }
    page = target;
  }
  if (previous !== actor + '/' + role)
    toast('体验视角 · ' + db.accounts[actor].name + ' · ' + jobTitles[role]);
  render();
  window.scrollTo(0, 0);
}
window.addEventListener('popstate', readRoute);
function head() {
  const admin = role === 'admin',
    count = db.list.filter(todo).length;
  const nav = (p) =>
    btn(
      'page:' + p,
      icon(icons[p], 18) +
        `<span>${p === 'mine' && role !== 'biz' ? '需求列表' : pages[p]}</span>` +
        (p === 'todo' ? `<b>${count}</b>` : ''),
      'nav ' + (page === p ? 'active' : '')
    );
  const group = (title, keys) => `<div class="group">${title}</div>` + keys.map(nav).join('');
  const brand = `<span class="mark"><svg viewBox="0 0 32 32" width="32" height="32"><path d="M3 9 16 2l13 7-13 7zM3 16l3.6-2 9.4 5 9.4-5 3.6 2-13 7zM3 23l3.6-2 9.4 5 9.4-5 3.6 2-13 7z" fill="currentColor"/></svg></span>Flowdesk`;
  return `<div class="shade" data-do="menu"></div><aside>
    ${btn('page:' + (admin ? 'users' : 'mine'), brand, 'brand')}
    <nav>${
      admin
        ? group('系统管理', ['users', 'projects', 'display', 'settings'])
        : (role === 'biz' ? btn('new', icon('plus', 18) + '新建需求', 'primary new') : '') +
          group('工作空间', ['todo', 'mine', 'board', 'changes']) +
          (role === 'lead' ? group('项目管理', ['scope', 'base', 'trends']) : '') +
          group('关注项目', []) +
          db.projects
            .map((p, i) =>
              role === 'lead' && manager({ project: i }) !== actor
                ? ''
                : btn(
                    'project:' + i,
                    folder(i) +
                      `<small>${db.list.filter((d) => d.project === i && visible(d)).length}</small>`,
                    'nav proj ' + (project === i ? 'active' : '')
                  )
            )
            .join('')
    }
    </nav>
    <div class="demo">${btn('guide', icon('layers', 15) + pages.guide, 'quiet')}${btn('reset', icon('redo', 14) + '重置', 'quiet', '重置体验数据')}</div>
  </aside>
  <header>${btn('menu', icon('menu', 21), 'mobile', '打开导航')}
    <div class="crumb">${current ? btn('page:' + page, icon('back', 16) + (page === 'mine' && role !== 'biz' ? '需求列表' : pages[page]), 'quiet') + icon('next', 14) + `<code>REQ-${current}</code>` : `<b>${page === 'mine' && role !== 'biz' ? '需求列表' : pages[page]}</b>`}</div>
    <span class="prototype-label">${db.coop ? '协作演练' : '交互原型'}</span>${admin ? '' : btn('search', icon('search', 19), 'icon search', '搜索需求') + Notices.button()}
    ${btn('roles', av(actor) + `<span>${nameOf(actor)}<small>${jobTitles[role]}</small></span><span class="switch">切换视角</span>` + icon('down', 15), 'identity', '切换角色 · ' + jobTitles[role])}
  </header>`;
}
function byline(who, at) {
  return `<div class="byline">${person(who)}<time>${esc(at)}</time></div>`;
}
function roundCard(d) {
  const r = d.rounds[round];
  if (!r) return '';
  const result = r.result,
    cancelled = d.cancelled && !result,
    tone = !result || result.changed ? 'pending' : result.pass ? 'pass' : 'fail';
  const title = !result
    ? cancelled
      ? '需求已取消，本轮未验收'
      : d.recovery || d.exception === 'defer'
        ? '暂停验收'
        : '等待验收'
    : result.changed
      ? d.mode
        ? '变更要求重交，未验收'
        : '项目要求重交，未验收'
      : result.pass
        ? '验收通过'
        : '验收未通过';
  const n = d.rounds.length;
  return `<section class="receipt">
    <div class="section-head"><h2>交付与验收${round < n - 1 ? ' · 历史轮次' : ''}</h2>
    ${n > 1 ? btn('rounds', `第 ${round + 1} 轮${round === n - 1 ? ' · 最新' : ''}` + icon('down', 14), 'round') : tag('第 1 轮', 'grey')}</div>
    <div class="trail ${tone}">
      <article class="hand">
        <span class="seal">${icon('box', 19)}</span>
        <div class="at"><h3>开发交付</h3>${byline(r.who, r.at)}</div>
        <p>${esc(r.text)}</p>
        ${r.file ? btn('file', icon('tickdoc', 17) + esc(r.file) + icon('eye', 16), 'file') : ''}
        ${Evidence.list(r.files, '第 ' + (round + 1) + ' 轮交付')}${Evidence.snapshot(r)}
      </article>
      <article class="decision">
        <span class="seal">${icon(result ? (result.pass ? 'check' : 'redo') : 'clock', 19)}</span>
        <div class="at"><h3>${cancelled || result?.changed ? (d.mode ? '变更决定' : '项目决定') : '业务验收'}</h3>${cancelled ? byline(d.reason.who, d.reason.at) : result ? byline(result.who, result.at) : person(business(d))}</div>
        <div class="verdict"><strong>${title}</strong><p>${cancelled ? esc(d.reason.text) : result ? esc(result.text || '未填写补充意见') : waiting(d) && !d.recovery ? '变更待处理，暂不能通过，仍可退回。' : '验收条件 · ' + esc(d.standard)}</p></div>
        ${!result && canAct('return', d) ? `<div class="actions">${btn('return', icon('redo', 15) + '退回修改', 'danger')}${canAct('accept', d) ? btn('accept', icon('check', 16) + '验收通过', 'primary') : ''}</div>` : ''}
      </article>
    </div>
    ${n > 1 ? btn('round:' + (round === n - 1 ? round - 1 : n - 1), icon('clock', 15) + (round === n - 1 ? `查看第 ${round} 轮${d.rounds[round - 1].result?.changed ? '变更决定' : '退回原因'}` : '返回最新一轮') + icon('next', 14), 'history') : ''}
  </section>`;
}
function requirements(d) {
  const origin = db.list.find((item) => item.id === d.origin?.id);
  const extra = d.scope === false && d.stage >= 2;
  return `<section><div class="section-head"><h2>需求与约定</h2>${extra ? tag('已移出本期', 'amber') : d.due ? tag('已确认排期', 'blue') : ''}</div>
    ${origin && visible(origin) ? btn('open:' + origin.id, '源自 REQ-' + origin.id + ' · 第 ' + d.origin.change + ' 次变更', 'quiet') : ''}
    <div class="terms">${d.standard ? `<h4>${d.stage < 2 ? '建议验收条件' : extra ? '原验收约定（本期范围外）' : '本期验收条件'}</h4><p>${esc(d.standard)}</p>` : ''}
    ${d.assessment ? `<h4>评估说明</h4><p>${esc(d.assessment)}</p>` : ''}
    ${d.progress ? `<h4>最近进展</h4>${byline(d.progress.who, d.progress.at)}<p>${esc(d.progress.text)}</p>` : ''}
    <h4>原始业务问题</h4><p>${esc(d.desc)}</p>${Evidence.list(d.files, '原始诉求')}
    <h4>期望结果</h4><p>${esc(d.goal || '提交时未填写')}</p>${Evidence.history(d)}</div></section>`;
}
function sidebar(d) {
  return `<div class="rail"><section class="facts"><h2>需求信息</h2><dl>
    ${(d.origin && d.logs[0].who !== d.author ? value('代建人', person(d.logs[0].who)) : value('提交人', person(d.author))) + ((d.origin && d.logs[0].who !== d.author) || business(d) !== d.author ? value('业务经办', person(business(d))) : '') + (d.mode ? Modes.facts(d) : value('开发跟进', d.owner ? person(d.owner) : '待接单') + value('接收团队', esc(db.owners[d.project].team)) + value('项目负责人', person(db.owners[d.project].manager)))}
    </dl><dl>${value('期望使用日', esc(d.wanted || '未填写')) + value('承诺交付日', esc(d.due || '待确认')) + (d.forecast ? value('开发预计', esc(d.forecast)) : d.stage === 3 ? value('开发预计', d.forecast === '' ? '已清除' : '未填写') : '') + (d.mode && d.mode !== 'managed' ? '' : value('本期范围', d.stage >= 2 && d.scope !== false ? tag('已纳入', 'green') : '未纳入'))}</dl></section>
    <section class="progress"><div class="section-head"><h2>办理进度</h2>${btn('tab:log', '全部记录' + icon('next', 13), 'quiet')}</div>
    ${StatusView.progress(d)}
    ${waiting(d) ? `<div class="parallel">变更 · ${esc(waiting(d).status)}${d.recovery || d.transfer ? ' · 暂停办理' : person(nextRole(d))}</div>` : ''}</section></div>`;
}

function activity(d) {
  if (tab === 'log')
    return `<section><h2>办理记录</h2><div class="log">${permittedLogs(d)
      .reverse()
      .map(
        (l) =>
          `<article>${byline(l.who, l.at)}<h3>${esc(l.label)}</h3>${l.text ? `<p>${esc(l.text)}</p>` : ''}</article>`
      )
      .join('')}</div></section>`;
  if (tab === 'comments')
    return `<section><h2>讨论</h2><div class="log">${d.comments.map((c) => `<article>${byline(c.who, c.at)}<p>${esc(c.text)}</p>${Evidence.list(c.files, '讨论资料')}</article>`).join('') || empty('还没有讨论', '在这里留言，办理状态不会改变。')}</div>
    <form data-form="comment">${field('text', '添加评论', 'area', '', false, '写下讨论内容，或直接添加附件')}${Evidence.picker()}<button class="primary">发送评论</button></form></section>`;
  if (tab === 'changes') return Planning.history(d);
  if (tab === 'tasks' && internal(d)) return taskView(d);
  return roundCard(d) + requirements(d);
}
function detail(d) {
  const tabs = [
    ['detail', '需求详情'],
    ...(internal(d) && (d.tasks.length || canAct('addTask', d))
      ? [['tasks', '内部任务', openTasks(d).length]]
      : []),
    ['comments', '讨论', d.comments.length],
    ['log', '办理记录', permittedLogs(d).length],
    ['changes', '变更', d.changes.length],
  ];
  const neighbors = page === 'board' ? Delivery.follow(d) : listed();
  const next = neighbors[(neighbors.indexOf(d) + 1) % neighbors.length];
  return `<div class="titlebar"><div><div class="title"><h1>${esc(d.title)}</h1>${StatusView.heading(d)}</div>
    <div class="meta">${folder(d.project)}${StatusView.markers(d)}${d.mode ? tag(Modes.label(d.mode), 'blue') : ''}<em></em>${priority(d)}<em></em><span>${esc(last(permittedLogs(d)).at.slice(0, 10))} 更新</span></div></div>
    <div class="tools">${d.mode && canChange(d) && tab !== 'changes' ? btn('change', icon('branch', 15) + '提出变更', 'quiet md-mobile-change') : ''}${btn('copy', icon('link', 16) + '复制链接', 'outline')}${next && next !== d ? btn('open:' + next.id, '下一条' + icon('arrow', 16), 'outline') : ''}</div></div>
    <div class="tabs">${tabs.map(([k, name, n]) => btn('tab:' + k, name + (n ? `<small>${n}</small>` : ''), tab === k ? 'chosen' : '')).join('')}${canChange(d) && tab !== 'changes' ? btn('change', icon('branch', 15) + '提出变更', 'quiet changebtn') : ''}</div>
    <div class="columns"><div class="primarycol">${actionPanel(d)}${activity(d)}</div>${sidebar(d)}</div>`;
}

const empty = (title, info = '') => `<div class="empty">${icon('inbox', 30)}<h3>${title}</h3>${info}</div>`;
const options = (names, v) =>
  names.map((n, i) => `<option value="${i}" ${i === v ? 'selected' : ''}>${esc(n)}</option>`).join('');
function projectFilter() {
  return `<select aria-label="筛选项目" id="project"><option value="-1">全部项目</option>${db.projects.map((p, i) => (role === 'lead' && manager({ project: i }) !== actor ? '' : `<option value="${i}" ${i === project ? 'selected' : ''}>${esc(Projects.label(i))}</option>`)).join('')}</select>`;
}
function listed() {
  return db.list.filter(
    (d) =>
      visible(d) &&
      (project === -1 || d.project === project) &&
      (page !== 'todo' || todo(d)) &&
      (!filter ||
        (filter.startsWith('phase-')
          ? !StatusView.describe(d).stopped && d.stage === Number(filter.slice(6))
          : stateTitle(d) === filter)) &&
      `REQ-${d.id} ${d.title} ${db.projects[d.project]} ${d.mode ? Modes.label(d.mode) : ''} ${StatusView.describe(d).title} ${stateTitle(d)} ${StatusView.label(stateTitle(d))}`
        .toLowerCase()
        .includes(query.toLowerCase().trim())
  );
}
function rows(list) {
  return (
    list
      .map((d) => {
        const who = taskMine(d) ? actor : nextRole(d);
        return `<div class="row">${btn(
          'open:' + d.id,
          `<div><small>REQ-${d.id}　${esc(db.projects[d.project])}${d.mode ? ' · ' + Modes.label(d.mode) : ''}</small><h3>${esc(d.title)}</h3>${StatusView.markers(d)}</div>
      ${StatusView.cell(d)}
      <div class="next">${page === 'todo' ? priority(d) : d.mode && closed(d) ? Modes.handoff(d) : who || d.mode ? `${d.mode ? esc(Modes.handoff(d)) : nameOf(who)} · ${taskMine(d) ? '处理内部任务' : suggestions(d)}` : d.exception === 'reject' ? '项目未采纳' : '业务已验收通过'}<small>${d.due ? '承诺 ' + esc(d.due) : '尚未排期'}</small></div>
      ${page === 'todo' ? tag((taskMine(d) ? '处理内部任务' : d.mode ? Routing.myAction(d) : suggestions(d)) + ' →', 'blue') : icon('next', 16)}`,
          'item'
        )}</div>`;
      })
      .join('') ||
    empty(
      '当前没有匹配的需求',
      page === 'todo' ? btn('page:mine', '查看需求列表', 'soft') : btn('clear', '清除筛选', 'soft')
    )
  );
}
function results() {
  const list = listed();
  if (page === 'trends') {
    const days = Array.from(
      new Set(
        list
          .flatMap((d) => [
            d.logs[0].at.slice(0, 10),
            d.stage === 5 ? last(d.rounds).result.at.slice(0, 10) : null,
          ])
          .filter(Boolean)
      )
    ).sort();
    return `${StatusView.distribution(list)}<section><h2>提交与完成</h2>${
      days
        .map((day) => {
          const submitted = list.filter((d) => d.logs[0].at.startsWith(day)).length,
            done = list.filter((d) => d.stage === 5 && last(d.rounds).result.at.startsWith(day)).length;
          return `<div class="metric"><time>${day}</time><div>提交 ${submitted}<meter value="${submitted}" max="${list.length}"></meter></div><div>完成 ${done}<meter value="${done}" max="${list.length}"></meter></div></div>`;
        })
        .join('') || empty('暂无数据')
    }</section>`;
  }
  return `<section class="list">${rows(list)}</section>`;
}
function workspace() {
  if (page === 'guide')
    return db.coop
      ? Modes.guide()
      : '<a class="md-entry" href="?modes=1#guide">体验业务直派、团队认领与负责人统筹 ' +
          icon('arrow', 16) +
          '</a>' +
          guideView();
  if (role === 'admin') return administration();
  if (page === 'board') return Delivery.view();
  if (['scope', 'base', 'changes'].includes(page)) return Planning.view();
  const label = page === 'mine' && role !== 'biz' ? '需求列表' : pages[page];
  const right = role === 'biz' ? btn('new', icon('plus') + '新建需求', 'primary mobile-new') : '';
  const count = db.list.filter(todo).length;
  const caption =
    page === 'todo'
      ? `<p>${nameOf(actor)}，${count ? '你有 ' + count + ' 条需求待处理。' : '当前待办已全部处理。'}</p>`
      : '';
  const search = `<label class="query">${icon('search')}<input type="search" id="query" aria-label="搜索需求" placeholder="搜索单号或需求标题" value="${esc(query)}"></label>`;
  const option = (value, name) =>
    `<option value="${esc(value)}" ${filter === value ? 'selected' : ''}>${esc(name)}</option>`;
  const picker = `<select id="status" aria-label="筛选阶段或办理状态"><option value="">全部状态</option>
    <optgroup label="流程阶段">${WorkStatus.phases.map(({ title }, i) => option('phase-' + i, title)).join('')}</optgroup>
    <optgroup label="办理状态">${WorkStatus.states.map((s) => option(s, StatusView.label(s))).join('')}</optgroup></select>`;
  return `<div class="titlebar"><div><h1>${label}</h1>${caption}</div>${right}</div>
    <div class="filters">${page === 'trends' ? projectFilter() : search + projectFilter() + picker}</div>
    <div id="results">${results()}</div>`;
}
function administration() {
  if (page === 'display') return StatusSettings.view();
  if (page === 'users') return `<div id="directory">${Directory.view()}</div>`;
  return page === 'projects' ? Projects.view() : Notices.view();
}
function render() {
  const d = entry();
  app.innerHTML = head() + `<main><div class="wrap">${d ? detail(d) : workspace()}</div></main>`;
  if (!d && page === 'board') Delivery.restore();
  document.title = (d ? d.title : pages[page]) + ' · Flowdesk 交互原型';
}

function field(name, label, type = 'text', v = '', required = true, placeholder = '') {
  const attrs = `name="${name}" ${required ? 'required' : ''} placeholder="${esc(placeholder)}"`;
  return `<label>${label}${!required ? '（选填）' : ''}${
    type === 'area'
      ? `<textarea ${attrs} maxlength="1500">${esc(v)}</textarea>`
      : `<input ${attrs} type="${type}" value="${esc(v)}" maxlength="100">`
  }</label>`;
}
function select(name, label, choices) {
  return `<label>${label}<select name="${name}">${choices.map((t) => `<option>${esc(t)}</option>`).join('')}</select></label>`;
}
function pop(title, body, cmd, submit = '确认') {
  dialog.setAttribute('aria-label', title);
  dialog.innerHTML =
    `<div class="section-head"><h2>${esc(title)}</h2>${btn('close', icon('x', 19), 'icon', '关闭')}</div>` +
    (cmd
      ? `<form data-form="${cmd}">${body}<div class="actions">${btn('close', '取消', 'outline')}<button class="${cmd === 'return' ? 'reject' : 'primary'}">${submit}</button></div></form>`
      : body);
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  dialog.querySelector('input,textarea')?.focus();
}
function modal(cmd, n, d = entry()) {
  const summary = (t) => `<div class="summary">${esc(t)}</div>`;
  if (cmd === 'new' && db.coop) return Modes.request(project);
  switch (cmd) {
    case 'roles':
      return pop('切换体验角色', roleChoices() + '<p>每次体验一个角色。交接后可切换到接手人继续办理。</p>');
    case 'rounds':
      return pop(
        '交付轮次',
        d.rounds
          .map((r, i) =>
            btn(
              'round:' + i,
              `第 ${i + 1} 轮 <small>${esc(r.at)}</small>` +
                (r.result?.changed
                  ? tag('未验收', 'amber')
                  : r.result
                    ? tag(r.result.pass ? '验收通过' : '验收未通过', r.result.pass ? 'green' : 'red')
                    : tag(d.cancelled ? '已取消，未验收' : '待验收', 'amber')),
              'choice'
            )
          )
          .reverse()
          .join('')
      );
    case 'file':
      return pop(
        '质检工具 · 验收清单',
        `<p>由库帕思随第 2 轮交付提交</p>` +
          [
            '组合选择批次与状态后，列表展示匹配的记录。',
            '进入详情再返回，保留上次的筛选条件。',
            '点击重置，清空筛选并显示全部记录。',
          ]
            .map((t, i) => `<p class="summary">${i + 1}. ${t}</p>`)
            .join('')
      );
    case 'reset':
      return pop(
        '重置体验数据',
        summary('清除这次体验中的修改，恢复最初的模拟单据。正式系统不受影响。'),
        cmd,
        '确认重置'
      );
    case 'projectNew':
    case 'rename':
      return Projects.open(n);
    case 'baseline':
    case 'scope':
    case 'snapshot':
    case 'impact':
    case 'consent':
    case 'change':
    case 'decide':
      return Planning.open(cmd, n, d);
    default:
      return requestDialog(cmd, n, d);
  }
}
function navigate(next) {
  document.body.classList.remove('menu-open');
  filter = '';
  query = '';
  project = -1;
  page = next;
  route('#' + next);
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-do]');
  if (!b) return;
  const [cmd, arg] = b.dataset.do.split(':'),
    n = Number(arg),
    d = entry();
  if (dialog.open) dialog.close();
  if (cmd !== 'menu') document.body.classList.remove('menu-open');
  switch (cmd) {
    case 'close':
      return;
    case 'guide':
      return navigate('guide');
    case 'demoNew':
      if (db.coop) Modes.start(n);
      return;
    case 'demoResume':
      if (db.coop) route('#' + n);
      return;
    case 'try':
      return tryPath(arg);
    case 'menu':
      document.body.classList.toggle('menu-open');
      return;
    case 'page':
      if (d && page === arg) return route('#' + page);
      if (arg === 'board' && page !== 'board') Delivery.reset();
      return navigate(arg);
    case 'project':
      query = filter = '';
      page = 'mine';
      project = n;
      return route('#mine');
    case 'open':
      return route('#' + n + (page === 'changes' ? '/changes' : ''));
    case 'tab':
      return route('#' + current + (arg === 'detail' ? '' : '/' + arg), true);
    case 'latest':
      route('#' + current, true);
      if (d?.mode) $('.receipt .decision')?.scrollIntoView({ block: 'center' });
      return;
    case 'round':
      round = n;
      render();
      return;
    case 'role': {
      const [uid, job = uid] = arg.split('@');
      if (role === job && actor === uid) return;
      if (!switchActor(uid, job)) return;
      if (role === 'admin') {
        Directory.reset();
        navigate('users');
      } else if (page === 'board' && !d) {
        Delivery.reset();
        render();
      } else if (d && visible(d)) {
        if (page === 'board') Delivery.reset();
        else if (!db.coop || page !== 'guide') page = 'mine';
        filter = query = '';
        project = -1;
        route('#' + current + (tab === 'tasks' && internal(d) ? '/tasks' : ''), true);
      } else navigate('todo');
      toast('已切换为' + db.accounts[actor].name + ' · ' + jobTitles[role]);
      return;
    }
    case 'copy':
      try {
        await navigator.clipboard.writeText(location.href);
        toast('已复制原型链接');
      } catch {
        pop('复制原型链接', field('url', '本地链接', 'text', location.href));
        dialog.querySelector('input').select();
      }
      return;
    case 'search':
      if ($('#bd-search')) {
        $('#bd-search').focus();
        return;
      }
      navigate('mine');
      $('#query').focus();
      return;
    case 'clear':
      filter = query = '';
      project = -1;
      render();
      return;
    case 'notify':
      db.settings.notify = !db.settings.notify;
      break;
    default:
      return modal(cmd, n);
  }
  save();
  render();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') document.body.classList.remove('menu-open');
});
dialog.addEventListener('click', (e) => {
  if (e.target === dialog && e.clientX !== 0) {
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      dialog.close();
  }
});
app.addEventListener('input', (e) => {
  const { id, value } = e.target;
  if (id === 'query') query = value;
  else if (id === 'project') project = Number(value);
  else if (id === 'status') filter = value;
  else return;
  $('#results').innerHTML = results();
});
document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  if (!form.dataset.form) return;
  const [cmd, arg] = form.dataset.form.split(':');
  const x = Object.fromEntries(
    [...new FormData(form)].filter(([, v]) => typeof v === 'string').map(([k, v]) => [k, v.trim()])
  );
  for (const f of form.querySelectorAll('[required]')) {
    if (!f.value.trim()) {
      f.setCustomValidity('请填写有效内容');
      f.reportValidity();
      f.oninput = () => f.setCustomValidity('');
      return;
    }
  }
  const boardDemand = form.dataset.demand;
  const d = boardDemand ? db.list.find((item) => String(item.id) === boardDemand) : entry(),
    at = stamp(),
    who = actor;
  const log = (label, text = '', internal = false) => d.logs.push({ label, text, who, at, internal });
  if (form.dataset.busy) return;
  if (form.elements.files?.files.length) {
    form.dataset.busy = 'true';
    try {
      x.files = await Evidence.collect(form.elements.files);
    } catch (error) {
      return explain(form, error.message);
    } finally {
      delete form.dataset.busy;
    }
    if (!form.isConnected || (form.closest('dialog') && !dialog.open) || who !== actor) return;
  } else x.files = [];
  let message;
  switch (cmd) {
    case 'reset':
      db = newWorkspace();
      Directory.reset();
      Delivery.reset();
      switchActor('biz', 'biz');
      page = 'mine';
      project = -1;
      filter = query = '';
      save();
      dialog.close();
      route(db.coop ? '#guide' : '#1004');
      toast('已恢复示例数据');
      return;
    case 'new': {
      if (role !== 'biz' || !enabled(who, role)) return explain(form, '请使用业务账号提交。');
      if (db.coop) {
        const error = Modes.validate(x, actor);
        if (error) return explain(form, error);
        const row = Modes.bind(createDemand(x, actor), x.recipient);
        row.logs[0].text = Modes.label(row.mode) + ' · ' + Modes.destination(row);
        save();
        dialog.close();
        page = 'mine';
        filter = query = '';
        project = -1;
        route('#' + row.id);
        toast('已提交，' + Modes.destination(row));
        return;
      }
      const info = db.owners[Number(x.project)];
      if (
        !info ||
        !enabled(info.manager, 'lead') ||
        !Projects.receivers(Number(x.project)).some((u) => u.id === info.owner)
      )
        return explain(form, '请先让管理员检查项目的接收团队和默认开发。');
      const row = createDemand(x, actor);
      if (form.dataset.sample) db.walkthrough = row.id;
      save();
      dialog.close();
      page = 'mine';
      filter = query = '';
      project = -1;
      route('#' + row.id);
      toast('已提交给' + db.owners[row.project].team);
      return;
    }
    default: {
      const ctx = { cmd, arg, d, x, form, at, who, log };
      message = ['change', 'decide', 'impact', 'consent', 'scope', 'baseline'].includes(cmd)
        ? Planning.submit(ctx)
        : applyAction(ctx);
      if (message === false) return;
    }
  }
  if (dialog.open) dialog.close();
  save();
  if (d && !boardDemand && cmd !== 'comment') {
    const suffix = ['task', 'addTask'].includes(cmd) ? '/tasks' : '';
    route('#' + current + suffix, true);
  } else {
    render();
    if (cmd === 'comment') $('form[data-form="comment"]').scrollIntoView({ block: 'nearest' });
  }
  toast(typeof message === 'string' ? message : '已保存');
});
readRoute();
