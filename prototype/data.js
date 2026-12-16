'use strict';

// 独立演练数据。交付内容与验收决定分开保存，一轮只对应一次交付。
const jobTitles = { biz: '业务提交人', dev: '交付负责人', lead: '项目负责人', admin: '系统管理员' };
const accounts = [
  ['admin', '周远', 'admin', '信息技术部', ['admin'], 1],
  ['biz', '张三', 'zhangsan', '质量管理部', ['biz'], 2],
  ['dev', '库帕思', 'kupasi', '业务系统组', ['dev'], 1],
  ['yue', '程悦', 'chengyue', '业务系统组', ['dev'], 2],
  ['lead', '林知夏', 'linzhixia', '业务系统组', ['lead', 'dev'], 1],
  ['yang', '杨帆', 'yangfan', '供应链组', ['dev', 'lead'], 0],
  ['xu', '徐可', 'xuke', '质量管理部', ['biz'], 0],
  ['chen', '陈亮', 'chenliang', '供应链组', ['dev'], 0],
];

// 兼容上一版原型保存在当前标签页的模拟数据和已添加成员。
function prepareWorkspace(data) {
  if (data.accounts) {
    for (const d of data.list) d.tasks ||= [];
    return data;
  }
  data.accounts = {};
  const add = (id, name, username, team, roles, sessions, active = true, mustChange = false) => {
    const created = '2026-12-01';
    data.accounts[id] = {
      id,
      name,
      username,
      team,
      roles,
      sessions,
      active,
      mustChange,
      created,
      history: [
        ...(!active ? [{ at: '2026-12-11 09:20', text: '已停用账号' }] : []),
        { at: created + ' 09:00', text: '创建账号 · ' + roles.map((k) => jobTitles[k]).join('、') },
      ],
    };
  };
  for (const row of accounts) add(...row, row[0] !== 'chen', row[0] === 'xu');
  (data.members || []).forEach((m, i) =>
    add(
      'old' + i,
      m.name,
      'member' + (i + 1),
      m.team,
      [Object.keys(jobTitles).find((k) => jobTitles[k] === m.title) || 'biz'],
      0,
      !m.disabled,
      true
    )
  );
  delete data.members;
  data.owners = data.projects.map(() => ({ manager: 'lead', owner: 'dev', team: '业务系统组' }));
  for (const d of data.list) {
    d.author = 'biz';
    d.owner = d.stage === 0 ? '' : 'dev';
  }
  // 扩充评审样本，保留已改动的单据及编号。
  const samples = [
    example(
      1013,
      '批次标签扫码追溯',
      0,
      3,
      '现场需要核对批次来源。',
      '扫码后可追溯原单与质检记录。',
      '高',
      '2026-12-13'
    ),
    example(
      1012,
      '缺货预警增加仓库维度',
      2,
      3,
      '不同仓库适用不同补货阈值。',
      '分仓维护阈值，低于阈值通知采购。',
      '高',
      '2026-12-17'
    ),
    example(
      1011,
      '订单变更保留修改记录',
      1,
      1,
      '客户需要核实前后两次修改内容。',
      '展示变更人、时间和每次修改的字段。',
      '普通',
      '2026-12-19'
    ),
    example(
      1010,
      '抽检计划按班次分组',
      0,
      2,
      '同一日期不同班次的记录混在一起。',
      '可按早中晚班分别查看。',
      '高',
      '2026-12-16'
    ),
    example(
      1009,
      '入库单支持按采购单查询',
      2,
      5,
      '无法通过采购单号快速定位入库记录。',
      '输入采购单号直接显示对应入库单。',
      '普通',
      '2026-12-16'
    ),
  ];
  samples[0].forecast = '2026-12-16';
  samples[1].forecast = '2026-12-20';
  samples[2].reviewed = true;
  samples[2].standard = samples[2].goal;
  samples[2].logs.push({ at: '2026-12-12 16:30', who: 'dev', label: '完成评估', text: '建议纳入本期。' });
  for (const d of samples) {
    if (data.list.some((item) => item.id === d.id)) continue;
    d.author = 'biz';
    d.owner = { 1013: 'yue', 1012: 'yang', 1010: 'yue' }[d.id] || 'dev';
    for (const log of d.logs) if (log.who === 'dev') log.who = d.owner;
    if (d.forecast)
      d.logs.push({
        who: d.owner,
        at: '2026-12-12 14:00',
        label: '更新进展',
        text: '开发预计 ' + d.forecast + ' 交付',
      });
    data.list.unshift(d);
  }
  for (const d of data.list) {
    d.tasks = [];
    for (const r of d.rounds) {
      r.standard = d.standard;
      r.due = d.due;
    }
  }
  return data;
}
const projects = ['质检工具', '订单中心', '供应链平台'];
const STAGES = ['已提交', '评估中', '已排期', '开发中', '待验收', '已完成'];
const STAGE_ACTIONS = ['提交需求', '接单评估', '确认排期', '开始开发', '提交验收', '验收通过'];
const ACTORS = ['biz', 'dev', 'lead', 'dev', 'dev', 'biz'];
const times = ['12-08 10:15', '12-08 14:20', '12-09 10:30', '12-10 09:20', '12-14 16:42', '12-15 10:36'];

function example(id, title, project, stage, desc, goal, priority = '普通', due = '2026-12-18') {
  const date = (i) => '2026-' + times[i];
  const logs = STAGE_ACTIONS.slice(0, stage + 1).map((label, i) => ({ label, at: date(i), who: ACTORS[i] }));
  return {
    id,
    title,
    project,
    stage,
    desc,
    goal,
    priority,
    wanted: due,
    due: stage >= 2 ? due : '',
    standard: stage >= 2 ? goal : '',
    logs,
    rounds:
      stage < 4
        ? []
        : [
            {
              who: 'dev',
              at: date(4),
              text: '已完成调整，可在测试环境核对。',
              result: stage === 5 ? { pass: true, who: 'biz', at: date(5), text: '核对通过。' } : null,
            },
          ],
    comments: [],
    changes: [],
  };
}

function initialData() {
  const focus = example(
    1004,
    '质检工具优化',
    0,
    5,
    '质检员每天需要在多个批次间切换。当前筛选项分散在不同页面，返回列表后还需重新选择。',
    '保留上次的筛选条件，减少重复操作。',
    '高'
  );
  focus.standard = '可按批次、状态组合筛选，返回列表后保留筛选条件。重置后显示全部记录。';
  focus.rounds[0].text = '已将批次和状态筛选合并到列表顶部，增加一键重置，并保留上次的筛选条件。';
  focus.rounds[0].file = '质检工具 · 验收清单';
  focus.rounds[0].result.text = '已在质检工作台逐项核对，组合筛选、返回保留和重置均符合约定。';
  focus.rounds.unshift({
    who: 'dev',
    at: '2026-12-11 16:10',
    text: '已完成组合筛选与重置功能，请在质检列表试用。',
    result: {
      pass: false,
      who: 'biz',
      at: '2026-12-12 09:32',
      text: '从详情返回列表时筛选状态会丢失，请保留之前选中的批次和状态。',
    },
  });
  focus.logs.splice(
    4,
    0,
    { label: '提交第 1 轮交付', who: 'dev', at: focus.rounds[0].at },
    { label: '验收未通过，退回开发', who: 'biz', at: focus.rounds[0].result.at, text: focus.rounds[0].result.text }
  );
  focus.logs[6].label = '提交第 2 轮交付';
  focus.comments = [
    { who: 'biz', at: '2026-12-09 11:10', text: '重置时批次和状态都要清空，方便交接班后快速开始。' },
    { who: 'dev', at: '2026-12-09 11:26', text: '收到，重置会恢复全部记录，一起放入本次验收清单。' },
  ];

  const pending = example(
    1008,
    '质检报告批量导出',
    0,
    4,
    '月底汇总需要逐条下载报告，人工合并耗时较长。',
    '勾选多份报告后可一次导出，文件名包含批次号。',
    '高',
    '2026-12-16'
  );
  pending.rounds[0].text = '列表已支持多选。勾选报告后点击“批量导出”，压缩包内按批次号命名。';
  const returned = example(
    1006,
    '异常订单自动提醒',
    1,
    3,
    '异常订单需要专人定时刷新。',
    '超过 30 分钟未处理的订单自动提醒一次。'
  );
  returned.rounds.push({
    who: 'dev',
    at: '2026-12-14 11:15',
    text: '已为超时订单增加站内提醒。',
    result: {
      pass: false,
      who: 'biz',
      at: '2026-12-14 14:20',
      text: '同一笔订单收到了两次提醒，请处理重复发送的问题。',
    },
  });
  returned.logs.push(
    { label: '提交第 1 轮交付', who: 'dev', at: returned.rounds[0].at },
    {
      label: '验收未通过，退回开发',
      who: 'biz',
      at: returned.rounds[0].result.at,
      text: returned.rounds[0].result.text,
    }
  );
  const change = example(
    1005,
    '到货单增加供应商筛选',
    2,
    3,
    '供应商对账时需要手动查找到货单。',
    '可按供应商名称精确查询。',
    '普通',
    '2026-12-21'
  );
  change.changes.push({
    who: 'biz',
    at: '2026-12-14 15:00',
    text: '可按供应商名称或简称模糊查询。',
    reason: '对账表经常只填写简称。',
    before: change.standard,
    status: '待评估',
  });
  change.logs.push({ label: '提出范围变更', who: 'biz', at: change.changes[0].at, text: change.changes[0].text });
  const list = [
    pending,
    example(
      1007,
      '退货单增加审批进度',
      1,
      4,
      '退货申请后看不到审批人。',
      '可在退货单内查看当前审批节点和处理人。'
    ),
    returned,
    change,
    focus,
    example(
      1003,
      '抽检记录增加复核人',
      0,
      2,
      '无法追溯抽检签字人员。',
      '列表可查看复核人姓名。',
      '普通',
      '2026-12-22'
    ),
    example(
      1002,
      '供应商档案合并提醒',
      2,
      1,
      '重复建档影响统计。',
      '提交相同税号时给出提示。',
      '低',
      '2026-12-24'
    ),
    example(
      1001,
      '出库单打印模板调整',
      1,
      0,
      '纸质出库单的库位码太小。',
      '将库位码字号放大一倍。',
      '普通',
      '2026-12-24'
    ),
  ];
  list[1].rounds[0].text = '退货单右侧新增审批进度，显示当前审批人及历史处理时间。';
  return { list, snapshots: [], settings: { notify: false }, projects: [...projects] };
}
