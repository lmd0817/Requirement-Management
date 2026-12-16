'use strict';

// 原型附件仅保存在当前标签页，限制累计容量，避免超出 sessionStorage 配额。
const Evidence = (() => {
  const picker = () => `<label class="proof-picker">添加附件（选填）
    <input type="file" multiple name="files">
    <small>仅供演练，每次最多 4 个，合计 512 KB。请勿上传真实业务资料。</small></label>`;

  function read(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reader.onabort = () => reject(new Error('附件读取失败，请重新选择。'));
      reader.onload = () =>
        resolve({
          name: file.name,
          size: file.size,
          type: file.type,
          data: String(reader.result).split(',')[1],
        });
      reader.readAsDataURL(file);
    });
  }

  async function collect(input) {
    const files = [...input.files];
    if (files.length > 4 || files.reduce((sum, f) => sum + f.size, 0) > 512 * 1024)
      throw new Error('请减少附件数量或压缩文件。每次最多 4 个，合计不超过 512 KB。');
    if (files.some((f) => !f.size)) throw new Error('不能添加空文件，请重新选择。');
    const result = await Promise.all(files.map(read));
    if (JSON.stringify(db).length + JSON.stringify(result).length > 3600000)
      throw new Error('本标签页的演练附件容量不足，请选择更小的文件或清空选择后提交。');
    return result;
  }

  function list(files = [], title = '') {
    if (!files.length) return '';
    return `<div class="proofs">${files
      .map((f) => {
        const preview = /^image\/(png|jpeg|gif|webp)$/.test(f.type)
          ? `<img alt="" src="data:${f.type};base64,${f.data}">`
          : icon('tickdoc', 17);
        return `<a class="proof" download="${esc(f.name)}" href="data:application/octet-stream;base64,${f.data}">
        ${preview}<span>${esc(f.name)}<small>${esc(title)} · ${Math.ceil(f.size / 1024)} KB</small></span>下载</a>`;
      })
      .join('')}</div>`;
  }
  function history(d) {
    return (d.supplements || [])
      .map(
        (s) =>
          `<div class="proof-note"><h4>补充资料</h4>${byline(s.who, s.at)}<p>${esc(s.text)}</p>${list(s.files, '业务补充')}</div>`
      )
      .join('');
  }
  function snapshot(r) {
    return `<details class="proof-terms"><summary>交付时的约定 · ${esc(r.due || '日期未记录')}</summary>
      <p>${esc(r.standard || '当轮验收条件未记录')}</p></details>`;
  }
  return { picker, collect, list, history, snapshot };
})();
