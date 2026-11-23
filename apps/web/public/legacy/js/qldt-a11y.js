/* Dễ tiếp cận: chỉnh cỡ chữ (nhớ theo máy), liên kết bỏ qua đến nội dung, bảng → thẻ trên điện thoại, nhãn cho trình đọc màn hình. */
(function () {
  'use strict';
  var KEY = 'dtlx-fs', LABELS = ['Nhỏ', 'Chuẩn', 'Lớn', 'Rất lớn'];
  function read() { try { var v = parseInt(window.localStorage.getItem(KEY), 10); return v >= 0 && v <= 3 ? v : 1; } catch (e) { return 1; } }
  function save(v) { try { window.localStorage.setItem(KEY, String(v)); } catch (e) { /* bỏ qua */ } }
  var level = read();
  document.documentElement.setAttribute('data-fs', String(level));

  function fontControl() {
    var host = document.querySelector('[data-dtlx-fs-host]');
    if (!host || host.querySelector('.dtlx-fs')) return;
    var box = document.createElement('div'); box.className = 'dtlx-fs'; box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Cỡ chữ');
    var label = document.createElement('span'); label.textContent = 'Cỡ chữ';
    var minus = document.createElement('button'); minus.type = 'button'; minus.textContent = 'A−'; minus.setAttribute('aria-label', 'Giảm cỡ chữ');
    var out = document.createElement('output'); out.setAttribute('aria-live', 'polite');
    var plus = document.createElement('button'); plus.type = 'button'; plus.textContent = 'A+'; plus.setAttribute('aria-label', 'Tăng cỡ chữ');
    function apply(v) { level = Math.max(0, Math.min(3, v)); document.documentElement.setAttribute('data-fs', String(level)); save(level); out.textContent = LABELS[level]; minus.disabled = level === 0; plus.disabled = level === 3; }
    minus.addEventListener('click', function () { apply(level - 1); }); plus.addEventListener('click', function () { apply(level + 1); });
    box.appendChild(label); box.appendChild(minus); box.appendChild(out); box.appendChild(plus); apply(level);
    host.appendChild(box);
  }

  function skipLink() {
    var main = document.querySelector('main'); if (!main) return;
    if (!main.id) main.id = 'dtlx-main'; main.setAttribute('tabindex', '-1');
    if (document.querySelector('.dtlx-skip')) return;
    var a = document.createElement('a'); a.className = 'dtlx-skip'; a.href = '#' + main.id; a.textContent = 'Bỏ qua, đến nội dung chính';
    document.body.insertBefore(a, document.body.firstChild);
  }

  /* Bảng → thẻ: gắn data-label theo tiêu đề cột; bỏ qua bảng có ô gộp, ít cột hoặc nằm trong lịch/bảng điều phối. */
  function cards(root) {
    (root || document).querySelectorAll('table.dtlx-qldt-table').forEach(function (t) {
      if (t.hasAttribute('data-cards') || t.hasAttribute('data-no-cards') || t.closest('[data-no-cards], #dtlx-calendar, .dtlx-board, .dtlx-schedule-grid')) return;
      var head = t.tHead && t.tHead.rows[0]; if (!head) return;
      var names = Array.prototype.map.call(head.cells, function (c) { return (c.textContent || '').replace(/\s+/g, ' ').trim(); });
      if (names.length < 3) return;
      var body = t.tBodies[0]; if (!body) return;
      var rows = Array.prototype.slice.call(body.rows);
      var bad = rows.some(function (r) { return r.cells.length !== names.length && !(r.cells.length === 1 && r.cells[0].colSpan >= names.length); }) || head.querySelector('[colspan],[rowspan]');
      if (bad) return;
      rows.forEach(function (r) { if (r.cells.length === names.length) Array.prototype.forEach.call(r.cells, function (c, i) { c.setAttribute('data-label', names[i]); }); });
      t.setAttribute('data-cards', '');
    });
  }

  function labels() {
    document.querySelectorAll('table th:not([scope])').forEach(function (th) { th.setAttribute('scope', th.closest('thead') ? 'col' : 'row'); });
    document.querySelectorAll('.dtlx-qldt-flash').forEach(function (f) { if (!f.getAttribute('role')) f.setAttribute('role', f.className.indexOf('error') >= 0 ? 'alert' : 'status'); });
    document.querySelectorAll('input:not([type="hidden"]):not([aria-label]):not([id])').forEach(function (i) {
      if (i.closest('label') || i.labels && i.labels.length) return;
      var f = i.closest('.dtlx-qldt-field'), l = f && f.querySelector('label');
      i.setAttribute('aria-label', (l && l.textContent.trim()) || i.getAttribute('placeholder') || i.name || 'Ô nhập');
    });
  }

  function init() { fontControl(); skipLink(); cards(); labels(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.addEventListener('load', function () { cards(); });
  window.dtlxA11y = { cards: cards };
})();
