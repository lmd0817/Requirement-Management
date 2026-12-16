'use strict';

// 历史署名不会随工作交接变化。主单、变更和内部任务分别计算当前责任人。
const enabled = (uid, job) => db.accounts[uid]?.active && db.accounts[uid].roles.includes(job);
const eligible = (job) => Object.values(db.accounts).filter((a) => enabled(a.id, job));
const manager = (d) => (db.coop ? Modes.manager(d) : db.owners[d.project].manager);
const business = (d) => d.bizOwner || d.author;
const developer = (d) => d.owner || (d.mode ? '' : db.owners[d.project].owner);
const closed = (d) => d.stage === 5 || d.exception === 'reject';
const openTasks = (d) => d.tasks.filter((t) => !t.done);
const teamMember = (d) =>
  role === 'dev' &&
  (d.mode ? Modes.mayReceive(d, actor) : db.accounts[actor]?.team === db.owners[d.project].team);
const isLead = (d) => role === 'lead' && (!d.mode || d.mode === 'managed') && actor === manager(d);
const isOwner = (d) => role === 'dev' && actor === d.owner && (!d.mode || Modes.mayReceive(d, actor));
const isBusiness = (d) => role === 'biz' && actor === business(d);
const internal = (d) =>
  isLead(d) || teamMember(d) || isOwner(d) || (role === 'dev' && d.tasks.some((t) => t.owner === actor));
const visible = (d) => internal(d) || isBusiness(d) || (role === 'biz' && actor === d.author);
const permittedLogs = (d) => d.logs.filter((l) => !l.internal || internal(d));

const stateTitle = WorkStatus.stateOf;
function mainJob(d) {
  if (closed(d)) return null;
  if (d.mode) return Routing.main(d).job;
  if (d.exception === 'ask') return 'biz';
  if (d.exception === 'defer') return 'lead';
  return ['dev', d.reviewed ? 'lead' : 'dev', 'dev', 'dev', 'biz'][d.stage];
}
const mainRole = (d) =>
  d.mode ? Routing.main(d).uid : { dev: developer(d), lead: manager(d), biz: business(d) }[mainJob(d)];
const nextJob = (d) =>
  d.mode ? Routing.next(d).job : waiting(d) ? (waiting(d).status === '待评估' ? 'dev' : 'lead') : mainJob(d);
const nextRole = (d) =>
  d.mode
    ? Routing.next(d).uid
    : waiting(d)
      ? nextJob(d) === 'lead'
        ? manager(d)
        : developer(d)
      : mainRole(d);
const taskMine = (d) => role === 'dev' && openTasks(d).some((t) => t.owner === actor);
const todo = (d) =>
  !closed(d) &&
  (d.mode
    ? Routing.todo(d)
    : (d.stage === 0 && teamMember(d)) || (nextRole(d) === actor && nextJob(d) === role) || taskMine(d));
const canChange = (d) =>
  d.stage >= 2 &&
  d.stage <= 4 &&
  !waiting(d) &&
  (!d.mode || (!d.exception && !d.transfer && !d.recovery)) &&
  (isBusiness(d) || isOwner(d) || isLead(d));

function canAct(cmd, d, task) {
  if (!d || !visible(d) || !enabled(actor, role)) return false;
  if (cmd === 'comment') return true;
  if (closed(d)) return false;
  if (d.mode) return Routing.allowed(cmd, d, task);
  const pending = waiting(d);
  const assessing = d.stage === 1 && !d.exception;
  switch (cmd) {
    case 'assign':
      return isLead(d) && d.stage < 5;
    case 'claim':
      return d.stage === 0 && teamMember(d);
    case 'assess':
    case 'ask':
      return assessing && isOwner(d);
    case 'supplement':
      return d.exception === 'ask' && isBusiness(d);
    case 'defer':
      return assessing && isLead(d);
    case 'reject':
      return d.stage === 1 && d.exception !== 'ask' && isLead(d);
    case 'plan':
      return d.stage === 1 && d.exception !== 'ask' && isLead(d);
    case 'start':
      return d.stage === 2 && isOwner(d);
    case 'progress':
      return d.stage === 3 && isOwner(d);
    case 'deliver':
      return d.stage === 3 && isOwner(d) && !pending && !openTasks(d).length;
    case 'return':
      return d.stage === 4 && isBusiness(d);
    case 'accept':
      return d.stage === 4 && isBusiness(d) && !pending;
    case 'addTask':
      return [2, 3].includes(d.stage) && (isOwner(d) || isLead(d));
    case 'task':
      return [2, 3].includes(d.stage) && !!task && (isOwner(d) || (role === 'dev' && task.owner === actor));
    case 'change':
      return canChange(d);
    case 'impact':
      return pending?.status === '待评估' && isOwner(d);
    case 'decide':
      return pending?.status === '待决策' && isLead(d);
    default:
      return false;
  }
}
function primaryMethod(d) {
  if (!todo(d)) return '';
  if (d.mode) return Routing.primary(d);
  if (waiting(d)) return canAct('impact', d) ? 'impact' : canAct('decide', d) ? 'decide' : '';
  if (d.exception === 'ask') return 'supplement';
  if (d.stage === 4) return 'latest';
  const cmd = ['claim', mainJob(d) === 'lead' ? 'plan' : 'assess', 'start', 'deliver'][d.stage];
  return canAct(cmd, d) ? cmd : '';
}
function mainAction(d) {
  if (d.mode) return Routing.main(d).label;
  if (d.exception === 'ask') return '补充资料';
  if (d.exception === 'defer') return '恢复排期';
  if (d.stage === 3 && waiting(d)) return '开发中';
  if (d.stage === 3 && internal(d) && openTasks(d).length) return '等待任务完成';
  if (d.exception === 'reject') return '未采纳';
  return [
    '接单评估',
    d.reviewed ? '确认排期' : '完成评估',
    '开始开发',
    returned(d) ? '重新交付' : '提交验收',
    '业务验收',
    '已结束',
  ][d.stage];
}
function suggestions(d) {
  if (d.mode) return Routing.suggestion(d);
  if (waiting(d)) return waiting(d).status === '待评估' ? '评估变更' : '决定变更';
  if (internal(d) && taskMine(d)) return '处理内部任务';
  if (d.stage === 3 && openTasks(d).length && internal(d)) return '跟进内部任务';
  return mainAction(d);
}
const switchTo = (who, job) =>
  btn(
    'role:' + who + (who === job ? '' : '@' + job),
    '切换到' +
      nameOf(who) +
      (db.accounts[who]?.roles.length > 1 ? ' · ' + jobTitles[job] : '') +
      icon('arrow', 15),
    'soft'
  );

function actionPanel(d) {
  if (d.mode) return Routing.panel(d);
  if (d.exception === 'reject')
    return `<section class="stopped"><h3>项目决定 · 未采纳</h3>
    ${byline(d.reason.who, d.reason.at)}<p>${esc(d.reason.text)}</p></section>`;
  if (closed(d)) return '';
  const change = waiting(d);
  const pending = openTasks(d);
  const mine = mainRole(d) === actor && mainJob(d) === role;
  const method = primaryMethod(d);
  const actions = [];
  const add = (cmd, label, css = 'soft') => {
    if (canAct(cmd, d)) actions.push(btn(cmd, label, css));
  };
  let tip =
    d.stage === 0
      ? db.owners[d.project].team + ' 可以接单，项目负责人也可以指定开发。'
      : returned(d)
        ? '上轮退回 · ' + last(d.rounds).result.text
        : d.exception
          ? d.reason.text
          : d.stage === 4
            ? '请核对本轮交付与验收条件。'
            : d.stage === 1 && d.reviewed
              ? '评估已完成，请确认本期验收条件和承诺日。'
              : d.stage === 1 && d.supplements?.length
                ? '资料已补充，请重新评估。'
                : d.stage === 3 && last(d.rounds)?.result?.changed
                  ? '项目要求重新交付，请核对决定和当前验收条件。'
                  : d.stage === 3
                    ? '更新开发进展，完成后交给' + db.accounts[business(d)].name + '验收。'
                    : '办理后，下一位经办人会在待办中看到此单。';
  if (d.stage === 3 && internal(d) && pending.length)
    tip = `还有 ${pending.length} 项内部任务未完成，完成后才能交付。`;
  if (change) {
    tip =
      d.stage === 4
        ? '变更决定前暂不能通过，仍可退回开发修改。'
        : d.stage === 3
          ? '变更决定前暂不能交付，仍可更新进展。'
          : '变更处理中，原排期暂时保留。';
  }
  add('assign', d.owner ? '改派开发' : '指派开发');
  add('ask', '请求补充');
  add('defer', '暂缓');
  add('reject', '不采纳', 'danger');
  add('progress', '更新进展');
  if (canAct('plan', d) && method !== 'plan') add('plan', '直接排期');
  if (change && d.stage === 2) add('start', '开始开发');
  if (!change && method && method !== 'latest') add(method, mainAction(d), 'primary');
  if (canAct('addTask', d) && tab !== 'tasks')
    actions.push(btn('tab:tasks', '内部任务' + (pending.length ? ' · ' + pending.length : ''), 'soft'));
  if (taskMine(d) && tab !== 'tasks' && !isOwner(d))
    actions.push(btn('tab:tasks', '办理我的任务', 'primary'));
  if (d.stage === 4 && (tab !== 'detail' || round !== d.rounds.length - 1) && isBusiness(d))
    actions.push(btn('latest', '查看本轮验收', 'primary'));
  if (!mine && !canAct('claim', d) && (!change || mainRole(d) !== nextRole(d) || mainJob(d) !== nextJob(d)))
    actions.push(switchTo(mainRole(d), mainJob(d)));
  const leadText =
    !change && (mine || canAct('claim', d))
      ? '待我处理'
      : nameOf(mainRole(d)) + ' · ' + jobTitles[mainJob(d)];
  const step = change && d.stage === 4 ? '等待变更决定后验收' : mainAction(d);
  const changePanel = change
    ? `<div class="track pending-track"><div>
      <h3>变更 · ${nameOf(nextRole(d))} · ${suggestions(d)}</h3><p>${esc(change.text)}</p></div>
      <div class="actions">${method ? btn(method, suggestions(d), 'primary') : switchTo(nextRole(d), nextJob(d))}</div></div>`
    : '';
  if (!change && !actions.length && isBusiness(d) && d.stage === 4) return '';
  return `<section class="handoff"><div class="track"><div>
    <h3>${change ? '主单 · ' : ''}${leadText}　${step}</h3>
    <p>${esc(tip)}</p></div><div class="actions">${actions.join('')}</div></div>${changePanel}</section>`;
}

function explain(form, message) {
  let alert = form.querySelector('.form-error');
  if (!alert) {
    alert = document.createElement('p');
    alert.className = 'form-error';
    alert.setAttribute('role', 'alert');
    form.insertBefore(alert, form.querySelector(':scope > .actions'));
  }
  alert.textContent = message;
  alert.scrollIntoView({ block: 'nearest' });
  return false;
}

function pastDate(form, date) {
  const warning = form.querySelector('.date-warning');
  if (!date || date >= stamp().slice(0, 10)) {
    warning?.remove();
    return false;
  }
  if (warning?.dataset.date === date && form.elements.pastReason?.value.trim()) return false;
  warning?.remove();
  const block = document.createElement('div');
  block.className = 'date-warning';
  block.dataset.date = date;
  block.innerHTML = `<strong>承诺日 ${esc(date)} 已过去</strong>
    <p>请修改日期。若要补录历史排期，填写原因后再次确认。</p>${field('pastReason', '补录原因')}`;
  form.insertBefore(block, form.querySelector(':scope > .actions'));
  block.querySelector('input').focus();
  return true;
}

document.addEventListener('change', (e) => {
  if (['due', 'decision'].includes(e.target.name)) e.target.form?.querySelector('.date-warning')?.remove();
});

const chooseDev = (
  selected,
  exclude = '',
  candidates = eligible('dev')
) => `<label>开发人员<select name="owner" required>
  <option value="">请选择开发人员</option>${candidates
    .filter((u) => u.id !== exclude)
    .map(
      (u) =>
        `<option value="${esc(u.id)}" ${selected === u.id ? 'selected' : ''}>${esc(u.name)} · ${esc(u.team)}</option>`
    )
    .join('')}</select></label>`;

function taskView(d) {
  const canAdd = canAct('addTask', d);
  const items = d.tasks
    .map(
      (t) => `<article class="task-item">
    <div><h3>${esc(t.title)}</h3>${person(t.owner)} ${tag(t.done ? '已完成' : '待完成', t.done ? 'green' : 'amber')}</div>
    <div class="actions">${!t.done && actor !== t.owner && enabled(t.owner, 'dev') ? switchTo(t.owner, 'dev') : ''}
      ${canAct('task', d, t) ? btn('task:' + t.id, t.done ? '重新打开' : '标为完成', t.done ? 'outline' : 'soft') : ''}</div>
    </article>`
    )
    .join('');
  return `<section class="task-list"><div class="section-head"><h2>内部任务</h2>
    ${canAdd ? btn('addTask', icon('plus') + '拆分任务', 'soft') : ''}</div>
    <p>仅项目负责人和相关开发可见。未完成的任务会阻止提交验收。</p>
    ${items || empty('暂无内部任务', canAdd ? '需要协作时，可以分配给其他开发人员。' : '')}</section>`;
}

function createDemand(x, authorId) {
  const row = example(
    Math.max(1000, ...db.list.map((item) => item.id)) + 1,
    x.title,
    Number(x.project),
    0,
    x.desc,
    x.goal || '',
    x.priority || '普通',
    x.wanted || ''
  );
  row.logs[0] = { at: stamp(), who: authorId, label: '提交需求' };
  row.author = authorId;
  row.owner = '';
  row.tasks = [];
  row.files = x.files || [];
  db.list.unshift(row);
  return row;
}

function requestDialog(cmd, n, d) {
  const note = (label, init = '', optional = false) => field('text', label, 'area', init, !optional);
  const summary = (text) => `<div class="summary">${esc(text)}</div>`;
  const contract = () => summary('当前承诺 ' + d.due + '\n' + d.standard);
  const forecast = () =>
    field('due', '预计交付日', 'date', d.forecast ?? (cmd === 'start' ? d.due : ''), false);
  if (cmd === 'new' && role === 'biz') {
    const selected = project < 0 ? 0 : project;
    pop(
      '新建需求',
      field('title', '需求标题', 'text', '', true, '用一句话说明要解决的问题') +
        `<div class="fields"><label>所属项目<select name="project" required>${options(
          db.projects.map((_, i) => Projects.label(i)),
          selected
        )}</select></label>${select('priority', '优先级', ['普通', '高', '低'])}</div>
      <div class="summary" data-receivers></div>` +
        field('desc', '业务问题', 'area') +
        field('goal', '期望结果', 'text', '', false) +
        field('wanted', '期望使用日', 'date', '', false) +
        Evidence.picker(),
      cmd,
      '提交需求'
    );
    const picker = dialog.querySelector('[name=project]');
    const update = () => {
      const i = Number(picker.value),
        info = db.owners[i];
      const ready =
        info && Projects.receivers(i).some((u) => u.id === info.owner) && enabled(info.manager, 'lead');
      dialog.querySelector('[data-receivers]').textContent = ready
        ? `${info.team} · ${Projects.receivers(i).length} 人可接单，默认跟进 ${db.accounts[info.owner].name}，项目负责人 ${db.accounts[info.manager].name}`
        : '暂无可接单人员，请管理员检查项目的接收团队、默认开发及项目负责人。';
      dialog.querySelector('button.primary').disabled = !ready;
    };
    picker.addEventListener('change', update);
    update();
    return;
  }
  const task = d?.tasks.find((t) => t.id === n);
  if (!canAct(cmd, d, task)) return toast('当前角色或状态已变化，请核对待办。');
  if (d.mode && Routing.handles(cmd)) return Routing.open(cmd, d);
  switch (cmd) {
    case 'assign':
      return pop(
        d.owner ? '改派开发' : '指派开发',
        summary('可跨团队指派。只变更主单跟进人，已分配的内部任务保持原负责人。') +
          chooseDev(d.owner ? '' : developer(d), d.owner) +
          note('指派说明', '', !d.owner),
        cmd,
        '确认指派'
      );
    case 'claim':
      return pop(
        '接单评估',
        summary(db.accounts[actor].name + '将接手“' + d.title + '”，下一步核对验收条件。'),
        cmd,
        '确认接单'
      );
    case 'assess':
      return pop(
        '完成评估',
        note('建议验收条件', d.standard || d.goal) + field('note', '评估说明'),
        cmd,
        '提交项目负责人'
      );
    case 'ask':
      return pop(
        '请求补充',
        summary('交给' + db.accounts[business(d)].name + '补充，之后回到开发评估。') + note('还缺少什么资料'),
        cmd,
        '发送给业务'
      );
    case 'supplement':
      return pop(
        '补充资料',
        summary(d.reason.text) + note('补充说明') + Evidence.picker(),
        cmd,
        '交回开发评估'
      );
    case 'defer':
      return pop(
        '暂缓安排',
        summary('保留原单和开发跟进人。可在暂缓清单中恢复排期或决定不采纳。') + note('暂缓原因和恢复条件'),
        cmd,
        '确认暂缓'
      );
    case 'reject':
      return pop(
        '决定不采纳',
        summary('此操作将结束需求。提交人可以查看决定和说明，不能继续办理。') + note('不采纳原因'),
        cmd,
        '确认不采纳'
      );
    case 'plan':
      return pop(
        d.exception === 'defer' ? '恢复排期' : '确认排期',
        summary(
          '开发跟进人 · ' +
            db.accounts[developer(d)].name +
            (d.assessment ? '\n评估说明 · ' + d.assessment : '')
        ) +
          field('due', '承诺交付日', 'date', d.due || d.wanted) +
          note('本期验收条件', d.standard || d.goal),
        cmd,
        '确认排期'
      );
    case 'start':
      return pop('开始开发', contract() + forecast(), cmd, '开始开发');
    case 'progress':
      return pop(
        '更新进展',
        contract() +
          note('进展说明') +
          forecast() +
          '<small>仅修改进展不会改变已有预计日。清空日期可取消预测，不改变承诺。</small>',
        cmd,
        '保存进展'
      );
    case 'addTask':
      return pop(
        '拆分内部任务',
        field('title', '任务名称') +
          chooseDev('', '', d.mode ? Modes.candidates(d) : undefined) +
          summary('完成所有内部任务后，开发跟进人才能提交验收。'),
        cmd,
        '分配任务'
      );
    case 'task':
      return pop(
        task.done ? '重新打开任务' : '完成任务',
        summary(
          task.title +
            (task.done && !enabled(task.owner, 'dev')
              ? '\n原执行人已不可用，重开后由' + db.accounts[d.owner].name + '接手。'
              : '')
        ) + note('办理说明', '', true),
        cmd + ':' + task.id,
        task.done ? '确认重新打开' : '确认完成'
      );
    case 'deliver':
      return pop(
        '提交第 ' + (d.rounds.length + 1) + ' 轮交付',
        contract() +
          (returned(d) ? summary('上轮退回原因 · ' + last(d.rounds).result.text) : '') +
          note('开发交付说明') +
          Evidence.picker(),
        cmd,
        '提交业务验收'
      );
    case 'accept':
    case 'return': {
      const r = last(d.rounds);
      const pass = cmd === 'accept';
      return pop(
        pass ? '确认验收通过' : '退回开发修改',
        summary(`第 ${d.rounds.length} 轮 · ${db.accounts[r.who].name} 交付\n${r.text}`) +
          Evidence.list(r.files, '本轮交付') +
          contract() +
          `<p>${pass ? '通过后将结束需求，验收意见会随本轮保留。' : '本轮记为未通过，将退给' + nameOf(d.owner) + '修改。' + (waiting(d) ? '待定变更仍需继续处理。' : '')}</p>` +
          note(pass ? '验收意见' : '退回原因', '', pass),
        cmd,
        pass ? '确认通过' : '确认退回'
      );
    }
  }
}

function applyAction({ cmd, arg, d, x, form, at, who, log }) {
  const task = d?.tasks.find((t) => t.id === Number(arg));
  if (!canAct(cmd, d, task)) return explain(form, '当前角色或状态已变化，请关闭后核对最新进展。');
  if (d.mode && Routing.handles(cmd)) return Routing.apply({ cmd, d, x, form, at, who, log });
  const reason = { text: x.text, who, at };
  switch (cmd) {
    case 'assign': {
      if (!enabled(x.owner, 'dev') || d.owner === x.owner)
        return explain(form, '请选择其他已启用的开发人员。');
      const from = d.owner;
      d.owner = x.owner;
      d.assignmentVersion = (d.assignmentVersion || 0) + 1;
      if (d.stage === 0) d.stage = 1;
      log(
        from ? '改派开发' : '指派开发',
        (from ? db.accounts[from].name + ' → ' : '') +
          db.accounts[x.owner].name +
          (x.text ? ' · ' + x.text : '')
      );
      break;
    }
    case 'claim':
      d.stage = 1;
      d.owner = who;
      log('接单评估');
      break;
    case 'ask':
    case 'defer':
    case 'reject':
      d.exception = cmd;
      d.reason = reason;
      if (cmd === 'ask') d.reviewed = false;
      log({ ask: '请求业务补充', defer: '暂缓安排', reject: '决定不采纳' }[cmd], x.text);
      break;
    case 'supplement':
      (d.supplements ||= []).push({ ...reason, files: x.files });
      delete d.exception;
      delete d.reason;
      d.reviewed = false;
      log('已补充资料', x.text);
      break;
    case 'assess':
      d.reviewed = true;
      d.standard = x.text;
      d.assessment = x.note;
      log('完成评估', x.note + ' · ' + x.text);
      break;
    case 'plan':
      if (pastDate(form, x.due)) return false;
      if (!enabled(d.owner, 'dev')) return explain(form, '请先改派给已启用的开发人员。');
      d.stage = 2;
      d.standard = x.text;
      d.due = x.due;
      d.scope = true;
      delete d.exception;
      delete d.reason;
      log('确认排期', x.due + ' · ' + x.text + (x.pastReason ? ' · 历史补录原因 · ' + x.pastReason : ''));
      break;
    case 'start':
    case 'progress': {
      const oldDate = d.forecast;
      d.stage = 3;
      if (oldDate !== undefined || x.due) d.forecast = x.due;
      const change = x.due ? '预计 ' + x.due + ' 交付' : oldDate ? '已清除预计日' : '暂未预计';
      log(cmd === 'start' ? '开始开发' : '更新进展', (x.text ? x.text + ' · ' : '') + change);
      if (cmd === 'progress') d.progress = { ...reason, date: x.due };
      break;
    }
    case 'addTask':
      if (!enabled(x.owner, 'dev') || (d.mode && !Modes.mayReceive(d, x.owner)))
        return explain(form, '请选择有资格承接该任务的开发人员。');
      d.tasks.push({ id: d.tasks.length + 1, title: x.title, owner: x.owner, done: false });
      log('拆分内部任务', x.title + ' · ' + db.accounts[x.owner].name, true);
      break;
    case 'task':
      if (task.done && (!enabled(task.owner, 'dev') || (d.mode && !Modes.mayReceive(d, task.owner))))
        task.owner = d.owner;
      task.done = !task.done;
      task.revision = (task.revision || 0) + 1;
      log(task.done ? '完成内部任务' : '重新打开任务', task.title + (x.text ? ' · ' + x.text : ''), true);
      break;
    case 'deliver':
      d.stage = 4;
      d.rounds.push({ ...reason, files: x.files, standard: d.standard, due: d.due, result: null });
      log('提交第 ' + d.rounds.length + ' 轮交付', x.text);
      return '已提交给' + db.accounts[business(d)].name + '验收';
    case 'accept':
    case 'return': {
      const pass = cmd === 'accept';
      if (pass && d.transfer) {
        delete d.transfer;
        log('关闭开发交接', '业务已通过验收。');
      }
      d.stage = pass ? 5 : 3;
      last(d.rounds).result = { ...reason, pass, standard: d.standard, due: d.due };
      const message = pass ? '验收通过，需求已完成' : '验收未通过，已退回' + db.accounts[d.owner].name;
      log(message, x.text);
      return message;
    }
    case 'comment':
      if (!x.text && !x.files.length) return explain(form, '请输入讨论内容或选择附件。');
      d.comments.push({ ...reason, files: x.files });
      return '评论已发送';
  }
  return '已保存';
}

// 每条体验路径只选择视角和打开页面，仍由体验者亲自提交每个动作。
function scenario(key) {
  const id = key === 'resume' ? db.walkthrough : Number(key);
  const d = db.list.find((row) => row.id === id);
  if (d) {
    const job = key === '1002' ? 'lead' : nextJob(d) || 'biz';
    const who = key === '1002' ? manager(d) : nextRole(d) || business(d);
    return enabled(who, job) ? { d, job, who } : { d, job: 'lead', who: manager(d) };
  }
  if (key === 'new') return { job: 'biz', who: role === 'biz' ? actor : eligible('biz')[0]?.id };
  if (key === 'base') return { job: 'lead', who: role === 'lead' ? actor : db.owners[0].manager };
  return { job: 'admin', who: enabled(db.adminView, 'admin') ? db.adminView : eligible('admin')[0]?.id };
}

function guideView() {
  const paths = [
    ['1008', 'hand', '退回与重新验收', '查看交付说明，填写退回原因，再切到开发重交。'],
    ['1005', 'branch', '评估变更与下期转单', '评估影响，切换项目负责人做决定，再到变更记录跟进。'],
    ['1012', 'calendar', '预计延期与内部任务', '只更新进展，核对预计日，分配任务给其他开发。'],
    ['1002', 'switch', '改派、暂缓或不采纳', '从项目负责人视角处理评估中的需求。'],
    ['base', 'layers', '本期范围与基线', '保存一版基线，再到项目范围移出一项并查看差异。'],
    ['users', 'users', '人员离职交接', '转交业务或开发工作，换到接手人的待办继续处理。'],
    ['projects', 'folder', '项目接单配置', '选择接收团队，检查可以接单的人和默认跟进人。'],
    ['settings', 'bell', '通知与失败重试', '模拟群消息发送失败和重试。桌面提醒在右上角铃铛中。'],
  ];
  const currentRun = db.list.find((d) => d.id === db.walkthrough);
  const stages = [
    ['biz', '业务提交'],
    ['dev', '开发评估'],
    ['lead', '项目排期'],
    ['dev', '开发交付'],
    ['biz', '业务验收'],
  ];
  const info = db.owners[0];
  const owner = { biz: scenario('new').who, dev: info.owner, lead: info.manager };
  return `<div class="guide"><div class="titlebar"><div><h1>协作体验</h1><p>在同一标签页切换角色，所有操作只影响本次演练。</p></div>
    ${btn('page:board', icon('board') + '交付看板', 'outline')}</div>
    <section class="guide-start"><div class="section-head"><h2>从提交到验收</h2>
      ${btn('try:new', '用样例新建需求' + icon('arrow'), 'primary')}</div>
    <p>每次办理后，点击单据中的「切换到…」接着操作。资料不全时可以退回补充。</p>
    <ol>${stages.map(([job, label]) => `<li>${person(owner[job])}<b>${label}</b></li>`).join('')}</ol>
    ${currentRun ? btn('try:resume', '继续体验 REQ-' + currentRun.id + ' · ' + esc(StatusView.label(stateTitle(currentRun))) + icon('arrow'), 'soft') : ''}
    </section><h2>分场景体验</h2>
    <section class="guide-paths">${paths
      .map(([key, symbol, label, detail]) => {
        const { who, job, d } = scenario(key);
        const state = d ? ' · ' + esc(StatusView.label(stateTitle(d))) : '';
        const help = d && closed(d) ? '本单已结束，点击回看办理记录。' : detail;
        return btn(
          'try:' + key,
          `<i>${icon(symbol, 20)}</i><span><b>${label}</b><small>${help}</small>
        <small class="guide-actor">${nameOf(who)} · ${jobTitles[job]}${state}</small></span>${icon('next')}`,
          'guide-jump'
        );
      })
      .join(
        ''
      )}</section><p class="guide-foot">体验会保留当前进度。要重走已结束的场景，可在新标签页打开原型，或用左下角的「重置」恢复所有样例。</p></div>`;
}

function tryPath(key) {
  const { d, who, job } = scenario(key);
  if (!switchActor(who, job)) return toast('请先在用户管理启用对应角色。');
  toast('当前视角 · ' + db.accounts[who].name + ' · ' + jobTitles[job]);
  if (d) {
    page = 'mine';
    project = -1;
    filter = query = '';
    return route('#' + d.id);
  }
  if (key !== 'new') return navigate(key);
  navigate('mine');
  modal('new');
  const form = dialog.querySelector('form');
  form.dataset.sample = 'true';
  const date = new Date();
  date.setDate(date.getDate() + 7);
  const values = {
    title: '按批次导出质检异常记录',
    desc: '质检员逐条复制异常项，无法快速汇总本周问题。',
    goal: '按批次导出异常原因和处理人，导出条数与筛选结果一致。',
    wanted: date.toLocaleDateString('sv-SE'),
  };
  for (const [name, v] of Object.entries(values)) form.elements[name].value = v;
}
