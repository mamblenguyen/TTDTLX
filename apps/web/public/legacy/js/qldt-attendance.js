/* Điểm danh buổi học: nút Có mặt / Vắng, bước +/− cho giờ và km, tổng giờ/km theo buổi, "Đặt tất cả có mặt", nút Lưu cố định ở đáy,
 * và tự lưu tạm khi mất mạng (gửi lại khi có mạng – xem qldt-offline.js). Mọi ô là ô biểu mẫu thật nên gửi lên đúng như trước. */
(function () {
  'use strict';
  var form = document.querySelector('form.at-form');
  if (!form) return;
  var duration = parseFloat(form.dataset.duration) || 0, planned = parseFloat(form.dataset.planned) || duration, practice = form.dataset.practice === '1', individual = form.dataset.individual === '1';
  var rows = Array.prototype.slice.call(form.querySelectorAll('.at-row[data-id]'));
  var totalEl = form.querySelector('[data-at-total]'), countEl = document.querySelector('[data-at-count]');
  var round = function (v) { return Math.round(v * 100) / 100; };
  var fmt = function (v) { return String(round(v)).replace('.', ','); };
  function fire(el) { el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }
  function isAbsent(row) { var r = row.querySelector('input[type="radio"]:checked'); return !!r && r.value === 'vang'; }

  /* Cập nhật tổng, số có mặt / vắng và cảnh báo vượt giờ */
  function refresh() {
    var present = 0, absent = 0, sumH = 0, sumKm = 0, bad = false;
    rows.forEach(function (row) {
      var vang = isAbsent(row), h = row.querySelector('input[data-kind="hours"]'), k = row.querySelector('input[data-kind="kms"]');
      if (vang) absent++; else present++;
      var hv = parseFloat(h && h.value) || 0, kv = parseFloat(k && k.value) || 0;
      if (!vang) { sumH += hv; sumKm += kv; }
      var over = !vang && duration > 0 && hv > duration + 0.001;
      if (h) h.classList.toggle('is-bad', over);
      if (over) bad = true;
    });
    if (practice && duration > 0 && sumH > duration + 0.001) bad = true;
    if (countEl) countEl.innerHTML = '<span>Có mặt ' + present + '</span>' + (absent ? '<span class="out">Vắng ' + absent + '</span>' : '');
    if (totalEl) {
      var t = 'Có mặt <b>' + present + '/' + rows.length + '</b>';
      if (practice) t += ' · Tổng giờ <b>' + fmt(sumH) + (planned > 0 ? (form.dataset.dat === '1' ? ' (đã xếp ' + fmt(planned) + ')' : ' / ' + fmt(planned)) : '') + '</b> giờ · Tổng km <b>' + fmt(sumKm) + '</b>';
      if (bad) t += ' · <b>Giờ vượt thời lượng buổi</b>';
      totalEl.innerHTML = t; totalEl.classList.toggle('is-bad', bad);
    }
  }

  /* Chuyển trạng thái một học viên: vắng thì khóa và xóa giờ/km/kết quả; có mặt thì trả lại giá trị đã nhập */
  function applyStatus(row) {
    var vang = isAbsent(row);
    row.classList.toggle('is-absent', vang);
    row.querySelectorAll('.at-step input').forEach(function (inp) {
      if (vang) { if (!inp.readOnly) inp.dataset.keep = inp.value; inp.value = ''; inp.readOnly = true; }
      else if (inp.readOnly) { inp.value = inp.dataset.keep || (inp.dataset.kind === 'hours' && planned > 0 && rows.length === 1 ? String(planned) : ''); inp.readOnly = false; }
    });
    row.querySelectorAll('.at-step button').forEach(function (b) { b.disabled = vang; });
    var ni = row.querySelector('input[name^="night["]'), ph = row.querySelector('input[type="file"][name^="photos["]');
    if (ni) { if (vang) { ni.dataset.keep = ni.value; ni.value = ''; } else if (ni.disabled && ni.dataset.keep) ni.value = ni.dataset.keep; ni.disabled = vang; }
    if (ph) { if (!ph.dataset.had) ph.dataset.had = row.querySelector('.at-thumbs') ? '1' : '0'; ph.disabled = vang; ph.required = !vang && ph.dataset.had !== '1'; }
    if (individual) {
      var sel = row.querySelector('select[name^="ket_qua["]'), note = row.querySelector('input[name^="nhan_xet["]');
      if (sel) { sel.disabled = vang; sel.required = !vang; }
      if (note) note.disabled = vang;
    }
  }

  rows.forEach(function (row) {
    row.addEventListener('change', function (e) { if (e.target.type === 'radio') { applyStatus(row); refresh(); } });
    row.addEventListener('input', refresh);
    row.querySelectorAll('.at-step').forEach(function (wrap) {
      var input = wrap.querySelector('input'), hours = input.dataset.kind === 'hours', step = hours ? 0.5 : 1;
      wrap.querySelectorAll('button[data-step]').forEach(function (b) {
        b.addEventListener('click', function () {
          if (input.readOnly || input.disabled) return;
          var v = parseFloat(input.value); if (isNaN(v)) v = 0;
          v = Math.max(0, round(v + parseFloat(b.dataset.step) * step));
          if (hours && duration > 0) v = Math.min(v, duration);
          input.value = String(v); fire(input);
        });
      });
    });
    applyStatus(row);
  });

  /* Đặt tất cả có mặt */
  var all = form.querySelector('[data-at-all]');
  if (all) all.addEventListener('click', function () {
    rows.forEach(function (row) { var r = row.querySelector('input[type="radio"][value="co_mat"]'); if (r && !r.disabled && !r.checked) { r.checked = true; fire(r); } });
    refresh();
  });
  refresh();

  /* Gửi qua fetch; mất mạng thì lưu tạm */
  var save = form.querySelector('.at-bar button.dtlx-qldt-btn-primary');
  form.addEventListener('submit', function (e) {
    if (!window.dtlxOffline || !window.fetch) return;
    if (!form.reportValidity()) return;
    e.preventDefault();
    var fd = new FormData(form), submitter = e.submitter; if (submitter && submitter.name) fd.append(submitter.name, submitter.value);
    if (save) { save.disabled = true; save.dataset.label = save.textContent; save.textContent = 'Đang lưu…'; }
    var restore = function () { if (save) { save.disabled = false; save.textContent = save.dataset.label || 'Lưu điểm danh'; } };
    if (!navigator.onLine) { queue(fd); return; }
    fetch(form.getAttribute('action') || location.href, { method: 'POST', body: fd, credentials: 'same-origin', redirect: 'follow' }).then(function (r) { location.href = r.url; }, function () { queue(fd); });
    function queue(data) {
      window.dtlxOffline.enqueue(form.getAttribute('action') || location.href, data).then(function () {
        restore();
        var note = document.createElement('div'); note.className = 'at-note warn'; note.setAttribute('role', 'status');
        note.textContent = 'Chưa có mạng: điểm danh đã được lưu tạm trên máy và sẽ tự gửi khi có mạng trở lại. Bạn có thể rời trang.';
        form.parentNode.insertBefore(note, form); note.scrollIntoView({ block: 'center' });
      }, function () { restore(); window.dtlxDialog.alert('Không lưu tạm được. Hãy thử lại khi có mạng.'); });
    }
  });
})();
