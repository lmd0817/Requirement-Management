'use strict';

// 只读投影。单据仍由既有流程写入 stage、交接、变更和验收记录。
const WorkStatus = (() => {
  const phases = [
    { title: '待接收', tone: 'slate', icon: 'inbox' },
    { title: '需求评估', tone: 'blue', icon: 'doc' },
    { title: '待开发', tone: 'teal', icon: 'calendar' },
    { title: '开发中', tone: 'purple', icon: 'box' },
    { title: '业务验收', tone: 'orange', icon: 'hand' },
    { title: '已完成', tone: 'green', icon: 'done' },
  ];
  const states = [
    '待派单',
    '待认领',
    '待接单',
    '待重新指定',
    '评估中',
    '待业务确认',
    '待排期',
    '已排期',
    '开发中',
    '待验收',
    '已完成',
    '已退回',
    '待补充',
    '暂缓',
    '待接手',
    '待恢复办理人',
    '未采纳',
    '已撤销',
    '已取消',
  ];
  const terminal = (d) =>
    d.cancelled ? (d.stage >= 2 ? '已取消' : '已撤销') : d.exception === 'reject' ? '未采纳' : '';
  const pendingChange = (d) => d.changes?.find((c) => ['待评估', '待业务确认', '待决策'].includes(c.status));
  const needsRework = (d) => d.stage === 3 && !!d.rounds?.at(-1)?.result?.changed;
  const returnedRound = (d) => d.stage === 3 && !needsRework(d) && d.rounds?.at(-1)?.result?.pass === false;
  function normal(d) {
    if (d.stage === 0) {
      if (!d.mode) return '待接单';
      if (d.mode === 'pool') return '待认领';
      if (d.owner) return '待接单';
      return d.mode === 'managed' ? '待派单' : '待重新指定';
    }
    if (d.stage === 1) {
      if (!d.reviewed || (d.mode && !d.proposal)) return '评估中';
      return d.proposal?.confirmed === false ? '待业务确认' : '待排期';
    }
    return ['已排期', '开发中', '待验收', '已完成'][d.stage - 2];
  }
  function stateOf(d) {
    const stop = terminal(d);
    if (stop) return stop;
    if (d.stage === 5) return '已完成';
    if (d.recovery) return d.transfer ? '待接手' : '待恢复办理人';
    if (d.exception === 'ask') return '待补充';
    if (d.exception === 'defer') return '暂缓';
    if (d.transfer) return '待接手';
    if (returnedRound(d)) return '已退回';
    return normal(d);
  }
  const days = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);
  function describe(d, { today = new Date().toLocaleDateString('sv-SE'), nearDays = 0 } = {}) {
    const phase = d.stage;
    const stop = terminal(d);
    const ended = !!stop || phase === 5;
    const state = stateOf(d);
    const flags = [];
    const add = (key, label, tone) => flags.push({ key, label, tone });
    if (stop) add('stopped', stop, 'grey');
    if (!ended) {
      if (d.recovery && !d.transfer) add('blocked', '办理人已停用', 'red');
      if (d.due && d.due < today) add('overdue', '逾期 ' + days(today, d.due) + ' 天', 'red');
      else if (d.due && d.forecast > d.due)
        add('forecast', '预计延期 · 晚 ' + days(d.forecast, d.due) + ' 天', 'red');
      else if (d.due && nearDays > 0 && days(d.due, today) <= nearDays)
        add('near', d.due === today ? '今天到期' : '距到期 ' + days(d.due, today) + ' 天', 'amber');
      if (needsRework(d)) add('rework', '变更重交', 'amber');
      else if (returnedRound(d)) add('returned', '验收退回', 'red');
      if (d.transfer) add('transfer', '交接中', 'blue');
      if (d.exception === 'ask') add('ask', '待补充', 'amber');
      if (d.exception === 'defer') add('defer', '暂缓', 'grey');
      const change = pendingChange(d);
      if (change) add('change', '变更' + change.status, 'amber');
    }
    return {
      phase,
      title: stop || phases[phase].title,
      state,
      normal: normal(d),
      ended,
      stopped: !!stop,
      flags,
    };
  }
  return { phases, states, stateOf, describe, pendingChange, returnedRound };
})();
