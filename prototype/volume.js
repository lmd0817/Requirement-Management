'use strict';

// 只在打开大批量演练时扩充新建的工作区，保留原有的跨角色演练单据。
function volumeWorkspace(data) {
  const topics = [
    ['首检单 生产线', '复检单 工位', '抽检单 班次', '校准单 设备编号', '返工单 缺陷类型', '巡检单 车间', '报废单 报废原因', '送检单 样品编号'],
    ['退款申请 退款原因', '换货单 责任部门', '补发单 配送方式', '开票申请 发票类型', '售后工单 服务网点', '预售单 销售渠道', '对账单 客户编码', '发货单 承运商'],
    ['采购单 采购员', '收货单 到货仓库', '调拨单 调出库区', '盘点单 货架编号', '补货单 物料类别', '询价单 采购组', '领料单 领用部门', '退库单 退库原因'],
  ];
  const scenarios = [
    0, 0, 1, 1, 'review', 'ask', 'defer', 'reject', 2, 2, 2, 3, 3, 3, 3, 3,
    'returned', 'change', 4, 4, 4, 4, 'impact', 5, 5, 5, 5, 5, 5,
  ];
  const today = new Date();
  const day = (offset) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset).toLocaleDateString('sv-SE');
  let id = Math.max(...data.list.map((d) => d.id));
  for (let i = 0; data.list.length < 200; i++) {
    // 交错排列 24 个业务对象和 8 个操作，保证每个组合只出现一次。
    const code = (i * 53) % 192;
    const project = code % 3;
    const [form, field] = topics[project][Math.floor(code / 3) % 8].split(' ');
    const [title, desc, goal] = [
      [`按${field}查询${form}`, '查找历史单据时需要逐页翻看。', `可用${field}和日期组合筛选，清空后恢复全部记录。`],
      [`${form}导出补齐${field}`, '月末对账需要人工补列。', `导出表包含${field}，与详情中的值一致。`],
      [`追溯${form}的${field}变更`, '修改后无法确认此前的内容。', `记录${field}修改前后的值、操作人和时间。`],
      [`${form}提交前校验${field}`, '信息缺失导致审核反复退回。', `缺少${field}时阻止提交并定位到对应字段。`],
      [`批量更新${form}的${field}`, '集中调整时只能逐条录入。', `允许批量修改草稿的${field}，确认前显示影响条数。`],
      [`${form}按${field}分组统计`, '每周需要导出明细后手工汇总。', `按${field}汇总单量，点击数量可查看明细。`],
      [`在${form}打印件上显示${field}`, '现场核对时需要反复打开系统。', `每页表头显示${field}，长内容自动换行。`],
      [`复制${form}时保留${field}`, '相似单据反复填写容易出错。', `新草稿自动带入原单的${field}，允许单独修改。`],
    ][Math.floor(code / 24)];
    const flow = scenarios[(i * 11) % scenarios.length];
    const stage = typeof flow === 'number' ? flow : ({ returned: 3, change: 3, impact: 4 }[flow] || 1);
    const age = 13 - Math.floor(i / 16);
    const span = Math.min(age - 1, 7);
    const overdue = (stage === 3 || stage === 4) && i % 9 === 0;
    const offset = stage === 5 ? span - age + 1 : overdue ? -Math.min(age - 1, 1 + (i % 4)) : i % 14;
    const priority = i % 5 === 0 ? '高' : i % 11 === 0 ? '低' : '普通';
    const d = example(++id, title, project, stage, desc, goal, priority, day(offset));
    const assigned = project === 2 && i % 4 === 0;
    d.author = 'biz';
    d.owner = !stage ? '' : assigned ? 'yang' : i % 2 ? 'yue' : 'dev';
    d.tasks = [];
    d.logs = [];
    d.rounds = [];
    const record = (step, who, label, text = '') => {
      const date = day(-age + Math.floor((span * step) / 8));
      const at = date + ' ' + String(9 + step).padStart(2, '0') + ':' + String((i * 13) % 60).padStart(2, '0');
      d.logs.push({ who, at, label, text });
      return { who, at, text };
    };
    record(0, d.author, '提交需求');
    if (stage) {
      if (assigned) record(1, 'lead', '指派开发', data.accounts[d.owner].name);
      else record(1, d.owner, '接单评估');
    }
    if (stage >= 2 || flow === 'review' || flow === 'defer') {
      d.reviewed = true;
      d.standard = goal;
      d.assessment = `可复用${form}的现有数据，需兼容历史单据。`;
      record(2, d.owner, '完成评估', d.assessment + ' · ' + goal);
    }
    if (['ask', 'defer', 'reject'].includes(flow)) {
      d.exception = flow;
      const [who, label, reason] = {
        ask: [d.owner, '请求业务补充', `请提供${field}为空的历史单据样例和处理规则。`],
        defer: ['lead', '暂缓安排', `${form}模板正在调整，待新版确认后恢复排期。`],
        reject: ['lead', '决定不采纳', `已纳入${form}改版计划，无需单独开发。`],
      }[flow];
      d.reason = record(3, who, label, reason);
    }
    if (stage >= 2) {
      d.scope = true;
      record(3, 'lead', '确认排期', d.due + ' · ' + goal);
    }
    if (stage >= 3) record(4, d.owner, '开始开发');
    if (stage === 3 && flow !== 'returned') {
      d.forecast = day(overdue ? 2 : offset + (i % 5 === 1 ? 3 : 0));
      const text = `正在核对历史${form}中的${field}。`;
      d.progress = { ...record(5, d.owner, '更新进展', text), date: d.forecast };
      d.logs[d.logs.length - 1].text += ' · 预计 ' + d.forecast + ' 交付';
    }
    if (stage >= 4 || flow === 'returned') {
      const terms = { standard: d.standard, due: d.due };
      const note = `已更新${form}，请用新旧单据核对${field}。`;
      const round = { ...record(6, d.owner, '提交第 1 轮交付', note), ...terms, result: null };
      if (stage === 5 || flow === 'returned') {
        const pass = stage === 5;
        const label = pass ? '验收通过，需求已完成' : '验收未通过，已退回' + data.accounts[d.owner].name;
        const text = pass ? '新旧单据均已核对，符合约定。' : `历史单据的${field}为空时页面报错，请补充处理。`;
        round.result = { ...record(7, d.author, label, text), ...terms, pass };
      }
      d.rounds.push(round);
    }
    if (flow === 'change' || flow === 'impact') {
      const proposal = `同时在移动端支持${form}的这项操作。`;
      const change = {
        ...record(7, d.author, '提出变更', proposal),
        proposal, text: goal + proposal, before: goal, oldDue: d.due, reason: '现场同事主要使用手机。', status: '待评估',
      };
      if (flow === 'impact') {
        change.assessor = d.owner;
        change.impact = '需增加移动端适配和验证，预计多用三天。';
        change.assessed = record(8, d.owner, '完成变更评估', change.impact).at;
        change.suggestedDue = day(Math.max(0, offset) + 3);
        change.status = '待决策';
      }
      d.changes.push(change);
    }
    data.list.push(d);
  }
  return data;
}
