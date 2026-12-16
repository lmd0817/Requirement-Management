'use strict';

// 每个动作的经办人、标签和可办理条件从同一张单据推导。项目发布新模式不会改变在途单。
const Routing = (() => {
  const handled = new Set([
    'assign',
    'decline',
    'release',
    'assess',
    'take',
    'plan',
    'confirmTerms',
    'reviseTerms',
    'defer',
    'resume',
    'reject',
    'handover',
    'receive',
    'cancelHandover',
  ]);
  const managed = (d) => d.mode === 'managed';
  const pool = (d) => d.mode === 'pool';
  const steward = (d) => (managed(d) ? 'lead' : 'biz');
  const isSteward = (d) => (managed(d) ? isLead(d) : isBusiness(d));
  const canReview = (d) => isBusiness(d) && actor !== last(d.rounds)?.who;
  const dueToday = () => stamp().slice(0, 10);
  const freshDeveloper = (d) => Modes.candidates(d).filter((u) => u.id !== d.owner);
  const roleId = (d, job) => (job === 'biz' ? business(d) : job === 'lead' ? manager(d) : d.owner);
  const pendingTerms = (d) => d.reviewed && d.proposal?.confirmed === false;
  const current = (step) => step.uid === actor && step.job === role;
  function resumeJob(d) {
    if (d.stage < 2) return steward(d);
    if (!d.resumeDev) return 'dev';
    return !d.resumeBiz ? 'biz' : 'lead';
  }
  function main(d) {
    const step = (job, cmd, label, uid) => ({ job, cmd, label, uid: uid ?? roleId(d, job) });
    if (closed(d)) return { label: d.cancelled ? stateTitle(d) : d.stage === 5 ? '已完成' : '未采纳' };
    if (d.recovery) return step('admin', '', '指定接手人', eligible('admin')[0]?.id || '');
    if (d.exception === 'ask') return step('biz', 'supplement', '补充资料');
    if (d.exception === 'defer') return step(resumeJob(d), 'resume', '确认恢复');
    if (d.stage === 0) {
      if (pool(d)) {
        const candidates = Modes.candidates(d);
        // 队列由成员共同认领。uid 只供切换体验视角，成功认领后才写入 owner。
        return step('dev', 'claim', '认领需求', teamMember(d) ? actor : candidates[0]?.id || '');
      }
      if (!d.owner) return step(steward(d), 'assign', managed(d) ? '指派开发' : '重新指定开发');
      return step('dev', 'claim', '接单评估');
    }
    if (d.stage === 1) {
      if (pendingTerms(d)) return step('biz', 'confirmTerms', '确认交付差异');
      if (d.reviewed && d.proposal && managed(d)) return step('lead', 'plan', '确认排期');
      return step('dev', 'assess', managed(d) ? '提交评估' : '评估并承诺');
    }
    if (d.stage === 2) return step('dev', 'start', '开始开发');
    if (d.stage === 3) return step('dev', 'deliver', returned(d) ? '重新交付' : '提交验收');
    return step('biz', 'accept', '业务验收');
  }
  function next(d) {
    if (!closed(d)) {
      if (d.transfer) return { job: 'dev', uid: d.transfer.to, cmd: 'receive', label: '确认接手' };
      if (d.recovery) return main(d);
      if (waiting(d)) {
        const job = Planning.job(d),
          cmd = Planning.method(d);
        return {
          job,
          uid: roleId(d, job),
          cmd,
          label: { impact: '评估变更', consent: '确认变更', decide: '决定变更' }[cmd],
        };
      }
    }
    return main(d);
  }
  function todo(d) {
    if (!enabled(actor, role) || !visible(d)) return false;
    if (d.recovery) return !!d.transfer && canAct('receive', d);
    if (taskMine(d) && !d.exception) return true;
    // 业务仍可验收已交付的成果。交接人只需确认或拒绝接手。
    if (d.transfer && d.stage === 4 && canReview(d)) return true;
    return current(next(d));
  }
  function primary(d) {
    const item = next(d);
    if (!current(item) || !canAct(item.cmd, d)) return '';
    return item.cmd === 'accept' ? 'latest' : item.cmd;
  }
  function suggestion(d) {
    if (d.recovery) return next(d).label;
    if (taskMine(d) && !current(next(d)) && !d.transfer && !waiting(d)) return '处理内部任务';
    if (d.stage === 3 && !waiting(d) && !d.transfer && !d.exception && openTasks(d).length)
      return internal(d) ? '跟进内部任务' : '等待任务完成';
    return next(d).label;
  }
  // 同一单据可能同时有交接确认和业务验收，个人待办不能套用接手人的操作。
  function myAction(d) {
    if (d.transfer && allowed('accept', d)) return '业务验收';
    return suggestion(d);
  }
  function allowed(cmd, d, task) {
    const leadOrBiz = isSteward(d);
    if (
      d.recovery &&
      (!d.transfer?.recovery || d.recovery.from !== d.owner || !['receive', 'cancelHandover'].includes(cmd))
    )
      return false;
    if (!d.recovery && d.exception === 'defer') {
      if (cmd === 'resume') return current(main(d));
      return cmd === 'reject' && d.stage < 2 && leadOrBiz;
    }
    if (!d.recovery && d.exception === 'ask') return cmd === 'supplement' && isBusiness(d);
    if (d.transfer) {
      if (cmd === 'receive')
        return (
          role === 'dev' &&
          actor === d.transfer.to &&
          Modes.mayReceive(d, actor) &&
          d.transfer.from === d.owner &&
          d.transfer.expires > stamp()
        );
      if (cmd === 'cancelHandover')
        return (
          (actor === d.transfer.to && role === 'dev') ||
          (d.transfer.who === actor && role === d.transfer.job) ||
          (!d.recovery && managed(d) && isLead(d))
        );
      if (!['progress', 'accept', 'return', 'task'].includes(cmd)) return false;
    }
    const change = waiting(d);
    const assessed = d.stage === 1 && d.reviewed && !!d.proposal;
    switch (cmd) {
      case 'assign':
        return d.stage === 0 && !pool(d) && leadOrBiz && (!d.owner || freshDeveloper(d).length > 0);
      case 'claim':
        return d.stage === 0 && teamMember(d) && (pool(d) || isOwner(d));
      case 'take':
        return !managed(d) && allowed('claim', d);
      case 'decline':
        return d.stage === 0 && !pool(d) && isOwner(d);
      case 'release':
        return d.stage === 1 && pool(d) && isOwner(d);
      case 'assess':
      case 'ask':
        return d.stage === 1 && !assessed && isOwner(d);
      case 'confirmTerms':
        return assessed && pendingTerms(d) && isBusiness(d);
      case 'reviseTerms':
        return assessed && current(main(d));
      case 'plan':
        return assessed && !pendingTerms(d) && isLead(d);
      case 'defer':
      case 'reject':
        return d.stage < 2 && leadOrBiz;
      case 'handover':
        return (
          d.stage > 0 &&
          !change &&
          (pool(d) ? d.stage >= 2 && isOwner(d) : leadOrBiz) &&
          freshDeveloper(d).length > 0
        );
      case 'start':
        return d.stage === 2 && isOwner(d);
      case 'progress':
        return d.stage === 3 && isOwner(d);
      case 'deliver':
        return d.stage === 3 && isOwner(d) && !openTasks(d).length && !change && actor !== business(d);
      case 'accept':
      case 'return':
        return d.stage === 4 && canReview(d) && !last(d.rounds)?.result && (cmd === 'return' || !change);
      case 'addTask':
        return [2, 3].includes(d.stage) && (isOwner(d) || isLead(d));
      case 'task':
        return [2, 3].includes(d.stage) && !!task && (isOwner(d) || (teamMember(d) && actor === task.owner));
      case 'change':
        return canChange(d);
      case 'impact':
      case 'consent':
      case 'decide':
        return !!change && next(d).cmd === cmd && current(next(d));
      default:
        return false;
    }
  }

  function tip(d) {
    if (d.recovery) {
      const t = d.transfer;
      return (
        '原开发账号已停用，暂停办理。' +
        (t
          ? '请' + db.accounts[t.to].name + '于 ' + t.expires + ' 前确认接手。拒绝或过期后由管理员重新指定。'
          : '请管理员在用户管理中指定接手人。')
      );
    }
    if (d.transfer) {
      const t = d.transfer;
      return `${db.accounts[t.from].name} → ${db.accounts[t.to].name} · ${t.expires} 前确认。接手前保留原跟进人，暂停交付和改约。${t.reason}`;
    }
    if (d.exception === 'ask') return '待补充 · ' + d.reason.text;
    if (d.exception === 'defer') {
      const plan =
        d.stage < 2
          ? '恢复后回原办理阶段。'
          : '由开发、业务' + (managed(d) ? '及项目负责人' : '') + '依次确认。原承诺日不变。';
      return d.reason.text + ' · 复核日 ' + (d.reason.review || '待确认') + '。' + plan;
    }
    if (waiting(d))
      return '变更待处理，暂不能提交或通过验收。' + (d.stage === 4 ? '仍可退回修改。' : '') + waiting(d).text;
    if (d.stage === 0) {
      const prior = d.refusal ? d.refusal.text + '。' : '';
      const preferred = enabled(d.preferred, 'dev')
        ? '业务期望由' + db.accounts[d.preferred].name + '跟进。'
        : '';
      if (pool(d)) return prior + preferred + '合格成员共享一张待认领单，先认领者负责跟进。';
      if (!d.owner) return prior + preferred + '请从项目成员中选择开发人员。';
      return (
        '仅指定的开发人员可接单。无法承接时，请说明原因并退回' +
        (managed(d) ? '项目负责人改派。' : '业务重新选择。')
      );
    }
    if (d.stage === 1) {
      if (pendingTerms(d)) return '建议的日期或验收条件与业务期望不同，请核对后确认或退回复评。';
      if (d.reviewed && d.proposal) return '业务与开发已对齐，请按本版排期。需要调整请退回复评。';
      if (d.revisionNote) return '退回复评 · ' + d.revisionNote;
      if (d.supplements?.length) return '已补充资料，请核对最新说明后重新评估。';
      return managed(d)
        ? '开发提出可行方案，由负责人确认排期。'
        : '评估后可直接承诺。与期望有差异时，先由业务确认。';
    }
    if (d.stage === 2) return '开工后可更新进展、拆分任务并提交交付。';
    if (d.stage === 4) return '请对照验收条件核对本轮交付，退回时说明需要修正的内容。';
    if (openTasks(d).length)
      return internal(d)
        ? '还有 ' + openTasks(d).length + ' 项内部任务未完成，完成后才能交付。'
        : '正在处理内部任务。';
    if (returned(d)) return '上轮退回 · ' + last(d.rounds).result.text;
    return '开发预计日可更新。如需修改已确认的承诺或范围，请提出变更。';
  }
  function terms(d) {
    const p = d.proposal;
    if (!p) return '';
    return `<div class="rt-terms">
      <div><small>原始期望 · ${esc(d.wanted || '未填日期')}</small><p>${esc(d.goal || '未填写期望结果')}</p></div>
      <div><small>本次建议 · ${esc(p.due)}</small><p>${esc(p.text)}</p></div>
      </div>`;
  }
  function panel(d) {
    if (d.exception === 'reject')
      return `<section class="stopped">
       <h3>${d.cancelled ? (d.stage >= 2 ? '变更决定 · 取消需求' : '业务撤销') : '未采纳'} · 已结束</h3>${byline(d.reason.who, d.reason.at)}<p>${esc(d.reason.text)}</p></section>`;
    if (closed(d)) return '';
    const item = next(d);
    const mine = current(item);
    const primaryCmd = primary(d);
    const actions = [];
    const add = (cmd, label, css = 'outline') => {
      if (cmd !== primaryCmd && canAct(cmd, d)) actions.push(btn(cmd, label, css));
    };
    if (primaryCmd && primaryCmd !== 'latest') actions.push(btn(primaryCmd, item.label, 'primary'));
    if (!mine && enabled(item.uid, item.job)) actions.push(switchTo(item.uid, item.job));
    if (item.cmd === 'claim' && pool(d) && !mine) {
      for (const u of Modes.candidates(d)
        .filter((u) => u.id !== item.uid)
        .slice(0, 2))
        actions.push(switchTo(u.id, 'dev'));
    }
    add('assign', '改派开发');
    add('take', '直接评估并承诺');
    add('decline', '无法承接');
    add('release', '放回队列');
    add('ask', '请求补充');
    add('reviseTerms', '退回复评');
    add('defer', '暂缓');
    add('reject', managed(d) ? '不采纳' : '撤销需求', 'danger');
    add('handover', '转交开发');
    add('cancelHandover', d.transfer?.to === actor && role === 'dev' ? '拒绝交接' : '撤销交接', 'danger');
    add('progress', '更新进展');
    add('start', '开始开发');
    if (canAct('addTask', d) && tab !== 'tasks')
      actions.push(
        btn('tab:tasks', '内部任务' + (openTasks(d).length ? ' · ' + openTasks(d).length : ''), 'soft')
      );
    if (taskMine(d) && tab !== 'tasks' && !isOwner(d) && !d.exception && !d.recovery)
      actions.push(btn('tab:tasks', '办理我的任务', 'soft'));
    if (d.stage === 4 && canAct('return', d)) {
      const review = btn('latest', canAct('accept', d) ? '查看交付并验收' : '查看本轮交付', 'primary');
      if (primaryCmd === 'latest') actions.unshift(review);
      else actions.push(review);
    }
    const target = mine
      ? '待我处理'
      : item.cmd === 'claim' && pool(d)
        ? esc(db.owners[d.project].team)
        : nameOf(item.uid);
    return `<section class="handoff rt-panel"><div>
      <h3>${target} · ${item.label}</h3><p>${esc(tip(d))}</p>
      </div>${d.stage === 1 && d.reviewed ? terms(d) : ''}
      ${actions.length ? `<div class="actions">${actions.join('')}</div>` : ''}</section>`;
  }

  function open(cmd, d) {
    const note = (label, optional = false) => field('text', label, 'area', '', !optional);
    const info = (text) => `<div class="summary">${esc(text)}</div>`;
    const show = (title, body, submit = title) => pop(title, body, cmd, submit);
    const ownerName = db.accounts[d.owner]?.name;
    const hours = d.transferHours || 24;
    switch (cmd) {
      case 'assign': {
        const choices = freshDeveloper(d);
        const recommendation =
          choices.find((u) => u.id === d.preferred) ||
          choices.find((u) => u.id === db.owners[d.project].owner);
        return show(
          d.owner ? '改派开发' : '指定开发',
          info(d.owner ? '原指定人 ' + ownerName + ' 将失去接单入口。' : '确认后仅指定开发人员可以接单。') +
            chooseDev(recommendation?.id || choices[0]?.id, '', choices) +
            note('指派说明', !d.owner),
          '确认指派'
        );
      }
      case 'decline':
        return show(
          '无法承接',
          info('退回' + (managed(d) ? '项目负责人改派。' : '业务重新指定。')) + note('无法承接的原因'),
          '确认退回'
        );
      case 'release':
        return show(
          '放回队列',
          info('原评估记录保留。待确认方案失效，合格成员可重新认领。') + note('放回原因'),
          '确认放回'
        );
      case 'assess':
      case 'take': {
        const date = d.wanted && d.wanted >= dueToday() ? d.wanted : '';
        return show(
          managed(d) ? '提交评估' : '评估并承诺',
          info(
            (cmd === 'take' ? '提交即接单。' : '') +
              '期望使用日 ' +
              (d.wanted || '未指定') +
              '。条件或日期存在差异时先由业务确认。'
          ) +
            field('text', '验收条件', 'area', d.standard || d.goal) +
            field('due', managed(d) ? '建议交付日' : '承诺交付日', 'date', date) +
            field('note', '评估说明', 'text', '', false) +
            (!managed(d)
              ? '<label class="rt-check"><input type="checkbox" name="begin">承诺生效后立即开始开发</label>'
              : ''),
          '提交评估'
        );
      }
      case 'confirmTerms':
        return show(
          '确认交付差异',
          terms(d) +
            info(managed(d) ? '同意后仍需项目负责人确认排期。' : '同意后将按本版承诺日期和条件交付。'),
          '同意本版'
        );
      case 'reviseTerms':
        return show('退回复评', note('希望调整的内容'), '交回开发');
      case 'plan':
        return show('确认排期', terms(d) + info('开发人员 · ' + ownerName + '。调整方案请先退回复评。'));
      case 'defer':
        return show(
          '暂缓需求',
          note('暂缓原因和恢复条件') +
            field('reviewDate', '复核日期', 'date') +
            info('由' + (managed(d) ? '项目负责人' : '业务经办人') + '确认恢复，保留原办理阶段。'),
          '确认暂缓'
        );
      case 'resume':
        return show('确认恢复', info(tip(d)) + note('恢复说明', true));
      case 'reject':
        return show(
          managed(d) ? '不采纳' : '撤销需求',
          info('本次操作将结束需求，历史记录仍可查。') + note('原因'),
          '确认结束'
        );
      case 'handover': {
        const tasks = openTasks(d).filter((t) => t.owner === d.owner);
        return show(
          '转交开发',
          info('原跟进人 ' + ownerName + '。候选人需在 ' + hours + ' 小时内接手，确认前暂停交付和改约。') +
            chooseDev('', d.owner, Modes.candidates(d)) +
            note('转交原因') +
            tasks
              .map(
                (t) =>
                  `<label class="rt-check"><input type="checkbox" name="move${t.id}">一起移交 · ${esc(t.title)}</label>`
              )
              .join('') +
            (tasks.length ? '<small>未勾选的内部任务由原执行人继续完成。</small>' : ''),
          '发起交接'
        );
      }
      case 'receive':
        return show(
          '确认接手',
          info(tip(d)) +
            info(
              '保留既有承诺。' +
                (d.transfer.tasks?.length ? '同时接手 ' + d.transfer.tasks.length + ' 项未完成任务。' : '') +
                (d.stage === 1 ? '原评估需重新确认。' : '') +
                (waiting(d) ? '在途变更由新接手人重新评估。' : '')
            )
        );
      case 'cancelHandover':
        return show(
          d.transfer.to === actor && role === 'dev' ? '拒绝交接' : '撤销交接',
          info(d.recovery ? '需求继续暂停，等待管理员重新指定。' : '恢复原有办理流程。') + note('原因'),
          '确认'
        );
    }
  }

  function clearProposal(d) {
    d.reviewed = false;
    d.standard = '';
    delete d.proposal;
    delete d.assessment;
    delete d.revisionNote;
  }
  function schedule(d, log) {
    const p = d.proposal;
    const record =
      p.confirmedBy && !managed(d)
        ? (label, text) =>
            d.logs.push({ who: p.who, at: p.confirmedAt, label, text: text + ' · 业务确认后自动生效' })
        : log;
    d.stage = 2;
    d.standard = p.text;
    d.due = p.due;
    d.scope = true;
    record('确认排期', p.due + ' · ' + p.text);
    if (p.begin) {
      d.stage = 3;
      record('开始开发', '按评估时选择的方式自动开始');
    }
    return p.begin ? '已开始开发' : '已确认排期';
  }
  function reassign(d, id) {
    d.owner = id;
    d.assignmentVersion = (d.assignmentVersion || 0) + 1;
    delete d.refusal;
    if (d.stage <= 1) clearProposal(d);
  }
  function reconcile(d) {
    const t = d.transfer;
    if (!d.mode || !t) return false;
    const stale = t.expires <= stamp();
    if (
      !stale &&
      d.owner === t.from &&
      Modes.mayReceive(d, t.to) &&
      (t.recovery ? d.recovery?.from === t.from : !d.recovery && Modes.mayReceive(d, t.from)) &&
      !closed(d)
    )
      return false;
    delete d.transfer;
    d.logs.push({
      who: t.who,
      at: stamp(),
      label: '系统关闭交接',
      text: stale ? '候选人未在期限内确认。' : '经办人、人员资格或需求状态已改变。',
    });
    return true;
  }
  function apply({ cmd, d, x, form, who, at, log }) {
    const reason = { who, at, text: x.text };
    switch (cmd) {
      case 'assign':
      case 'handover': {
        if (!freshDeveloper(d).some((u) => u.id === x.owner))
          return explain(form, '请选择其他合格项目成员。');
        const from = db.accounts[d.owner]?.name,
          to = db.accounts[x.owner].name;
        if (cmd === 'assign') {
          reassign(d, x.owner);
          log(
            from ? '改派开发' : '指派开发',
            (from ? from + ' → ' : '') + to + (x.text ? ' · ' + x.text : '')
          );
          return '已交给' + to + '接单';
        }
        const expires = new Date(Date.now() + (d.transferHours || 24) * 3600000)
          .toLocaleString('sv-SE')
          .slice(0, 16);
        const tasks = openTasks(d)
          .filter((t) => t.owner === d.owner && x['move' + t.id])
          .map((t) => t.id);
        d.transfer = { from: d.owner, to: x.owner, who, job: role, at, reason: x.text, expires, tasks };
        log('发起开发交接', from + ' → ' + to + ' · ' + x.text + ' · ' + expires + ' 前确认');
        return '等待' + to + '确认接手';
      }
      case 'receive': {
        const transfer = d.transfer;
        for (const t of openTasks(d)) {
          if (t.owner === d.owner && transfer.tasks?.includes(t.id)) {
            t.owner = who;
            t.revision = (t.revision || 0) + 1;
            log('移交内部任务', t.title, true);
          }
        }
        reassign(d, who);
        delete d.transfer;
        if (transfer.recovery) {
          delete d.recovery;
          delete d.resumeDev;
          delete d.resumeBiz;
          if (d.stage === 0) d.stage = 1;
          const c = waiting(d);
          if (c && c.status !== '待评估') Planning.reassess(c, who, at, '更换开发，请重新评估。', log);
        }
        log(
          '确认接手',
          db.accounts[transfer.from].name +
            ' → ' +
            db.accounts[who].name +
            (d.stage === 1 ? ' · 请重新评估' : '')
        );
        break;
      }
      case 'cancelHandover':
        log(d.transfer.to === who && role === 'dev' ? '拒绝接手' : '撤销交接', x.text);
        delete d.transfer;
        break;
      case 'release':
      case 'decline':
        reassign(d, '');
        d.stage = 0;
        d.refusal = reason;
        log(cmd === 'release' ? '放回队列' : '无法承接', x.text);
        return pool(d) ? '已放回团队队列' : '已退回重新指定';
      case 'take':
      case 'assess': {
        if (pastDate(form, x.due)) return false;
        if (cmd === 'take') {
          d.owner = who;
          d.stage = 1;
          log('接单评估');
        }
        const differs = (d.wanted && x.due > d.wanted) || x.text !== (d.goal || '').trim();
        d.proposal = {
          ...reason,
          due: x.due,
          note: x.note,
          confirmed: !differs,
          begin: !managed(d) && !!x.begin,
        };
        d.standard = x.text;
        d.reviewed = true;
        d.assessment = x.note;
        delete d.revisionNote;
        log(
          '完成评估',
          [x.due, x.text, x.note, x.pastReason && '历史补录 · ' + x.pastReason].filter(Boolean).join(' · ')
        );
        if (differs) return '等待业务确认交付差异';
        if (managed(d)) return '已提交负责人排期';
        return schedule(d, log);
      }
      case 'confirmTerms':
      case 'plan': {
        if (!Modes.mayReceive(d, d.owner)) return explain(form, '原开发人员已无法接手，请先处理人员交接。');
        if (cmd === 'confirmTerms') {
          d.proposal.confirmed = true;
          d.proposal.confirmedBy = who;
          d.proposal.confirmedAt = at;
          log('业务确认交付差异', d.proposal.due + ' · ' + d.proposal.text);
          if (managed(d)) return '等待负责人排期';
        }
        return schedule(d, log);
      }
      case 'reviseTerms':
        clearProposal(d);
        d.revisionNote = x.text;
        log('退回复评', x.text);
        break;
      case 'defer':
        if (!x.reviewDate || x.reviewDate < dueToday()) return explain(form, '复核日不能早于今天。');
        d.exception = 'defer';
        d.reason = { ...reason, review: x.reviewDate };
        log('暂缓安排', x.text + ' · ' + x.reviewDate + ' 复核');
        break;
      case 'resume':
        if (d.owner && !Modes.mayReceive(d, d.owner))
          return explain(form, '原开发人员失效，请先由管理员完成交接。');
        if (!d.owner && !Modes.candidates(d).length)
          return explain(form, '当前无人可接单，请先修复项目成员。');
        if (d.stage >= 2) {
          if (role === 'dev') d.resumeDev = true;
          if (role === 'biz') d.resumeBiz = true;
          if (role !== steward(d)) {
            log('同意恢复', x.text);
            return '等待下一位确认恢复';
          }
        }
        delete d.resumeDev;
        delete d.resumeBiz;
        delete d.exception;
        delete d.reason;
        log('恢复办理', x.text);
        break;
      case 'reject':
        d.cancelled = !managed(d);
        d.exception = 'reject';
        d.reason = reason;
        log(d.cancelled ? '业务撤销' : '决定不采纳', x.text);
        break;
    }
    return '已保存';
  }
  return {
    main,
    next,
    todo,
    primary,
    suggestion,
    myAction,
    allowed,
    panel,
    handles: (cmd) => handled.has(cmd),
    open,
    apply,
    reconcile,
  };
})();
