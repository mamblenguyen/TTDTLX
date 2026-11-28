(function () {
  'use strict';
  var dataEl = document.getElementById('dtlx-sb-data');
  var statusEl = document.getElementById('dtlx-sb-status');
  if (!dataEl) return;
  var cfg;
  try { cfg = JSON.parse(dataEl.textContent); } catch (e) { return; }
  var root = document.getElementById('dtlx-sb');
  var dialog = document.getElementById('dtlx-sb-dialog');
  var dateEl = document.getElementById('dtlx-sb-date');
  var listStatusEl = document.getElementById('dtlx-sb-liststatus');
  var slotsEl = document.getElementById('dtlx-sb-slots');
  var confirmEl = document.getElementById('dtlx-sb-confirm');
  var summaryEl = document.getElementById('dtlx-sb-summary');
  var durationEl = document.getElementById('dtlx-sb-duration');
  var picked = null, selectedDate = '', hintTime = '', token = cfg.operation_token, busy = false;

  function fmt(date) { var p = date.split('-'); return p[2] + '/' + p[1] + '/' + p[0]; }
  function say(text, kind, onList) { var n = onList ? listStatusEl : statusEl; if (!n) return; n.textContent = text || ''; n.className = 'dtlx-sb-status' + (kind ? ' is-' + kind : ''); }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function category() { var r = document.querySelector('input[name="dtlx_sb_cat"]:checked'); return r ? r.value : ''; }
  function minutes(t) { var m = /^(\d{2}):(\d{2})$/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; }
  function openDialog() { if (!dialog || dialog.open) return; if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', ''); }
  function closeDialog() { if (!dialog) return; if (dialog.close) dialog.close(); else dialog.removeAttribute('open'); }
  function inRange(day) { return day >= cfg.today && day <= cfg.until; }

  function post(fields) {
    var body = new URLSearchParams();
    body.set('dtlx_qldt_csrf', cfg.csrf);
    Object.keys(fields).forEach(function (k) { body.set(k, fields[k]); });
    return fetch(cfg.endpoint, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Requested-With': 'XMLHttpRequest' }, body: body.toString() })
      .then(function (res) { return res.json().catch(function () { return { success: false, data: { message: 'Máy chủ trả về dữ liệu không hợp lệ.' } }; }); });
  }

  function reset() { picked = null; if (confirmEl) confirmEl.hidden = true; }

  function loadSlots() {
    if (!slotsEl) return;
    slotsEl.textContent = '';
    if (!selectedDate) return;
    var cat = category();
    if (!cat) { say('Chọn nội dung muốn học trước.', 'error'); return; }
    say('Đang tìm khung giờ trống...', '');
    var requestDate = selectedDate;
    post({ calendar_action: 'sb_slots', hang_muc: cat, ngay: selectedDate, duration: durationEl ? durationEl.value : cfg.default_duration }).then(function (res) {
      if (requestDate !== selectedDate) return;
      if (!res.success) { say((res.data && res.data.message) || 'Không tải được khung giờ.', 'error'); return; }
      say('', '');
      renderSlots(res.data);
    }).catch(function () { say('Không kết nối được máy chủ. Hãy thử lại.', 'error'); });
  }

  // Bang gio theo giao vien (dung cho ca dang ky va doi gio). onPick(slot, button) khi bam o trong.
  function renderTable(box, data, day, hint, onPick) {
    box.textContent = '';
    var head = el('h4', '', 'Giờ còn trống ngày ' + fmt(day));
    head.tabIndex = -1;
    box.appendChild(head);
    if (cfg.busy[day]) box.appendChild(el('p', 'dtlx-sb-busy', 'Bạn đã có: ' + cfg.busy[day].join('; ')));
    var teachers = data.teachers || [], rows = data.rows || [];
    if (!teachers.length || !rows.length) { box.appendChild(el('p', 'dtlx-sb-note', data.message || 'Không còn khung giờ trống.')); focusSlots(head, null); return; }
    if (!data.slots || !data.slots.length) box.appendChild(el('p', 'dtlx-sb-note', data.message || 'Không còn khung giờ trống.'));
    var want = minutes(hint), target = null;
    var table = el('div', 'dtlx-sb-table'); table.setAttribute('role', 'table'); table.style.setProperty('--sb-cols', teachers.length);
    var hr = el('div', 'dtlx-sb-tr dtlx-sb-thead'); hr.setAttribute('role', 'row');
    hr.appendChild(el('div', 'dtlx-sb-th dtlx-sb-corner', 'Giờ'));
    teachers.forEach(function (t) { var th = el('div', 'dtlx-sb-th', 'GV ' + t.name); th.setAttribute('role', 'columnheader'); hr.appendChild(th); });
    table.appendChild(hr);
    rows.forEach(function (r) {
      var tr = el('div', 'dtlx-sb-tr'); tr.setAttribute('role', 'row');
      if (want !== null && minutes(r.start) <= want && want < minutes(r.end)) { tr.classList.add('is-hint'); target = tr; }
      tr.appendChild(el('div', 'dtlx-sb-time', r.start + '–' + r.end));
      teachers.forEach(function (t) {
        var c = (r.cells && r.cells[t.id]) || { ok: false, reason: '' };
        var td = el('div', 'dtlx-sb-td'); td.setAttribute('role', 'cell');
        if (c.ok) {
          // Sân thô: ô của buổi nhóm đã có, còn chỗ → ghi rõ để học viên biết sẽ học chung
          var b = el('button', 'dtlx-sb-pick' + (c.group ? ' is-group' : ''), c.group ? 'Ghép nhóm · còn ' + c.seats + ' chỗ' : c.night ? 'Trống · tối' : 'Trống'); b.type = 'button';
          b.setAttribute('aria-label', 'Chọn ' + r.start + ' đến ' + r.end + ', giáo viên ' + t.name + (c.group ? ', ghép vào buổi nhóm còn ' + c.seats + ' chỗ' : ''));
          var slot = { teacher: t.id, teacher_name: t.name, vehicle: c.vehicle, vehicle_name: c.vehicle_name, date: day, start: r.start, end: r.end, night: !!c.night };
          b.onclick = function () { Array.prototype.forEach.call(box.querySelectorAll('.dtlx-sb-pick'), function (x) { x.classList.remove('is-selected'); }); b.classList.add('is-selected'); onPick(slot); };
          td.appendChild(b);
        } else {
          td.classList.add('is-off'); td.appendChild(el('span', '', c.reason || '—'));
        }
        tr.appendChild(td);
      });
      table.appendChild(tr);
    });
    box.appendChild(table);
    if (want !== null && !target) box.insertBefore(el('p', 'dtlx-sb-busy', 'Giờ ' + hint + ' không còn trống. Xem các giờ khác trong bảng:'), table);
    focusSlots(head, target);
  }

  function renderSlots(data) { renderTable(slotsEl, data, selectedDate, hintTime, choose); }

  function focusSlots(head, row) {
    var node = row || head;
    if (node.scrollIntoView) node.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function choose(slot) {
    picked = slot;
    var item = cfg.items[category()];
    summaryEl.textContent = (item ? item.name : '') + ' · ' + fmt(slot.date) + ' · ' + slot.start + '–' + slot.end + ' · GV ' + slot.teacher_name + ' · Xe ' + slot.vehicle_name;
    confirmEl.hidden = false;
    confirmEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  // ---- Doi gio 1 buoi thuc hanh ----
  var mDialog = document.getElementById('dtlx-sbm-dialog');
  var mDate = document.getElementById('dtlx-sbm-date');
  var mSlots = document.getElementById('dtlx-sbm-slots');
  var mConfirm = document.getElementById('dtlx-sbm-confirm');
  var mSummary = document.getElementById('dtlx-sbm-summary');
  var mStatus = document.getElementById('dtlx-sbm-status');
  var mSource = 0, mPicked = null, mDay = '';
  function mSay(text, kind) { if (!mStatus) return; mStatus.textContent = text || ''; mStatus.className = 'dtlx-sb-status' + (kind ? ' is-' + kind : ''); }
  function mReset() { mPicked = null; if (mConfirm) mConfirm.hidden = true; }
  function mLoad() {
    if (!mSlots || !mSource) return;
    mSlots.textContent = '';
    if (!mDay) return;
    if (!inRange(mDay)) { mSay('Chỉ đổi được từ ' + fmt(cfg.today) + ' đến ' + fmt(cfg.until) + '.', 'error'); return; }
    mSay('Đang tìm khung giờ trống...', '');
    var asked = mDay;
    post({ calendar_action: 'sb_move_slots', source_session_id: mSource, ngay: mDay }).then(function (res) {
      if (asked !== mDay) return;
      if (!res.success) { mSay((res.data && res.data.message) || 'Không tải được khung giờ.', 'error'); return; }
      mSay('', '');
      renderTable(mSlots, res.data, mDay, '', function (slot) {
        mPicked = slot;
        mSummary.textContent = 'Đổi sang ' + fmt(slot.date) + ' · ' + slot.start + '–' + slot.end + ' · GV ' + slot.teacher_name + ' · Xe ' + slot.vehicle_name;
        mConfirm.hidden = false;
        mConfirm.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
    }).catch(function () { mSay('Không kết nối được máy chủ. Hãy thử lại.', 'error'); });
  }
  function openMove(id, day) {
    var m = cfg.moves && cfg.moves[id];
    if (!m || !mDialog) return;
    mSource = id; mReset(); mSlots.textContent = ''; mSay('', '');
    document.getElementById('dtlx-sbm-current').textContent = m.label;
    mDay = day || (m.date >= cfg.today ? m.date : cfg.today);
    if (mDate) mDate.value = mDay;
    if (mDialog.showModal) { if (!mDialog.open) mDialog.showModal(); } else mDialog.setAttribute('open', '');
    mLoad();
  }
  if (mDialog) {
    if (mDate) mDate.addEventListener('change', function () { mReset(); mDay = mDate.value; if (!mDay) { mSlots.textContent = ''; return; } mLoad(); });
    Array.prototype.forEach.call(mDialog.querySelectorAll('[data-sbm-close]'), function (b) { b.addEventListener('click', function () { if (mDialog.close) mDialog.close(); else mDialog.removeAttribute('open'); }); });
    mDialog.addEventListener('click', function (e) { if (e.target === mDialog && mDialog.close) mDialog.close(); });
    mDialog.addEventListener('close', function () { mReset(); mSay('', ''); });
    document.getElementById('dtlx-sbm-cancel').addEventListener('click', mReset);
    mConfirm.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!mPicked || busy) return;
      busy = true; mSay('Đang gửi đề nghị...', '');
      var sub = mConfirm.querySelector('button[type=submit]'); if (sub) sub.disabled = true;
      post({ calendar_action: 'sb_move', source_session_id: mSource, slot: [mPicked.teacher, mPicked.vehicle, mPicked.date, mPicked.start, mPicked.end].join('|'), reason: mConfirm.elements.reason.value, operation_token: token }).then(function (res) {
        busy = false; if (sub) sub.disabled = false;
        if (res.success) { mSay('Đã gửi đề nghị đổi giờ. Giáo viên rồi quản lý sẽ duyệt, lịch cũ được giữ cho đến khi duyệt xong.', 'ok'); setTimeout(function () { window.location.reload(); }, 1400); return; }
        mSay((res.data && res.data.message) || 'Không gửi được đề nghị.', 'error'); mLoad();
      }).catch(function () { busy = false; if (sub) sub.disabled = false; mSay('Không kết nối được máy chủ. Hãy kiểm tra mạng rồi thử lại.', 'error'); });
    });
  }

  // Duoc lich chinh goi khi hoc vien bam vao ngay (thang) hoac o gio (tuan/ngay), hoac nut "Doi gio hoc".
  // Nút "Xin đổi giờ" đặt ở nơi khác trong trang (biểu ngữ hôm nay, danh sách buổi sắp tới)
  document.addEventListener('click', function (e) { var t = e.target.closest && e.target.closest('[data-dtlx-move]'); if (t) { e.preventDefault(); openMove(String(t.getAttribute('data-dtlx-move')), ''); } });

  window.dtlxSelfBook = {
    move: function (id, day) { openMove(String(id), day); },
    pick: function (day, time) {
      openDialog();
      if (!slotsEl) return;
      if (!document.querySelector('input[name="dtlx_sb_cat"]:checked')) { say('Hiện chưa có nội dung nào đặt giờ được. Xem ghi chú ở mục "Nội dung muốn học".', 'error'); return; }
      if (dateEl) dateEl.value = day;
      if (!inRange(day)) { selectedDate = ''; slotsEl.textContent = ''; say('Chỉ đặt được từ ' + fmt(cfg.today) + ' đến ' + fmt(cfg.until) + '.', 'error'); return; }
      selectedDate = day; hintTime = time || ''; reset(); loadSlots();
    }
  };

  if (confirmEl) {
    confirmEl.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!picked || busy) return;
      busy = true; say('Đang gửi đề nghị...', '');
      var submit = confirmEl.querySelector('button[type=submit]'); if (submit) submit.disabled = true;
      post({ calendar_action: 'sb_book', hang_muc: category(), slot: [picked.teacher, picked.vehicle, picked.date, picked.start, picked.end].join('|'), reason: confirmEl.elements.reason.value, operation_token: token }).then(function (res) {
        busy = false; if (submit) submit.disabled = false;
        if (res.success) { say('Đã gửi đề nghị. Giáo viên rồi quản lý sẽ duyệt, bạn sẽ nhận thông báo.', 'ok'); setTimeout(function () { window.location.reload(); }, 1200); return; }
        say((res.data && res.data.message) || 'Không gửi được đề nghị.', 'error'); loadSlots();
      }).catch(function () { busy = false; if (submit) submit.disabled = false; say('Không kết nối được máy chủ. Hãy kiểm tra mạng rồi thử lại.', 'error'); });
    });
    document.getElementById('dtlx-sb-cancel').addEventListener('click', reset);
  }

  Array.prototype.forEach.call(document.querySelectorAll('input[name="dtlx_sb_cat"]'), function (r) { r.addEventListener('change', function () { reset(); loadSlots(); }); });
  if (durationEl) durationEl.addEventListener('change', function () { reset(); loadSlots(); });
  if (dateEl) dateEl.addEventListener('change', function () {
    reset(); hintTime = ''; selectedDate = '';
    if (!dateEl.value || !inRange(dateEl.value)) { slotsEl.textContent = ''; say('Chỉ đặt được từ ' + fmt(cfg.today) + ' đến ' + fmt(cfg.until) + '.', 'error'); return; }
    selectedDate = dateEl.value; loadSlots();
  });
  if (dialog) {
    Array.prototype.forEach.call(dialog.querySelectorAll('[data-sb-close]'), function (b) { b.addEventListener('click', closeDialog); });
    dialog.addEventListener('click', function (e) { if (e.target === dialog) closeDialog(); });
    dialog.addEventListener('close', function () { reset(); say('', ''); });
  }

  Array.prototype.forEach.call(document.querySelectorAll('[data-sb-withdraw]'), function (b) {
    b.addEventListener('click', function () {
      if (busy) return;
      window.dtlxDialog.confirm('Rút đề nghị này?', { title: 'Rút đề nghị', confirmText: 'Rút đề nghị' }).then(function (ok) {
        if (!ok || busy) return;
        busy = true; b.disabled = true;
        post({ calendar_action: 'sb_withdraw', request_id: b.getAttribute('data-sb-withdraw'), operation_token: token }).then(function (res) {
          busy = false;
          if (res.success) { say('Đã rút đề nghị.', 'ok', true); setTimeout(function () { window.location.reload(); }, 1200); return; }
          b.disabled = false; say((res.data && res.data.message) || 'Không rút được đề nghị.', 'error', true);
        }).catch(function () { busy = false; b.disabled = false; say('Không kết nối được máy chủ.', 'error', true); });
      });
    });
  });
})();
