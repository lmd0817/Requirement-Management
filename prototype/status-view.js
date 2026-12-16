'use strict';

// 只负责显示。所有筛选、跳转和业务动作仍使用稳定的阶段编号或原始状态。
const StatusView = (() => {
  const fixed = ['已完成', '未采纳', '已撤销', '已取消'];
  const reserved = new Set([
    ...WorkStatus.states,
    ...WorkStatus.phases.map((p) => p.title),
    '全部状态',
    '全部阶段',
    '全部办理状态',
    '变更待评估',
    '变更待决策',
    '变更待业务确认',
    '办理人已停用',
    '交接中',
  ]);
  // 表单与读取已有配置采用相同校验，避免把普通办理动作标成风险或结论。
  function aliasError(name, text) {
    if (!text || text === name) return '';
    if (fixed.includes(name) || reserved.has(text)) return '该名称已用于其他阶段、状态或风险。';
    if (typeof text !== 'string' || !/^[\u3400-\u9fff]{1,6}$/.test(text))
      return name + '的别名限 1 至 6 个汉字。';
    if (
      /通过|过审|批准|同意|驳回|拒绝|否决|审批结论|采纳|取消|撤销|完成|终止|结案|结束|关闭|作废|归档|验收合格|验收失败|验收成功|验收退回|已验收|变更重交|逾期|到期|延期|停用|无人办理/.test(
        text
      )
    )
      return '别名不能使用风险提示、审批或终止结论。';
    return '';
  }
  function label(name) {
    const alias = db.statusPrefs?.aliases?.[name];
    return alias && !aliasError(name, alias) ? alias : name;
  }
  function phase(index) {
    const item = WorkStatus.phases[index];
    const config = db.statusPrefs?.phases?.[index];
    if (!config) return item;
    return {
      title: item.title,
      tone: WorkStatus.phases.some((p) => p.tone === config.tone) ? config.tone : item.tone,
      icon: WorkStatus.phases.some((p) => p.icon === config.icon) ? config.icon : item.icon,
    };
  }
  function describe(d, today) {
    const days = db.statusPrefs?.nearDays;
    return WorkStatus.describe(d, {
      today,
      nearDays: Number.isInteger(days) && days > 0 && days <= 30 ? days : 0,
    });
  }
  const detailIcons = { 待接单: 'hand', 待认领: 'users', 待派单: 'branch', 待重新指定: 'switch' };
  function cell(d, compact = false) {
    const info = describe(d);
    const item = phase(info.phase);
    const tone = info.stopped ? 'slate' : item.tone;
    const title = info.stopped ? label(info.state) : item.title;
    const detail = label(info.state);
    const glyph = detailIcons[info.state];
    const second =
      detail === title ? '' : `<span class="ws-detail">${glyph ? icon(glyph, 13) : ''}${esc(detail)}</span>`;
    if (compact) return second;
    return `<span class="bd-state ws-${tone}"><span class="ws-phase">${icon(info.stopped ? 'doc' : item.icon, 15)}${esc(title)}</span>${second}</span>`;
  }
  function flags(d) {
    return describe(d)
      .flags.filter((f) => f.key !== 'stopped')
      .map((f) => tag(esc(f.label), f.tone))
      .join('');
  }
  function heading(d) {
    const info = describe(d),
      item = phase(d.stage),
      name = label(info.state);
    if (!info.stopped && name === item.title)
      return tag(icon(item.icon, 15) + esc(name), 'ws-tag ws-' + item.tone);
    const title = info.stopped
      ? ''
      : `<span class="ws-phase ws-${item.tone}">${icon(item.icon, 16)}${esc(item.title)}</span>`;
    const color = info.stopped
      ? 'grey'
      : info.state === '已退回' || info.state === '待恢复办理人'
        ? 'red'
        : d.exception === 'defer'
          ? 'grey'
          : d.exception === 'ask'
            ? 'amber'
            : 'ws-tag ws-' + item.tone;
    return title + tag(esc(name), color);
  }
  function markers(d) {
    const chips = flags(d);
    return chips ? `<span class="ws-markers">${chips}</span>` : '';
  }
  function progress(d) {
    const info = describe(d);
    const latest = (regex) => d.logs.findLast((log) => regex.test(log.label));
    const history = [
      d.logs[0],
      latest(/接单评估|认领需求/),
      latest(/确认排期/),
      latest(/开始开发/),
      last(d.rounds),
      last(d.rounds)?.result,
    ];
    return WorkStatus.phases
      .slice(0, info.stopped ? d.stage + 1 : 6)
      .map((_, i) => {
        const item = phase(i);
        const past = i < d.stage || (i === d.stage && info.ended && !info.stopped);
        const current = i === d.stage && !past;
        const detail = past
          ? history[i]?.at
            ? format(history[i].at)
            : '已办理'
          : current
            ? label(info.state)
            : '';
        const status = current && (info.stopped ? 'stop' : 'now');
        return `<div class="step ws-${item.tone} ${past ? 'done' : status || ''}" ${current ? 'aria-current="step"' : ''}><i>${past ? icon('check', 12) : info.stopped && current ? icon('x', 12) : ''}</i>${esc(item.title)}<small>${esc(detail === item.title ? '进行中' : detail)}</small></div>`;
      })
      .join('');
  }
  function distribution(list) {
    const counts = WorkStatus.phases.map(() => 0);
    let stopped = 0;
    for (const row of list) {
      if (describe(row).stopped) stopped++;
      else counts[row.stage]++;
    }
    return `<section class="ws-distribution"><div class="section-head"><h2>当前阶段分布</h2><small>共 ${list.length} 条 · 其中 ${stopped} 条已终止</small></div>
    <div>${counts
      .map((count, i) => {
        const item = phase(i);
        return `<div><span class="ws-phase ws-${item.tone}">${icon(item.icon, 15)}${item.title}</span><b>${count}</b></div>`;
      })
      .join('')}</div></section>`;
  }
  return { aliasError, fixed, phase, describe, cell, flags, label, heading, markers, progress, distribution };
})();
