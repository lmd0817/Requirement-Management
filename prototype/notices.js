'use strict';

// 只在当前标签页模拟提醒与投递。个人待办按账号和角色隔离，群测试不接受真实地址。
const Notices = (() => {
  const action = (cmd, label, css = 'outline') =>
    `<button type="button" data-notice="${cmd}" class="${css}">${label}</button>`;
  const pick = (key, label, options, selected) =>
    `<label>${label}<select data-notice-pick="${key}">${Object.entries(options)
      .map(([id, text]) => `<option value="${id}" ${id === selected ? 'selected' : ''}>${text}</option>`)
      .join('')}</select></label>`;

  const channels = { delivery: '交付协作群', review: '项目评审群' };
  const scenarios = { ok: '正常接收', denied: '群机器人拒收', timeout: '连接超时' };
  function deliver(event, target) {
    const { history, scenario } = db.settings.group;
    history.unshift({ event, target, scenario, at: stamp() });
    history.splice(5);
  }

  function sync() {
    const group = (db.settings.group ??= {
      target: 'delivery',
      scenario: 'ok',
      history: [],
      states: null,
    });
    const states = {};
    for (const d of db.list) {
      const before = group.states?.[d.id];
      const now = {
        rounds: d.rounds.length,
        returned: last(d.rounds)?.result?.pass === false,
        proposals: d.changes.length,
        impact: ['待业务确认', '待决策'].includes(last(d.changes)?.status),
        assessment: last(d.changes)?.assessed,
        status: last(d.changes)?.status,
        transfer: d.transfer?.to,
      };
      states[d.id] = now;
      // 管理员只看投递类型，不携带业务标题、说明、内部任务或附件。
      if (!db.settings.notify || !group.states) continue;
      if (!before) deliver('新建需求', group.target);
      else if (now.rounds > before.rounds) deliver('提交验收', group.target);
      else if (now.returned && !before.returned) deliver('退回修改', group.target);
      else if (now.proposals > before.proposals) deliver('提出变更', group.target);
      else if (now.impact && (!before.impact || now.assessment !== before.assessment))
        deliver('变更评估', group.target);
      else if (d.mode && now.transfer && now.transfer !== before.transfer) deliver('开发交接', group.target);
      else if (d.mode && now.status !== before.status && now.status === '待决策')
        deliver('提交业务意见', group.target);
      else if (d.mode && now.status !== before.status && !waiting(d)) deliver('变更已处理', group.target);
    }
    group.states = states;
  }
  function result(item) {
    if (!item) return '<p>尚未测试这个群。可先测试收发，再开启流程通知。</p>';
    const timeout = item.scenario === 'timeout';
    const uncertain = timeout && db.coop && !item.checked;
    const success = item.scenario === 'ok';
    const detail = item.checked
      ? '已核对接收群，确认未送达。'
      : timeout
        ? '连接超时，请检查网络。'
        : success
          ? '群机器人已确认接收。'
          : '群机器人拒收，请核对群权限。';
    return `<div class="nt-result">
      <div class="nt-row"><b>${esc(item.event)} · ${channels[item.target]}</b><time>${esc(item.at)}</time></div>
      <div class="nt-path">
        ${tag('配置已保存', 'blue')}${icon('next', 14)}
        ${tag(uncertain ? '连接超时' : timeout ? '未连通' : '已连通', timeout ? 'red' : 'green')}${icon('next', 14)}
        ${tag(uncertain ? '结果未知' : success ? '模拟已送达' : '未送达', success ? 'green' : 'red')}
      </div>
      <p>${uncertain ? '未收到回执。请核对接收群，确认未送达后再重试。不会自动重发。' : detail + (success ? '' : '将模拟结果改为「正常接收」后重试。')}</p>
      ${success ? '' : uncertain ? action('check', '已核对，确认未送达', 'outline') : action('retry', '重试投递', 'soft')}
    </div>`;
  }
  function view() {
    const { notify, group } = db.settings;
    const latest = group.history.find((it) => it.target === group.target);
    return `<div class="titlebar"><h1>运维设置</h1></div>
    <div class="nt-settings">
      <section>
        <div class="nt-row"><h2>${icon('message')}流程通知</h2>
          ${btn('notify', notify ? '关闭通知' : '开启通知', notify ? 'outline' : 'primary')}</div>
        <p>${notify ? '通知已开启' : '通知已关闭，开启后生效'} · ${db.coop ? '新建需求、交接、交付和变更时通知所选群。关闭群通知不影响个人待办。' : '新建需求、提交验收、退回修改、提出变更和完成变更评估时通知所选群。'}</p>
        <div class="nt-form">
          ${pick('target', '接收群', channels, group.target)}
          ${pick('scenario', '模拟下一次投递结果', scenarios, group.scenario)}
          ${action('test', '发送测试', 'soft')}
        </div>
        <small>配置自动保存，仅在当前标签页模拟，不发送真实消息。</small>
        <div role="status">${result(latest)}</div>
        ${
          group.history.length
            ? `<h3>最近投递</h3>${group.history
                .map(
                  (it) =>
                    `<div class="nt-line"><span>${esc(it.event)} · ${channels[it.target]}</span>
          <time>${esc(it.at)}</time>${tag(it.checked ? '已核对未送达' : it.scenario === 'ok' ? '已送达' : scenarios[it.scenario], it.scenario === 'ok' ? 'green' : 'red')}</div>`
                )
                .join('')}`
            : ''
        }
      </section>
      <section>
        <h2>${icon('layers')}数据与备份</h2>
        <dl>
          ${value('数据库', 'PostgreSQL 16')}
          ${value('附件', '跟随单据权限')}
          ${value('备份与恢复', '由集群运维人员管理')}
        </dl>
        <p>恢复时请向运维人员提供项目、单号和目标时间。原型不连接数据库。</p>
      </section>
    </div>`;
  }

  const permissions = { prompt: '待授权', granted: '允许', denied: '拒绝', unavailable: '浏览器不支持' };
  const hints = {
    prompt: '请先选择模拟权限，允许后可开启提醒。',
    granted: '仅在当前页面使用期间模拟提醒，不访问系统通知权限。',
    denied: '权限已拒绝。改为「允许」后，再开启提醒。',
    unavailable: '此浏览器不支持桌面通知。仍可在这里查看待办。',
  };
  const desktop = () =>
    ((db.settings.desktop ??= {})[actor] ??= {
      permission: 'prompt',
      enabled: false,
      read: {},
    });
  const enabledHere = (pref) => pref.enabled && pref.permission === 'granted';
  // 按最近一次进入队列或指定开发的时间计时。评论等无关操作不延后提醒。
  function overdue(d) {
    if (!d.mode || d.stage !== 0 || d.exception || d.recovery || d.transfer || nextJob(d) === 'biz')
      return '';
    const start =
      d.logs.findLast((e) =>
        [
          '提交需求',
          '放回队列',
          '无法承接',
          '指派开发',
          '改派开发',
          '恢复办理',
          '工作交接',
          '确认接手',
        ].includes(e.label)
      ) || d.logs[0];
    if (!start?.at) return '';
    const elapsed = Date.now() - Date.parse(start.at.replace(' ', 'T'));
    const limit = d.hours || 24;
    if (!(elapsed >= limit * 3600000)) return '';
    const action = Modes.queue(d) ? '认领' : d.owner ? '接单' : '派单';
    return '超过 ' + limit + ' 小时未' + action;
  }

  function followUps(d, read, late) {
    const entries = [];
    const add = (name, label, identity) => {
      const key = [d.id, name, identity].join('/');
      entries.push({ d, label, key, unread: !read.has(key), follow: name });
    };
    if (late && isBusiness(d))
      add('late', late + ' · ' + Modes.handoff(d), [d.owner, d.assignmentVersion || 0, late]);
    const pending = d.changes.filter((c) => c.status === '放到下期' && !c.nextId);
    if (pending.length && Planning.canConvert(d))
      add(
        'later',
        '下期待转单 · ' + pending.length + ' 项',
        pending.map((c) => d.changes.indexOf(c))
      );
    const lastTransfer = d.logs.findLast((e) => ['发起开发交接', '系统关闭交接'].includes(e.label));
    if (lastTransfer?.label === '系统关闭交接' && lastTransfer.who === actor && !closed(d))
      add('expired', '交接已关闭 · ' + lastTransfer.text, d.logs.indexOf(lastTransfer));
    return entries;
  }

  // 比较具体的单号、轮次、流程动作和分到自己的任务，避免待办数量不变时漏提醒。
  function inbox() {
    const read = new Set(desktop().read[role]);
    const today = stamp().slice(0, 10);
    return db.list.filter(visible).flatMap((d) => {
      const late = overdue(d);
      const extra = d.mode ? followUps(d, read, late) : [];
      const near =
        !d.recovery &&
        (isBusiness(d) || isOwner(d)) &&
        StatusView.describe(d, today).flags.some((f) => f.key === 'near');
      // 已有待办时只标记该条，避免把同一张单重复计入跟进提醒。
      if (!todo(d)) {
        if (near) {
          const key = [d.id, 'near', d.due, today].join('/');
          extra.push({ d, label: '临近交付日', key, unread: !read.has(key), follow: 'near' });
        }
        return extra;
      }
      const tasks =
        !d.recovery && taskMine(d)
          ? openTasks(d)
              .filter((t) => t.owner === actor)
              .map((t) => t.id + '.' + (t.revision || 0))
          : [];
      // 同一任务重开、同一账号重新接手都属于新待办。无关的办理记录不改变已读状态。
      const transfers = d.logs.filter(
        (e) =>
          (role === 'biz' && e.label === '业务交接') ||
          ((isOwner(d) || tasks.length) && e.label === '工作交接') ||
          (tasks.length && e.label === '内部任务交接')
      ).length;
      const changeMine = waiting(d) && nextRole(d) === actor && nextJob(d) === role;
      const receive = d.transfer?.to === actor && role === 'dev';
      const work = d.mode ? Routing.myAction(d) : suggestions(d);
      const label = tasks.length ? '我的内部任务' + (changeMine || receive ? ' · ' + work : '') : work;
      const cycle = d.mode
        ? [
            d.assignmentVersion || 0,
            waiting(d)?.revisions?.length || 0,
            d.logs.filter((e) =>
              [
                '恢复办理',
                '发起开发交接',
                '指定接手人',
                '确认接手',
                '撤销交接',
                '拒绝接手',
                '系统关闭交接',
                '退回复评',
              ].includes(e.label)
            ).length,
            late,
          ]
        : [];
      const key = [
        d.id,
        d.stage,
        d.rounds.length,
        d.changes.length,
        d.supplements?.length || 0,
        isOwner(d) ? d.assignmentVersion || 0 : 0,
        transfers,
        label,
        ...tasks,
        ...cycle,
        ...(near ? ['near', d.due, today] : []),
      ].join('/');
      return [{ d, label, key, late, unread: !read.has(key) }, ...extra];
    });
  }

  const announced = new Map();
  function button() {
    const items = inbox();
    const id = actor + ':' + role;
    const previous = announced.get(id);
    const added = items.filter((it) => it.unread && !previous?.has(it.key));
    announced.set(id, new Set(items.map((it) => it.key)));
    if (previous && enabledHere(desktop()) && added.length && !document.hidden) {
      setTimeout(() => {
        if (
          actor + ':' + role === id &&
          enabledHere(desktop()) &&
          !document.hidden &&
          inbox().some((it) => it.key === added[0].key && it.unread)
        ) {
          toast(
            '模拟提醒 · 新增' +
              (added[0].follow ? '跟进' : '待办') +
              ' REQ-' +
              added[0].d.id +
              (added.length > 1 ? ' 等 ' + added.length + ' 条' : '')
          );
        }
      }, 0);
    }
    const dot = items.some((it) => it.unread) ? '<i></i>' : '';
    return `<button type="button" class="icon bell nt-bell" data-notice="inbox" aria-label="通知与待办" title="通知与待办">${icon('bell', 19)}${dot}</button>`;
  }
  function openInbox() {
    const pref = desktop();
    const active = enabledHere(pref);
    const items = inbox();
    const tasks = items.filter((it) => !it.follow),
      follow = items.filter((it) => it.follow);
    const riskText = (d) =>
      StatusView.describe(d)
        .flags.filter((f) => f.key !== 'stopped')
        .map((f) => `<span class="nt-flag ${f.tone}">${esc(f.label)}</span>`)
        .join('');
    const rows = (list) =>
      list
        .map(({ d, label, late, unread, follow }) =>
          action(
            (follow || 'open') + ':' + d.id,
            `<span><code>REQ-${d.id}</code> ${esc(label)}
        ${late ? tag(esc(late), 'red') : ''}${unread ? tag('新增', 'blue') : ''}<b>${esc(d.title)}</b>${
          d.mode ? `<small>${esc(db.projects[d.project])} · ${esc(Modes.label(d.mode))}</small>` : ''
        }<span class="nt-flags">${riskText(d)}</span></span>${StatusView.cell(d)}${icon('next')}`,
            'nt-item'
          )
        )
        .join('');
    const count = items.filter((it) => it.unread).length;
    pop(
      '通知与待办',
      `<div class="nt-inbox">
      <div class="nt-preference">
        <div class="nt-row"><b>桌面提醒 · 模拟</b>${tag(active ? '已开启' : '已关闭', active ? 'green' : 'grey')}</div>
        <div class="nt-row">
          ${pick('permission', '模拟浏览器权限', permissions, pref.permission)}
          <button type="button" class="soft" data-notice="toggle" ${pref.permission === 'granted' ? '' : 'disabled'}>${active ? '关闭提醒' : '开启提醒'}</button>
        </div>
        <p role="status">${hints[pref.permission]}</p>
      </div>
      <div class="nt-row"><h3>待我处理 · ${tasks.length}</h3>
        ${count ? action('read', '全部已读', 'quiet') : '<small>没有未读提醒</small>'}
      </div>
      ${rows(tasks) || '<p>当前没有待办。新分配的工作会显示在这里。</p>'}
      ${follow.length ? `<h3 class="nt-follow">跟进提醒 · ${follow.length}</h3>${rows(follow)}` : ''}
      ${btn('page:todo', '查看待办清单' + icon('arrow', 15), 'nt-all quiet')}
    </div>`
    );
  }
  function refreshInbox(focus) {
    save();
    $('.nt-bell').outerHTML = button();
    openInbox();
    dialog.querySelector(focus)?.focus();
  }
  document.addEventListener('change', (e) => {
    const key = e.target.dataset.noticePick;
    const value = e.target.value;
    if (key === 'permission' && role !== 'admin') {
      const pref = desktop();
      pref.permission = value;
      if (value !== 'granted') pref.enabled = false;
      refreshInbox('[data-notice-pick="permission"]');
    } else if (role === 'admin' && ['target', 'scenario'].includes(key)) {
      db.settings.group[key] = value;
      save();
      render();
      $(`[data-notice-pick="${key}"]`).focus();
    }
  });
  document.addEventListener('click', (e) => {
    const target = e.target.closest('[data-notice]');
    if (!target) return;
    const [cmd, id] = target.dataset.notice.split(':');
    if (role === 'admin') {
      if (!['test', 'retry', 'check'].includes(cmd)) return;
      const group = db.settings.group;
      const failed = group.history.find((it) => it.target === group.target);
      if (cmd === 'check') {
        if (!db.coop || failed?.scenario !== 'timeout') return;
        failed.checked = true;
      } else {
        if (
          cmd === 'retry' &&
          (!failed ||
            failed.scenario === 'ok' ||
            (db.coop && failed.scenario === 'timeout' && !failed.checked))
        )
          return;
        deliver(cmd === 'test' ? '测试消息' : failed.event, group.target);
      }
      save();
      render();
      $('[data-notice="test"]').focus();
      return;
    }
    if (cmd === 'inbox') return openInbox();
    const pref = desktop();
    if (cmd === 'toggle') {
      pref.enabled = pref.permission === 'granted' && !pref.enabled;
      refreshInbox('[data-notice="toggle"]');
    }
    if (['read', 'open', 'late', 'later', 'expired', 'near'].includes(cmd)) {
      const items = inbox();
      const selected = items.find((it) => String(it.d.id) === id && (it.follow || 'open') === cmd);
      if (cmd !== 'read' && !selected) return openInbox();
      pref.read[role] = items
        .filter((it) => cmd === 'read' || !it.unread || it === selected)
        .map((it) => it.key);
      if (selected) {
        save();
        route('#' + selected.d.id + (cmd === 'later' ? '/changes' : cmd === 'expired' ? '/log' : ''));
      } else refreshInbox('[data-do="page:todo"]');
    }
  });
  return { view, sync, button };
})();
