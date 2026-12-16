'use strict';

// 本页只保存演练的显示偏好，流程和单据始终使用原始状态。
const StatusSettings = (() => {
  const { phases, states } = WorkStatus;
  const tones = { slate: '灰蓝', blue: '蓝色', teal: '青色', purple: '紫色', orange: '橙色', green: '绿色' };
  const icons = { inbox: '收件箱', doc: '文档', calendar: '日历', box: '交付箱', hand: '盾牌', done: '对勾' };
  const fields = { showProject: '项目与协作模式', showPriority: '优先级', showDates: '交付时间' };
  const editable = states.filter((name) => !StatusView.fixed.includes(name));
  const samples = ['待接单', '评估中', '已排期', '开发中', '待验收', '已完成'];
  const samplePhase = {
    待派单: 0,
    待认领: 0,
    待接单: 0,
    待重新指定: 0,
    评估中: 1,
    待业务确认: 1,
    待排期: 1,
    已排期: 2,
    开发中: 3,
    待验收: 4,
    已退回: 3,
    待补充: 1,
    暂缓: 3,
    待接手: 3,
    待恢复办理人: 3,
  };
  const allowed = () => page === 'display' && role === 'admin' && enabled(actor, 'admin');
  const options = (items, selected) =>
    Object.entries(items)
      .map(([v, label]) => `<option value="${v}" ${v === selected ? 'selected' : ''}>${label}</option>`)
      .join('');
  const badge = (i, tone, glyph) =>
    `<span class="ws-phase ws-${tone}">${icon(glyph, 15)}${phases[i].title}</span>`;

  function preview(prefs, i = 0, state = samples[i]) {
    const p = prefs.phases[i];
    const name = prefs.aliases[state] || state;
    const mode = ['待派单', '待排期'].includes(state)
      ? '负责人统筹'
      : state === '待认领'
        ? '团队认领'
        : '业务直派';
    const date = i < 2 ? '期望明天交付' : i === 5 ? '已完成验收' : '承诺明天交付';
    return `<div class="sp-sample">
      <div><b>抽检报告增加复核人</b><small>示例${prefs.showProject ? '　质检工具 · ' + mode : ''}</small></div>
      <div>${badge(i, p.tone, p.icon)}${name !== phases[i].title ? `<small>${esc(name)}</small>` : ''}</div>
      <div class="sp-extras">
        ${prefs.showPriority ? '<span class="priority high">' + icon('priority', 14) + '高</span>' : ''}
        ${prefs.showDates ? '<small>' + date + '</small>' : ''}
      </div></div>
      ${prefs.nearDays > 0 ? `<div class="sp-extras sp-example"><small>已承诺需求的临期提示示例</small>${tag('距到期 1 天', 'amber')}</div>` : ''}`;
  }
  function defaults() {
    return {
      aliases: {},
      phases: phases.map(({ tone, icon }) => ({ tone, icon })),
      nearDays: 0,
      showProject: true,
      showPriority: true,
      showDates: true,
    };
  }
  function view() {
    if (!allowed()) return empty('请切换到管理员身份后编辑显示设置。');
    const prefs = defaults();
    const saved = db.statusPrefs || {};
    for (const k of Object.keys(fields)) prefs[k] = saved[k] !== false;
    if (Number.isInteger(saved.nearDays) && saved.nearDays >= 0 && saved.nearDays <= 30)
      prefs.nearDays = saved.nearDays;
    prefs.phases.forEach((p, i) => {
      const value = saved.phases?.[i];
      if (Object.hasOwn(tones, value?.tone)) p.tone = value.tone;
      if (Object.hasOwn(icons, value?.icon)) p.icon = value.icon;
    });
    for (const name of editable) prefs.aliases[name] = saved.aliases?.[name] || '';
    return `<div class="titlebar"><div><h1>状态与看板</h1><p>设置当前演练中各项目的显示方式。流程、办理权限和历史记录保持不变。</p></div></div>
      <form data-status-prefs class="sp-settings" novalidate>
        <section class="sp-phases"><h2>阶段样式</h2><p>选择阶段的颜色和图标，左侧同步预览。</p>
          <div class="sp-row sp-labels"><small>流程阶段</small><small>颜色</small><small>图标</small></div>
          ${prefs.phases
            .map(
              (p, i) => `<div class="sp-row">
            <div data-pref-badge="${i}">${badge(i, p.tone, p.icon)}</div>
            <select data-pref-tone="${i}" aria-label="${phases[i].title}颜色">${options(tones, p.tone)}</select>
            <select data-pref-icon="${i}" aria-label="${phases[i].title}图标">${options(icons, p.icon)}</select>
          </div>`
            )
            .join('')}
        </section>
        <section class="sp-board"><h2>交付看板</h2><p>选择清单与分栏展示的信息。风险及异常始终保留。</p>
          <div class="sp-checks">${Object.entries(fields)
            .map(
              ([k, v]) =>
                `<label><input type="checkbox" name="${k}" ${prefs[k] ? 'checked' : ''}>${v}</label>`
            )
            .join('')}</div>
          <label class="sp-days">到期前提示<input type="number" name="nearDays" value="${prefs.nearDays}" min="0" max="30" step="1" aria-describedby="sp-range">天</label>
          <small id="sp-range">填写 0 至 30 的整数。0 关闭提前提示，逾期仍会标记。</small>
          <h3>显示预览</h3><div data-pref-preview>${preview(prefs)}</div>
        </section>
        <section class="sp-aliases"><h2>办理状态别名</h2><p>输入 1 至 6 个汉字。留空使用原名，不能重名，也不能使用风险提示或审批结论。</p>
          <div class="sp-names">${editable
            .map(
              (name) => `<label>${name}
            <input data-pref-alias="${name}" value="${esc(prefs.aliases[name])}" placeholder="${name}" autocomplete="off"></label>`
            )
            .join('')}</div>
          <small>固定结果　${StatusView.fixed.join('、')}</small>
        </section>
        <div class="sp-actions">
          <span data-pref-error role="alert"></span><span data-pref-note role="status"></span>
          <button type="button" class="outline" data-pref="reset">恢复默认</button>
          <button type="submit" class="primary" data-pref="save">保存设置</button>
        </div>
      </form>`;
  }

  function read(form) {
    const prefs = defaults();
    const errors = [];
    const names = new Set();
    for (const input of form.querySelectorAll('[data-pref-alias]')) {
      const name = input.dataset.prefAlias;
      const text = input.value.trim();
      if (!text || text === name) continue;
      const error = StatusView.aliasError(name, text);
      if (error) errors.push([input, error]);
      else if (names.has(text)) errors.push([input, '已使用相同的别名，请换一个名称。']);
      else {
        prefs.aliases[name] = text;
        names.add(text);
      }
    }
    const days = form.elements.nearDays;
    const value = days.valueAsNumber;
    if (!Number.isInteger(value) || value < 0 || value > 30)
      errors.unshift([days, '提前提示天数必须是 0 至 30 的整数。']);
    else prefs.nearDays = value;
    for (const k of Object.keys(fields)) prefs[k] = form.elements[k].checked;
    prefs.phases.forEach((p, i) => {
      const tone = form.querySelector(`[data-pref-tone="${i}"]`);
      const glyph = form.querySelector(`[data-pref-icon="${i}"]`);
      if (Object.hasOwn(tones, tone.value)) p.tone = tone.value;
      else errors.push([tone, '请选择有效的阶段颜色。']);
      if (Object.hasOwn(icons, glyph.value)) p.icon = glyph.value;
      else errors.push([glyph, '请选择有效的阶段图标。']);
    });
    return { prefs, errors };
  }
  function validate(form, errors) {
    for (const field of form.querySelectorAll('[aria-invalid]')) field.removeAttribute('aria-invalid');
    for (const [field] of errors) field.setAttribute('aria-invalid', 'true');
    form.querySelector('[data-pref-error]').textContent = errors[0]?.[1] || '';
    form.querySelector('[data-pref-note]').textContent = errors.length ? '' : '有未保存的更改';
  }

  document.addEventListener('input', (e) => {
    const form = e.target.closest('[data-status-prefs]');
    if (!form || !allowed()) return;
    const { prefs, errors } = read(form);
    const { prefAlias, prefTone, prefIcon } = e.target.dataset;
    const i =
      samplePhase[prefAlias] ?? Number(prefTone ?? prefIcon ?? (e.target.name === 'nearDays' ? 3 : 0));
    form.querySelector('[data-pref-preview]').innerHTML = preview(prefs, i, prefAlias);
    if (prefTone || prefIcon) {
      const p = prefs.phases[i];
      form.querySelector(`[data-pref-badge="${i}"]`).innerHTML = badge(i, p.tone, p.icon);
    }
    if (!e.isComposing) validate(form, errors);
  });
  function persist(prefs, note) {
    db.statusPrefs = prefs;
    const stored = save() !== false;
    render();
    document.querySelector('[data-pref-note]').textContent = stored
      ? note
      : '存储失败，设置仅在本次页面生效。';
  }
  document.addEventListener('submit', (e) => {
    const form = e.target;
    if (!form.matches('[data-status-prefs]')) return;
    e.preventDefault();
    if (!allowed()) return;
    const { prefs, errors } = read(form);
    validate(form, errors);
    if (errors.length) {
      errors[0][0].focus();
      return;
    }
    persist(prefs, '设置已保存');
  });
  document.addEventListener('click', (e) => {
    const action = e.target.closest('[data-pref]')?.dataset.pref;
    if (!action || !allowed()) return;
    if (action === 'reset') {
      pop(
        '恢复默认显示设置',
        `<p>所有阶段样式、状态别名、看板字段和到期提示都将恢复默认值。当前单据和办理记录不会改变。</p>
        <div class="actions"><button type="button" class="outline" data-pref="cancel">取消</button>
        <button type="button" class="primary" data-pref="confirm">确认恢复</button></div>`
      );
    } else if (action === 'cancel') dialog.close();
    else if (action === 'confirm' && dialog.open) {
      dialog.close();
      persist(defaults(), '已恢复默认设置');
    }
  });
  return { view };
})();
