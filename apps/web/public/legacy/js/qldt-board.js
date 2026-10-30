(function () {
  'use strict';
  var dataEl = document.getElementById('dtlx-bd-data');
  var root = document.getElementById('dtlx-bd');
  var dialog = document.getElementById('dtlx-bd-dialog');
  if (!dataEl || !root || !dialog) return;
  var cfg;
  try { cfg = JSON.parse(dataEl.textContent); } catch (e) { return; }
  var form = document.getElementById('dtlx-bd-form');
  var searchEl = document.getElementById('dtlx-bd-search');
  var studentEl = document.getElementById('dtlx-bd-student');
  var progressEl = document.getElementById('dtlx-bd-progress');
  var catEl = document.getElementById('dtlx-bd-cat');
  var durEl = document.getElementById('dtlx-bd-dur');
  var teacherEl = document.getElementById('dtlx-bd-teacher');
  var timeEl = document.getElementById('dtlx-bd-time');
  var vehicleEl = document.getElementById('dtlx-bd-vehicle');
  var statusEl = document.getElementById('dtlx-bd-status');
  var whereEl = document.getElementById('dtlx-bd-where');
  var saveEl = document.getElementById('dtlx-bd-save');
  var token = cfg.operation_token, busy = false;
  var STEPS = ['sa_hinh', 'duong_truong', 'thi_thu'];

  function el(tag, text, value) { var n = document.createElement(tag); if (text != null) n.textContent = text; if (value != null) n.value = value; return n; }
  function mins(t) { var m = /^(\d{2}):(\d{2})$/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; }
  function clock(n) { return (n < 10 * 60 ? '0' : '') + Math.floor(n / 60) + ':' + (n % 60 < 10 ? '0' : '') + (n % 60); }
  function fmt(d) { var p = d.split('-'); return p[2] + '/' + p[1] + '/' + p[0]; }
  function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd'); }
  function say(text, kind) { statusEl.textContent = text || ''; statusEl.className = 'dtlx-sb-status' + (kind ? ' is-' + kind : ''); }
  function teacherName(id) { var t = cfg.teachers.filter(function (x) { return x.id === +id; })[0]; return t ? t.name : ''; }
  function studentById(id) { return cfg.students.filter(function (s) { return s.id === +id; })[0]; }

  function fillStudents() {
    var q = norm(searchEl.value), keep = studentEl.value;
    studentEl.textContent = '';
    cfg.students.filter(function (s) { return !q || norm(s.name).indexOf(q) >= 0; }).slice(0, 200).forEach(function (s) {
      studentEl.appendChild(el('option', s.name + (s.active ? '' : ' (chưa duyệt hồ sơ)'), s.id));
    });
    if (keep && studentEl.querySelector('option[value="' + keep + '"]')) studentEl.value = keep;
    else if (studentEl.options.length === 1) studentEl.selectedIndex = 0;
    onStudent();
  }

  function progressText(s) {
    if (!s || !s.prog) return '';
    var names = { sa_hinh: 'Sa hình', duong_truong: 'DAT', thi_thu: 'Thi thử' }, out = [];
    STEPS.forEach(function (k) { var p = s.prog[k]; if (p) out.push(names[k] + ' ' + p.have + '/' + p.need + ' ' + p.unit); });
    return out.length ? 'Tiến độ: ' + out.join(' · ') : '';
  }

  function onStudent() {
    var s = studentById(studentEl.value);
    progressEl.textContent = progressText(s);
    var current = catEl.value, want = '';
    if (s && s.prog) STEPS.forEach(function (k) { if (!want && s.prog[k] && s.prog[k].have < s.prog[k].need) want = k; });
    if (want && (!current || catEl.dataset.auto === '1')) { catEl.value = want; catEl.dataset.auto = '1'; }
    fillVehicles();
  }

  function fillVehicles() {
    var s = studentById(studentEl.value), hang = s ? (cfg.class_hang[s.class_id] || '') : '';
    var a = mins(timeEl.value), b = a === null ? null : a + (+durEl.value);
    var keep = vehicleEl.value;
    vehicleEl.textContent = '';
    cfg.vehicles.forEach(function (v) {
      if (v.hang && v.hang.length && hang && v.hang.indexOf(hang) < 0) return;
      var taken = a !== null && cfg.sessions.some(function (x) { return x.vehicle === v.id && a < x.b && b > x.a; });
      if (taken) return;
      vehicleEl.appendChild(el('option', v.name, v.id));
    });
    if (!vehicleEl.options.length) vehicleEl.appendChild(el('option', '— Không còn xe phù hợp —', ''));
    else if (keep && vehicleEl.querySelector('option[value="' + keep + '"]')) vehicleEl.value = keep;
  }

  function open(teacher, time) {
    form.reset(); say('', '');
    catEl.textContent = '';
    Object.keys(cfg.categories).forEach(function (k) { catEl.appendChild(el('option', cfg.categories[k], k)); });
    catEl.dataset.auto = '1';
    teacherEl.textContent = '';
    cfg.teachers.forEach(function (t) { teacherEl.appendChild(el('option', 'GV ' + t.name, t.id)); });
    teacherEl.value = String(teacher);
    timeEl.value = time;
    whereEl.textContent = 'Ngày ' + fmt(cfg.date);
    searchEl.value = '';
    fillStudents();
    if (dialog.showModal) { if (!dialog.open) dialog.showModal(); } else dialog.setAttribute('open', '');
    searchEl.focus();
  }

  function closeDialog() { if (dialog.close) dialog.close(); else dialog.removeAttribute('open'); }

  root.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('.dtlx-bd-cell.is-free') : null;
    if (!b) return;
    open(b.parentNode.getAttribute('data-teacher'), b.getAttribute('data-time'));
  });
  Array.prototype.forEach.call(dialog.querySelectorAll('[data-bd-close]'), function (b) { b.addEventListener('click', closeDialog); });
  dialog.addEventListener('click', function (e) { if (e.target === dialog) closeDialog(); });
  searchEl.addEventListener('input', fillStudents);
  studentEl.addEventListener('change', onStudent);
  catEl.addEventListener('change', function () { catEl.dataset.auto = '0'; });
  timeEl.addEventListener('change', fillVehicles);
  durEl.addEventListener('change', fillVehicles);

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (busy) return;
    var s = studentById(studentEl.value);
    if (!s) { say('Chọn học viên.', 'error'); return; }
    var a = mins(timeEl.value);
    if (a === null) { say('Nhập giờ bắt đầu hợp lệ.', 'error'); return; }
    var b = a + (+durEl.value);
    if (b > 23 * 60 + 59) { say('Buổi học phải kết thúc trong ngày.', 'error'); return; }
    if (!vehicleEl.value) { say('Chưa có xe phù hợp vào giờ này. Chọn giờ hoặc thời lượng khác.', 'error'); return; }
    busy = true; saveEl.disabled = true; say('Đang lưu lịch...', '');
    var body = new URLSearchParams();
    var fields = { calendar_action: 'save', dtlx_qldt_csrf: cfg.csrf, operation_token: token, id: '', revision: '', lop_id: s.class_id, loai: 'Thực hành', ngay: cfg.date, gio_bat_dau: clock(a), gio_ket_thuc: clock(b),
      giao_vien_id: teacherEl.value, xe_id: vehicleEl.value, noi_dung: cfg.categories[catEl.value] || '', hang_muc: catEl.value, hoc_vien_id: s.id, san_tap: cfg.class_loc[s.class_id] || '', so_km: 0 };
    Object.keys(fields).forEach(function (k) { body.set(k, fields[k]); });
    fetch(cfg.endpoint, { method: 'POST', credentials: 'same-origin', headers: { 'Accept': 'application/json' }, body: body })
      .then(function (r) { return r.json().catch(function () { return { success: false, data: { message: 'Không nhận được phản hồi từ máy chủ.' } }; }); })
      .then(function (res) {
        busy = false; saveEl.disabled = false;
        if (res.success) { if (res.data && res.data.operation_token) token = res.data.operation_token; say('Đã xếp lịch.', 'ok'); setTimeout(function () { window.location.reload(); }, 500); return; }
        say((res.data && res.data.message) || 'Không lưu được lịch.', 'error');
      })
      .catch(function () { busy = false; saveEl.disabled = false; say('Không kết nối được máy chủ. Hãy kiểm tra mạng rồi thử lại.', 'error'); });
  });
})();
