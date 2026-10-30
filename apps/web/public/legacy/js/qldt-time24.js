/*
 * Gio dang 24 gio (HH:MM) cho toan bo khu Quan ly dao tao. O <input type="time"> cua trinh duyet hien
 * theo cai dat may (SA/CH khi may dung tieng Viet). Doi cac o do thanh o chu "HH:MM" (goi y theo 30 phut,
 * tu chuan hoa khi go "830", "8h30", "8.30"). Gia tri gui len may chu van la "HH:MM" nhu cu. O
 * datetime-local duoc tach thanh ngay + gio 24 gio, giu nguyen gia tri "YYYY-MM-DDTHH:MM".
 * Tat tam de do loi: them ?t24=0 vao dia chi trang.
 */
(function () {
  'use strict';
  if (/[?&]t24=0(&|$)/.test(window.location.search)) return;
  var PATTERN = '([01][0-9]|2[0-3]):[0-5][0-9]';
  var TITLE = 'Nhập giờ theo dạng 24 giờ, ví dụ 08:30 hoặc 14:00';
  var listId = '';

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  // "830" "8h30" "8.30" "8:30" "8" -> "08:30"; rong -> ""; khong hop le -> null.
  function normalize(raw) {
    var v = String(raw == null ? '' : raw).replace(/\s+/g, '').toLowerCase().replace(/[h.,]/g, ':');
    if (v === '') return '';
    if (/^\d{1,2}:$/.test(v)) v += '00';
    var m = /^(\d{1,2}):(\d{1,2})$/.exec(v), h, mi;
    if (m) { h = +m[1]; mi = +m[2]; }
    else if ((m = /^(\d{1,2})$/.exec(v))) { h = +m[1]; mi = 0; }
    else if ((m = /^(\d{1,2})(\d{2})$/.exec(v))) { h = +m[1]; mi = +m[2]; }
    else return null;
    if (h > 23 || mi > 59) return null;
    return pad(h) + ':' + pad(mi);
  }

  function datalistId() {
    if (listId) return listId;
    var dl = document.createElement('datalist');
    dl.id = 'dtlx-time-24h';
    for (var h = 0; h < 24; h++) [0, 30].forEach(function (mi) { var o = document.createElement('option'); o.value = pad(h) + ':' + pad(mi); dl.appendChild(o); });
    (document.body || document.documentElement).appendChild(dl);
    return (listId = dl.id);
  }

  function setupTextField(el) {
    el.setAttribute('data-t24', '1');
    el.setAttribute('inputmode', 'numeric');
    el.setAttribute('autocomplete', 'off');
    el.setAttribute('maxlength', '5');
    el.setAttribute('pattern', PATTERN);
    el.setAttribute('placeholder', 'HH:MM');
    el.setAttribute('title', TITLE);
    el.setAttribute('list', datalistId());
  }

  function enhanceTime(el) {
    if (el.getAttribute('data-t24') || el.hasAttribute('data-no-24h')) return;
    var val = el.value;
    el.type = 'text';
    setupTextField(el);
    var n = normalize(val);
    el.value = n === null ? val : n;
  }

  function enhanceDateTime(el) {
    if (el.getAttribute('data-t24') || el.hasAttribute('data-no-24h')) return;
    el.setAttribute('data-t24', 'dt');
    var parts = String(el.value || '').split('T');
    var d = document.createElement('input'); d.type = 'date'; d.className = el.className; d.value = parts[0] || '';
    var t = document.createElement('input'); t.type = 'text'; t.className = el.className; setupTextField(t); t.value = parts[1] ? parts[1].slice(0, 5) : '';
    d.required = t.required = el.required; d.disabled = t.disabled = el.disabled;
    var label = el.getAttribute('aria-label') || '';
    if (label) { d.setAttribute('aria-label', label + ' (ngày)'); t.setAttribute('aria-label', label + ' (giờ)'); }
    var wrap = document.createElement('span'); wrap.className = 'dtlx-dt24';
    wrap.appendChild(d); wrap.appendChild(t);
    el.parentNode.insertBefore(wrap, el.nextSibling);
    el.style.display = 'none'; el.required = false;
    function sync() {
      var n = normalize(t.value);
      el.value = d.value && n ? d.value + 'T' + n : '';
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    d.addEventListener('change', sync);
    t.addEventListener('change', sync);
  }

  function safe(fn, el) { try { fn(el); } catch (e) { if (window.console) console.warn('t24', e); } }

  function scan(root) {
    var r = root && root.querySelectorAll ? root : document;
    Array.prototype.forEach.call(r.querySelectorAll('input[type="time"]'), function (el) { safe(enhanceTime, el); });
    Array.prototype.forEach.call(r.querySelectorAll('input[type="datetime-local"]'), function (el) { safe(enhanceDateTime, el); });
  }

  // Chuan hoa TRUOC cac bo lang nghe khac (pha capture) de ma nguon khac luon doc "HH:MM".
  function fix(e) {
    var el = e.target;
    if (!el || !el.getAttribute || el.getAttribute('data-t24') !== '1') return;
    var n = normalize(el.value);
    if (n !== null && n !== el.value) el.value = n;
  }
  document.addEventListener('change', fix, true);
  document.addEventListener('focusout', fix, true);

  function start() {
    scan(document);
    if (window.MutationObserver) {
      new MutationObserver(function (muts) {
        muts.forEach(function (m) {
          Array.prototype.forEach.call(m.addedNodes, function (n) {
            if (n.nodeType !== 1) return;
            if (n.matches && n.matches('input[type="time"]')) safe(enhanceTime, n);
            else if (n.matches && n.matches('input[type="datetime-local"]')) safe(enhanceDateTime, n);
            scan(n);
          });
        });
      }).observe(document.body, { childList: true, subtree: true });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
