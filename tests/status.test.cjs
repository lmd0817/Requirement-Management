'use strict';

// 只载入原型的纯判定逻辑，固定业务日期，不依赖当前时区、浏览器或在线服务。
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

function load(file, expression) {
  const path = join(__dirname, '..', 'prototype', file);
  return vm.runInNewContext(readFileSync(path, 'utf8') + '\n' + expression, {}, { filename: path });
}

const WorkStatus = load('status.js', 'WorkStatus');
const titles = ['待接收', '需求评估', '待开发', '开发中', '业务验收', '已完成'];
const rejected = { result: { pass: false } };
const recovery = { from: 'yue' };
const transfer = { from: 'yue', to: 'dev' };

function describe(row, nearDays = 0) {
  const options = { today: '2026-12-15', nearDays };
  const before = structuredClone(row);
  const view = WorkStatus.describe(row, options);
  assert.deepEqual(row, before, '计算展示状态不应修改单据或历史记录');
  assert.equal(view.phase, row.stage);
  assert.ok(Array.isArray(view.flags));
  for (const flag of view.flags) assert.ok(typeof flag.label === 'string' && flag.label.trim());
  return view;
}

function keys(view) {
  return Array.from(view.flags, (flag) => flag.key).sort();
}

// 同一阶段可有不同办理状态。异常保留主阶段，只有终止结果取代阶段标题。
const matrix = [
  [0, '待派单', { mode: 'managed', owner: '' }],
  [0, '待认领', { mode: 'pool', owner: '', preferred: 'dev' }],
  [0, '待接单', {}],
  [0, '待重新指定', { owner: '', refusal: { text: '排期冲突' } }],
  [1, '评估中', {}],
  [1, '待业务确认', { reviewed: true, proposal: { confirmed: false } }],
  [1, '待排期', { mode: 'managed', reviewed: true, proposal: { confirmed: true } }],
  [2, '已排期', {}],
  [3, '开发中', {}],
  [3, '已退回', { rounds: [rejected] }, 'returned'],
  [4, '待验收', { rounds: [{ result: null }] }],
  [5, '已完成', { rounds: [{ result: { pass: true } }] }],
  [1, '待补充', { exception: 'ask' }, 'ask'],
  [3, '暂缓', { exception: 'defer' }, 'defer'],
  [1, '未采纳', { mode: 'managed', exception: 'reject' }, 'stopped'],
  [0, '已撤销', { exception: 'reject', cancelled: true }, 'stopped'],
  [4, '已取消', { exception: 'reject', cancelled: true }, 'stopped'],
  [4, '待接手', { transfer }, 'transfer'],
  [3, '待恢复办理人', { recovery }, 'blocked'],
];

for (const [stage, state, fields, flag] of matrix) {
  test(titles[stage] + ' / ' + state, () => {
    const view = describe({ stage, mode: 'direct', owner: 'yue', changes: [], rounds: [], ...fields });
    assert.equal(view.title, flag === 'stopped' ? state : titles[stage]);
    assert.equal(view.state, state);
    assert.equal(view.ended, stage === 5 || flag === 'stopped');
    assert.deepEqual(keys(view), flag ? [flag] : []);
  });
}

test('统筹派单后与直派一样等待指定开发接单', () => {
  const result = describe({ stage: 0, mode: 'managed', owner: 'yang', preferred: 'chen' });
  assert.equal(result.title, '待接收');
  assert.equal(result.state, '待接单');
});

test('变更没有产生验收结论时，使用真实的 changed 记录识别重交', () => {
  const row = { stage: 3, rounds: [{ result: { changed: true } }] };
  assert.deepEqual(keys(describe(row)), ['rework']);
  assert.equal(describe(row).state, '开发中');
  assert.equal(WorkStatus.returnedRound(row), false);
});

test('普通验收退回、变更要求重交及已重新交付分开处理', () => {
  const rework = { result: { pass: false, changed: true } };
  const row = { stage: 3, mode: 'managed', rounds: [rejected, rework] };
  assert.deepEqual(keys(describe(row)), ['rework']);
  assert.deepEqual(keys(describe({ ...row, rounds: [rework, rejected] })), ['returned']);
  const sent = describe({ ...row, stage: 4, rounds: [rejected, { result: null }] });
  assert.equal(sent.state, '待验收');
  assert.deepEqual(keys(sent), []);
});

test('今日不逾期，临期天数含边界且可关闭，未承诺日期不触发', () => {
  const row = { stage: 3, mode: 'direct', due: '2026-12-15' };
  assert.deepEqual(keys(describe(row)), []);
  assert.deepEqual(keys(describe({ ...row, due: '2026-12-17' }, 2)), ['near']);
  assert.deepEqual(keys(describe({ ...row, due: '2026-12-18' }, 2)), []);
  assert.deepEqual(keys(describe({ stage: 0, mode: 'pool', wanted: '2026-12-10' }, 2)), []);
});

test('交付日期风险取最高级别，逾期优先于预测延期，预测延期优先于临期', () => {
  const row = { stage: 3, mode: 'pool', due: '2026-12-16', forecast: '2026-12-20' };
  assert.deepEqual(keys(describe(row, 3)), ['forecast']);
  assert.deepEqual(keys(describe({ ...row, due: '2026-12-14' }, 3)), ['overdue']);
  assert.deepEqual(keys(describe({ ...row, forecast: row.due }, 3)), ['near']);
});

test('三种未决变更与恢复办理、逾期同时显示，重新指定后保留原阶段', () => {
  for (const status of ['待评估', '待业务确认', '待决策']) {
    const row = { stage: 3, mode: 'managed', recovery, changes: [{ status }], due: '2026-12-14' };
    const blocked = describe(row);
    assert.equal(blocked.title, '开发中');
    assert.equal(blocked.state, '待恢复办理人');
    assert.deepEqual(keys(blocked), ['blocked', 'change', 'overdue']);
    const invited = describe({ ...row, transfer: { ...transfer, recovery: true } });
    assert.equal(invited.title, '开发中');
    assert.equal(invited.state, '待接手');
    assert.deepEqual(keys(invited), ['change', 'overdue', 'transfer']);
  }
  assert.deepEqual(keys(describe({ stage: 3, changes: [{ status: '放到下期' }] })), []);
});

test('完成或终止后不会把历史交期继续计入风险', () => {
  const old = { mode: 'managed', due: '2026-12-12', forecast: '2026-12-14' };
  assert.deepEqual(keys(describe({ ...old, stage: 5 })), []);
  const cancelled = describe({ ...old, stage: 3, exception: 'reject', cancelled: true, rounds: [rejected] });
  assert.deepEqual(keys(cancelled), ['stopped']);
  assert.equal(cancelled.title, '已取消');
});

test('原有未设置协作模式的演练数据也可读取', () => {
  const list = structuredClone(load('data.js', 'initialData().list'));
  const rows = new Map(list.map((d) => [d.id, describe(d)]));
  assert.equal(rows.get(1001).title, '待接收');
  assert.equal(rows.get(1004).state, '已完成');
  assert.deepEqual(keys(rows.get(1005)), ['change']);
  assert.deepEqual(keys(rows.get(1006)), ['returned']);
});
