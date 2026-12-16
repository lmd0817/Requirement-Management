'use strict';

// 与旧版演练隔离。规则随需求固化，成员与授权始终取当前项目。
const Modes = (() => {
  const labels = { direct: '业务直派', pool: '团队认领', managed: '负责人统筹' };
  const label = (mode) => labels[mode] || '原有流程';
  const specs = {
    direct: ['users', '业务选定开发', '指定开发确认排期', '业务确认变更', '拒接后交业务重选'],
    pool: ['inbox', '接收团队认领', '认领人确认排期', '业务确认变更', '承诺前可放回队列'],
    managed: ['branch', '负责人派单', '负责人确认排期', '负责人决定变更', '拒接后由负责人改派'],
  };
  const examples = [
    ['抽检报告增加复核人', '复核报告需要人工比对经办人。', '报告详情和导出文件均显示复核人。'],
    ['异常订单增加到期提醒', '超时订单需要逐个排查。', '每日汇总临期订单并提醒订单经办人。'],
    ['缺货预警增加仓库维度', '不同仓库适用不同补货阈值。', '分仓维护阈值，低于阈值时通知采购。'],
  ];
  const day = (offset) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return d.toLocaleDateString('sv-SE');
  };
  function seed(data) {
    data.coop = true;
    data.accounts.chen.active = true;
    data.owners = [
      ['direct', '业务系统组', 'yue', '', ['yue', 'dev']],
      ['pool', '业务系统组', 'dev', '', ['dev', 'yue']],
      ['managed', '供应链组', 'yang', 'lead', ['yang', 'chen']],
    ].map(([mode, team, owner, manager, members]) => ({
      mode,
      team,
      owner,
      manager,
      members,
      version: 1,
      proxy: '',
      proxyUntil: '',
      hours: 24,
      transferHours: 24,
      history: [],
    }));
    data.list = [];
    const titles = [
      ['批次条码增加扫码追溯', '质检报告批量导出'],
      ['订单变更保留修改记录', '退货单增加审批进度'],
      ['到货单按供应商筛选', '采购单查询入库记录'],
    ];
    const goals = [
      ['扫码后可以查看批次来源及抽检记录。', '勾选多份报告后可一次导出，文件名包含批次号。'],
      ['每次修改记录操作者、时间和变更内容。', '退货单展示当前审批人及历史处理时间。'],
      ['支持按供应商简称查找到货单。', '输入采购单号即可关联查询全部入库记录。'],
    ];
    for (const [i, p] of data.owners.entries()) {
      for (const [j, stage] of [0, 3, 4].entries()) {
        const [title, desc, goal] = examples[i],
          who = p.owner;
        const d = example(
          2001 + i * 3 + j,
          j ? titles[i][j - 1] : title,
          i,
          stage,
          j ? '一线同事需要在多处查询，处理效率较低。' : desc,
          j ? goals[i][j - 1] : goal,
          j === 1 ? '高' : '普通',
          day(j === 1 ? 2 : 5)
        );
        Object.assign(d, {
          author: 'biz',
          owner: stage || !i ? who : '',
          preferred: i === 2 ? 'chen' : '',
          mode: p.mode,
          policyVersion: p.version,
          hours: p.hours,
          transferHours: p.transferHours,
          tasks: [],
          files: [],
        });
        const at = stamp();
        d.logs = [
          {
            who: 'biz',
            label: '提交需求',
            text:
              label(p.mode) +
              ' · ' +
              (i === 0 ? '指定程悦' : i === 1 ? '提交至业务系统组' : '等待林知夏派单'),
            at,
          },
        ];
        if (stage) {
          if (i === 2) d.logs.push({ who: 'lead', label: '指派开发', text: '由杨帆负责交付', at });
          d.reviewed = true;
          d.scope = true;
          d.logs.push(
            { who, label: '接单评估', at },
            { who, label: '完成评估', text: d.standard, at },
            { who: i === 2 ? 'lead' : who, label: '确认排期', text: d.due + ' · ' + d.standard, at },
            { who, label: '开始开发', at }
          );
          if (stage === 4) {
            Object.assign(d.rounds[0], {
              who,
              at,
              due: d.due,
              standard: d.standard,
              text: '已按约定完成。' + d.standard + '请使用业务样本核对。',
            });
            d.logs.push({ who, label: '提交第 1 轮交付', text: d.rounds[0].text, at });
          }
        }
        data.list.push(d);
      }
    }
    return data;
  }

  function manager(d) {
    const p = db.owners[d.project];
    if (!p) return '';
    return enabled(p.proxy, 'lead') && p.proxyUntil >= day(0)
      ? p.proxy
      : enabled(p.manager, 'lead')
        ? p.manager
        : '';
  }
  function mayReceive(d, uid) {
    const p = db.owners[d.project];
    return Boolean(p && p.members?.includes(uid) && enabled(uid, 'dev') && uid !== business(d));
  }
  function candidates(d) {
    return (db.owners[d.project]?.members || [])
      .filter((id) => mayReceive(d, id))
      .map((id) => db.accounts[id]);
  }
  const queue = (d) => d.mode === 'pool' && !d.owner && d.stage === 0 && !d.exception;
  function handoff(d) {
    if (closed(d)) return stateTitle(d);
    if (d.recovery && !d.transfer) return '管理员';
    if (queue(d)) return db.owners[d.project].team;
    return db.accounts[nextRole(d)]?.name || '待恢复办理人';
  }
  function bind(row, id) {
    const p = db.owners[row.project];
    row.mode = p.mode;
    row.policyVersion = p.version;
    row.hours = p.hours || 24;
    row.transferHours = p.transferHours || 24;
    row.owner = p.mode === 'direct' ? id : '';
    row.preferred = p.mode === 'direct' ? '' : id || '';
    return row;
  }
  function destination(d) {
    const p = db.owners[d.project];
    if (d.mode === 'managed' && !d.owner)
      return '由' + (db.accounts[manager(d)]?.name || '项目负责人') + '安排开发人员';
    if (d.mode === 'pool' && !d.owner) return '由' + p.team + '候选成员认领';
    return '等待' + (db.accounts[d.owner]?.name || '指定开发人员') + '接单';
  }
  function validate(x, authorId) {
    const i = Number(x.project);
    const p = db.owners[i];
    const d = { project: i, author: authorId };
    if (!p || !labels[p.mode] || String(p.version) !== x.policyVersion)
      return '项目设置已更新，请重新选择项目并确认接收人。';
    if (p.mode === 'managed' && !manager(d)) return '没有有效的项目负责人，请先在项目管理中修复。';
    if (!candidates(d).length) return '项目暂无可接单的开发人员，请先检查项目成员。';
    if ((p.mode === 'direct' || x.recipient) && !mayReceive(d, x.recipient))
      return '请重新选择可承接此需求的开发人员。';
    return '';
  }
  function request(i, withSample = false) {
    if (role !== 'biz' || !enabled(actor, 'biz')) return toast('请换到业务身份再创建需求。');
    if (!db.owners[i]) i = 0;
    const [title, desc, goal] = withSample ? examples[i % 3] : ['', '', ''];
    pop(
      '新建需求',
      `<div class="fields"><label>所属项目<select name="project" required>${options(db.projects, i)}</select></label>
      ${select('priority', '优先级', ['普通', '高', '低'])}</div>
      <div data-receivers class="md-receivers"></div>` +
        field('title', '需求标题', 'text', title, true, '用一句话说明要解决的问题') +
        field('desc', '业务问题', 'area', desc) +
        field('goal', '期望结果', 'text', goal, false) +
        field('wanted', '期望使用日', 'date', withSample ? day(5) : '', false) +
        Evidence.picker(),
      'new',
      '提交需求'
    );
    const form = dialog.querySelector('form');
    const picker = form.elements.project;
    function receivers() {
      const pid = Number(picker.value),
        p = db.owners[pid],
        d = { project: pid, author: actor, mode: p.mode };
      const direct = p.mode === 'direct';
      const people = candidates(d);
      const selected = direct ? (people.length === 1 ? people[0].id : p.owner) : '';
      const ready = people.length && (p.mode !== 'managed' || manager(d));
      const area = form.querySelector('[data-receivers]');
      area.innerHTML = `<input type="hidden" name="policyVersion" value="${p.version}">
        <div>${tag(label(p.mode), 'blue')}<small>${esc(p.team)} · ${people.length} 人可承接</small></div>
        <label>${direct ? '指定开发人员' : '期望对接人（选填，仅供参考）'}<select name="recipient" ${direct ? 'required' : ''}>
        <option value="">${direct ? '请选择开发人员' : '不指定意向'}</option>${people.map((u) => `<option value="${esc(u.id)}" ${selected === u.id ? 'selected' : ''}>${esc(u.name)} · 在办 ${db.list.filter((x) => x.owner === u.id && !closed(x)).length} 项</option>`).join('')}</select></label>
        <small data-destination aria-live="polite"></small>`;
      const update = () => {
        d.owner = direct ? form.elements.recipient.value : '';
        area.querySelector('[data-destination]').textContent = ready
          ? direct && !d.owner
            ? '选择一位开发人员后提交，该需求不会进入公共队列。'
            : destination(d) +
              '。' +
              (p.mode === 'managed'
                ? '项目负责人确认排期。'
                : direct
                  ? '其他人不能认领。'
                  : '认领成功后确定开发人员。')
          : '缺少合格接收人，请先检查项目成员或项目负责人。';
      };
      form.elements.recipient.addEventListener('change', update);
      form.querySelector('.primary').disabled = !ready;
      update();
    }
    picker.addEventListener('change', receivers);
    receivers();
  }

  function guide() {
    const visibleRows = db.list.filter((d) => role !== 'admin' && visible(d));
    const projects = db.owners
      .map((p, i) => {
        const [image, assign, plan, change, refuse] = specs[p.mode];
        const people = candidates({ project: i, author: role === 'biz' ? actor : 'biz' });
        const list = visibleRows.filter((d) => d.project === i);
        const lead = manager({ project: i });
        const target =
          p.mode === 'managed'
            ? nameOf(lead)
            : p.mode === 'pool'
              ? esc(p.team)
              : people.map((u) => esc(u.name)).join('、');
        const sample = list.find((d) => d.mode === p.mode && !closed(d));
        return `<section class="md-project md-${p.mode}">
       <div class="md-h"><span>${icon(image, 21)}</span><div><h2>${label(p.mode)}</h2><small>${esc(db.projects[i])} · 规则 V${p.version}</small></div></div>
       <dl><dt>${assign}</dt><dd>${target || '尚未配置'}</dd></dl>
       <ul><li>${plan}</li><li>${change}</li><li>${refuse}</li></ul>
       <div>${btn('demoNew:' + i, icon('plus', 16) + '用示例新建', 'primary')}
       ${sample ? btn('demoResume:' + sample.id, '继续 REQ-' + sample.id + icon('next', 14), 'quiet') : ''}</div>
       </section>`;
      })
      .join('');
    const recent = visibleRows
      .slice(0, 12)
      .map(
        (d) => `<button class="md-row" type="button" data-do="demoResume:${d.id}">
     <span><strong>${esc(d.title)}</strong><small>REQ-${d.id}　${esc(db.projects[d.project])} · ${label(d.mode)} V${d.policyVersion}</small>${StatusView.markers(d)}</span>
     ${StatusView.cell(d)}
     <span>${esc(handoff(d))}<small>${closed(d) ? '已结束' : suggestions(d)}</small></span>${icon('next', 16)}</button>`
      )
      .join('');
    return `<div class="md-guide">
      <div class="md-heading"><div><h1>协作体验</h1><p>选一个项目提交需求，再按详情中的提示切换到下一位办理人。</p></div>
       ${btn('page:projects', icon('gear', 16) + '管理项目规则', 'outline')}</div>
      <div class="md-grid">${projects}</div>
      <div class="md-foot">${icon('layers', 16)}<span>示例新建使用${role === 'biz' ? nameOf(actor) : '业务账号'}提交。重置只影响本演练，规则变更默认仅对新单生效。</span></div>
      <section class="md-recent"><div class="section-head"><h2>${role === 'admin' ? '管理入口' : '继续办理'}</h2>
      ${role === 'admin' ? btn('page:users', '用户管理' + icon('next', 14), 'quiet') : btn('page:board', '打开交付看板' + icon('next', 14), 'quiet')}</div>
      ${role === 'admin' ? '<p>管理员可以维护项目、成员与交接。切换业务或开发身份后查看单据。</p>' : recent || empty('当前身份没有可见的需求')}</section>
      <a href="?review=5#guide" class="md-link">返回原有流程体验</a>
    </div>`;
  }
  function start(i) {
    if (role !== 'biz') {
      const u = enabled('biz', 'biz') ? 'biz' : eligible('biz')[0]?.id;
      if (!u || !switchActor(u, 'biz')) return toast('请先在用户管理中启用业务账号。');
      render();
    }
    request(i, true);
  }
  function facts(d) {
    const p = db.owners[d.project],
      lead = manager(d);
    const owner = d.stage === 0 && d.owner ? '指定开发' : '开发跟进';
    return (
      value('协作规则', label(d.mode) + ' V' + d.policyVersion) +
      (d.preferred ? value('期望对接人', person(d.preferred)) : '') +
      value(
        owner,
        d.owner
          ? person(d.owner)
          : closed(d)
            ? '未接单'
            : queue(d)
              ? '待团队认领'
              : d.mode === 'direct'
                ? '待重新指定'
                : '待负责人指派'
      ) +
      value('接收团队', esc(p.team)) +
      (d.mode === 'managed' ? value(lead === p.manager ? '项目负责人' : '当前代理人', person(lead)) : '')
    );
  }
  return {
    label,
    seed,
    facts,
    manager,
    mayReceive,
    candidates,
    bind,
    queue,
    handoff,
    validate,
    destination,
    request,
    guide,
    start,
  };
})();
