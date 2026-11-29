(function (global) {
    'use strict';
    // Local calendar dates avoid UTC conversions shifting a Vietnamese calendar day.
    function parseDate(value) { var a = value.split('-').map(Number); return new Date(a[0], a[1] - 1, a[2], 12); }
    function key(date) { return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0'); }
    function addDays(value, n) { var d = parseDate(value); d.setDate(d.getDate() + n); return key(d); }
    function addMonths(value, n) { var d = parseDate(value), day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return key(d); }
    function weekStart(value) { var d = parseDate(value); return addDays(value, -((d.getDay() + 6) % 7)); }
    function minutes(time) { if (!/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(time || '')) return null; var a = time.split(':').map(Number); return a[0] * 60 + a[1]; }
    function clock(n) { if (n < 0 || n >= 1440) return null; return String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0'); }
    function shift(event, date, time) { var start = minutes(event.start), end = minutes(event.end), next = time ? minutes(time) : start; if (start === null || end === null || next === null || end <= start || next + end - start >= 1440) return null; return {ngay: date, gio_bat_dau: clock(next), gio_ket_thuc: clock(next + end - start)}; }
    global.dtlxCalendarDates = {key: key, addDays: addDays, addMonths: addMonths, weekStart: weekStart, minutes: minutes, clock: clock, shift: shift};
    if (typeof document === 'undefined') return;
    function ready() {
        var root = document.getElementById('dtlx-calendar'), source = document.getElementById('dtlx-calendar-data');
        if (!root || !source) return;
        var cfg = JSON.parse(source.textContent), events = cfg.events, date = cfg.date, view = cfg.initial_view;
        // Đề nghị đặt/đổi giờ đang chờ CHÍNH NGƯỜI XEM duyệt: hiện nổi bật (sọc vàng) đúng ô giờ được đề nghị
        events = events.concat((cfg.pending || []).map(function (p) { return { id: -Number(p.id), pending: true, request_id: p.id, kind: p.kind, date: p.date, start: p.start, end: p.end, type: 'Thực hành', class_name: (p.kind === 'move' ? '⇄ ' : '＋ ') + p.student, content: p.label, teacher_name: p.teacher, vehicle_name: p.vehicle, editable: false, attendance_locked: false }; }));
        var grid = document.getElementById('dtlx-calendar-grid'), dialog = document.getElementById('dtlx-calendar-dialog');
        var form = document.getElementById('dtlx-calendar-form'), confirmDialog = document.getElementById('dtlx-calendar-confirm');
        var status = document.getElementById('dtlx-calendar-status'), error = document.getElementById('dtlx-calendar-error');
        var busy = false, active = null, dragged = null, resizing = false, focusBefore = null;
        var filters = {class_id: cfg.class_filter || '', teacher_id: cfg.teacher_filter || '', vehicle_id: cfg.vehicle_filter || '', type: cfg.type_filter || ''};
        function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
        function button(text, cls) { var n = el('button', cls, text); n.type = 'button'; return n; }
        function display(d) { return parseDate(d).toLocaleDateString('vi-VN'); }
        function matches(e) { return Object.keys(filters).every(function (k) { return !filters[k] || String(e[k]) === String(filters[k]); }); }
        function list(d) { return events.filter(function (e) { return e.date === d && matches(e); }).sort(function (a, b) { return (a.start || '').localeCompare(b.start || '') || a.id - b.id; }); }
        function notice(text, ctx) {
            var dlg = document.createElement('dialog'); dlg.className = 'dtlx-calendar-dialog dtlx-calendar-notice'; dlg.setAttribute('role', 'alertdialog');
            var h = document.createElement('h2'); h.textContent = 'Không thể thực hiện'; var p = document.createElement('p'); p.textContent = text;
            var sg = ctx && ctx.suggest;
            if (sg && ((sg.slots && sg.slots.length) || (sg.teachers && sg.teachers.length && ctx.req.action === 'save'))) {
                var box = document.createElement('div'); box.className = 'dtlx-suggest';
                function offer(label, patch) {
                    var b = document.createElement('button'); b.type = 'button'; b.className = 'dtlx-qldt-btn dtlx-suggest-btn ' + window.DTLX_BTN.base; b.textContent = label;
                    b.addEventListener('click', function () { dlg.close(); request(ctx.req.action, Object.assign({}, ctx.req.data, patch)).then(function () { try { close(); } catch (_) { /* hộp thoại đã đóng */ } }).catch(function () { /* lỗi đã hiện popup */ }); });
                    box.appendChild(b);
                }
                if (sg.slots && sg.slots.length) { var h1 = document.createElement('h3'); h1.textContent = 'Khung giờ gần nhất còn trống (' + display(sg.date) + '):'; box.appendChild(h1); sg.slots.forEach(function (x) { offer('Dùng ' + x.start + '–' + x.end, { gio_bat_dau: x.start, gio_ket_thuc: x.end }); }); }
                if (sg.teachers && sg.teachers.length && ctx.req.action === 'save') { var h2 = document.createElement('h3'); h2.textContent = 'Giáo viên rảnh đúng giờ này:'; box.appendChild(h2); sg.teachers.forEach(function (t) { offer('Đổi sang ' + t.name, { giao_vien_id: String(t.id) }); }); }
                dlg.appendChild(h); dlg.appendChild(p); dlg.appendChild(box);
            }
            var row = document.createElement('div'); row.className = 'dtlx-qldt-form-actions'; var ok = document.createElement('button'); ok.type = 'button'; ok.className = 'dtlx-qldt-btn dtlx-qldt-btn-primary ' + window.DTLX_BTN.primary; ok.textContent = 'Đã hiểu';
            ok.addEventListener('click', function () { dlg.close(); }); dlg.addEventListener('close', function () { dlg.remove(); if (ctx && ctx.onClose) ctx.onClose(); });
            row.appendChild(ok); if (!dlg.contains(h)) { dlg.appendChild(h); dlg.appendChild(p); } dlg.appendChild(row); document.body.appendChild(dlg); dlg.showModal(); ok.focus();
        }
        function message(text, bad, ctx) { status.textContent = text; status.classList.toggle('is-error', !!bad); if (bad && text) notice(text, ctx); }
        function isPastSlot(day, start) { var n = new Date(), t = n.getFullYear() + '-' + ('0' + (n.getMonth() + 1)).slice(-2) + '-' + ('0' + n.getDate()).slice(-2); return day < t || (day === t && start < ('0' + n.getHours()).slice(-2) + ':' + ('0' + n.getMinutes()).slice(-2)); }
        function showModal(modal) { modal.showModal(); }
        function close() { dialog.close(); if (focusBefore && focusBefore.isConnected) focusBefore.focus(); }
        function fillSelect(name, items, value, empty, fallback) {
            var select = form.elements[name]; select.replaceChildren();
            if (empty) select.add(new Option(empty, ''));
            items.forEach(function (item) { if (name === 'xe_id' && item.off) return; select.add(new Option(item.name, item.id)); });
            if (value && !items.some(function (item) { return Number(item.id) === Number(value); })) select.add(new Option(fallback || 'Đang lưu trong buổi học', value));
            select.value = value || '';
        }
        function syncFlow() {
            var practice = form.elements.loai.value === 'Thực hành';
            form.querySelector('[data-flow-practice]').hidden = !practice;
            form.querySelectorAll('[data-flow-theory]').forEach(function (n) { n.hidden = practice; });
            form.querySelector('[data-flow-all]').hidden = practice;
            if (practice) { form.elements.grp_mode.value = 'pick'; form.elements.phong.value = ''; } else { form.elements.hang_muc.value = ''; }
            renderPick();
        }
        var progLabels = { san_tho: 'sân thô', duong_truong: 'DAT', ban_dem: 'đêm', xe_tu_dong: 'xe tự động', xe_tai: 'xe tải', sa_hinh: 'sa hình', thi_thu: 'thi thử' };
        function fmt(n) { return String(Math.round(Number(n) * 100) / 100).replace('.', ','); }
        function progressText(s, type) {
            if (type !== 'Thực hành') return 'đã học ' + ((s.done && s.done[type]) || 0) + ' buổi';
            var cat = form.elements.hang_muc.value, keys = { duong_truong: ['duong_truong', 'ban_dem', 'xe_tu_dong', 'xe_tai'], san_tho: ['san_tho'], sa_hinh: ['sa_hinh'], thi_thu: ['thi_thu'] }[cat] || ['duong_truong', 'sa_hinh'];
            var parts = keys.filter(function (k) { return s.prog && s.prog[k]; }).map(function (k) { var p = s.prog[k]; return progLabels[k] + ' ' + fmt(p.have) + '/' + fmt(p.need) + ' ' + p.unit + (p.have >= p.need ? ' ✓' : ''); });
            return parts.length ? parts.join(' · ') : 'chưa có yêu cầu thực hành';
        }
        var adjusting = false, freeTimer = null;
        function updateFreeTeachers() {
            var box = form.querySelector('[data-free-teachers]');
            if (!box || !cfg.admin) return;
            clearTimeout(freeTimer);
            freeTimer = setTimeout(function () {
                var d = form.elements.ngay.value, s = form.elements.gio_bat_dau.value, e = form.elements.gio_ket_thuc.value;
                if (!d || !s || !e || s >= e) { box.hidden = true; return; }
                var body = new URLSearchParams({calendar_action: 'free_teachers', dtlx_qldt_csrf: cfg.csrf, ngay: d, gio_bat_dau: s, gio_ket_thuc: e, id: form.elements.id.value || '', lop_id: form.elements.lop_id.value || '', loai: form.elements.loai.value || ''});
                fetch(cfg.endpoint, {method: 'POST', credentials: 'same-origin', body: body, headers: {'Accept': 'application/json'}}).then(function (r) { return r.json(); }).then(function (res) {
                    if (!res.success) { box.hidden = true; return; }
                    // Danh dau ngay trong o chon: giao vien ban bi mo + ghi ly do; khong con hang nut "Dang ranh" thua.
                    var list = res.data.teachers || [], sel = form.elements.giao_vien_id, byId = {};
                    list.forEach(function (t) { byId[String(t.id)] = t; });
                    Array.from(sel.options).forEach(function (o) {
                        if (!o.value) return;
                        if (!o.dataset.name) o.dataset.name = o.text;
                        var t = byId[o.value], busy = t && !t.free;
                        o.text = o.dataset.name + (busy ? ' — bận (' + t.reason + ')' : (t ? ' — rảnh' : ''));
                        o.disabled = !!busy && String(sel.value) !== o.value;
                    });
                    box.hidden = true;
                }).catch(function () { box.hidden = true; });
            }, 350);
        }
        function pickedIds() { return Array.from(form.querySelectorAll('[data-flow-list] input:checked')).map(function (n) { return n.value; }); }
        function renderPick(selected) {
            var list = form.querySelector('[data-flow-list]'), wrap = form.querySelector('[data-flow-pick]');
            var keep = selected || pickedIds(), pick = form.elements.grp_mode.value === 'pick';
            wrap.hidden = !pick; list.replaceChildren();
            var classId = Number(form.elements.lop_id.value) || 0, type = form.elements.loai.value;
            (cfg.students || []).filter(function (s) { return classId && Number(s.class_id) === classId; }).forEach(function (s) {
                var l = document.createElement('label'), c = document.createElement('input');
                c.type = 'checkbox'; c.value = s.id; c.checked = keep.indexOf(String(s.id)) >= 0;
                l.appendChild(c); l.appendChild(document.createTextNode(' ' + s.name + ' · ' + progressText(s, type)));
                list.appendChild(l);
            });
            if (pick && !list.children.length) list.textContent = 'Lớp chưa có học viên.';
        }
        function updateCsv() { form.elements.participants_csv.value = form.elements.grp_mode.value === 'pick' ? pickedIds().join(',') : ''; }
        function reorderTeachers() {
            var sel = form.elements.giao_vien_id, cur = sel.value;
            var c = cfg.classes.find(function (x) { return Number(x.id) === Number(form.elements.lop_id.value); });
            var pref = c ? ((form.elements.loai.value === 'Thực hành' ? c.teachers_th : c.teachers_lt) || []).map(Number) : [];
            if (!pref.length) return;
            var all = Array.from(sel.options).filter(function (o) { return o.value; }).map(function (o) { return {id: o.value, name: o.dataset.name || o.text}; });
            // Lop da khai giao vien: chi hien giao vien cua lop (giu nguoi dang chon khi sua buoi cu de khong mat du lieu).
            var mine = all.filter(function (t) { return pref.indexOf(Number(t.id)) >= 0 || String(t.id) === String(cur); });
            sel.replaceChildren(new Option('— Chọn giáo viên —', ''));
            mine.forEach(function (t) { sel.add(new Option(t.name, t.id)); });
            sel.value = cur;
            updateFreeTeachers();
        }
        function updateDefaults() {
            if (active) { reorderTeachers(); return; }
            var c = cfg.classes.find(function (x) { return Number(x.id) === Number(form.elements.lop_id.value); });
            if (c && cfg.admin) form.elements.giao_vien_id.value = (form.elements.loai.value === 'Thực hành' ? c.practice_teacher : c.theory_teacher) || '';
            if (!cfg.admin && cfg.teachers[0]) form.elements.giao_vien_id.value = cfg.teachers[0].id;
            reorderTeachers();
            if (c) form.elements.san_tap.value = c.location || '';
            form.elements.xe_id.required = form.elements.loai.value === 'Thực hành';
        }
        function syncFlowInit() { var keep = window.__dtlxPick || []; var practice = form.elements.loai.value === 'Thực hành'; form.querySelectorAll('[data-flow-practice]').forEach(function (n) { n.hidden = !practice; }); form.querySelectorAll('[data-flow-theory]').forEach(function (n) { n.hidden = practice; }); form.querySelector('[data-flow-all]').hidden = practice; if (practice) { form.elements.grp_mode.value = 'pick'; form.elements.phong.value = ''; } else { form.elements.hang_muc.value = ''; } renderPick(keep); window.__dtlxPick = null; }
        function open(event, day, time) {
            if (busy) return;
            if (!event && cfg.student) { if (cfg.selfbook && window.dtlxSelfBook) window.dtlxSelfBook.pick(day, time || ''); return; }
            focusBefore = document.activeElement; active = event || null; form.reset(); error.textContent = '';
            var editable = !event ? !cfg.student : event.editable;
            fillSelect('lop_id', cfg.classes, event ? event.class_id : filters.class_id, '— Chọn lớp —', event && event.class_name);
            fillSelect('giao_vien_id', cfg.teachers, event ? event.teacher_id : filters.teacher_id, '— Chọn giáo viên —', event && event.teacher_name);
            fillSelect('xe_id', cfg.vehicles, event ? event.vehicle_id : filters.vehicle_id, '— Không áp dụng —', event && event.vehicle_name);
            form.elements.grp_mode.value = event && event.participants && event.participants.length ? 'pick' : (event && event.type === 'Thực hành' ? 'pick' : 'all');
            window.__dtlxPick = event && event.participants ? event.participants.map(String) : [];
            form.elements.hang_muc.replaceChildren(new Option('— Chọn hạng mục —', ''));
            Object.keys(cfg.practice_categories || {}).forEach(function (k) { form.elements.hang_muc.add(new Option(cfg.practice_categories[k], k)); });
            form.elements.hang_muc.value = event && event.type === 'Thực hành' ? (event.category || '') : '';
            form.elements.phong.value = event && event.type !== 'Thực hành' ? (event.room || '') : '';
            form.elements.id.value = event ? event.id : '';
            form.elements.revision.value = event ? (event.revision || '') : '';
            form.elements.ngay.value = event ? event.date : (day || date);
            form.elements.gio_bat_dau.value = event ? event.start : (time || '08:00');
            form.elements.gio_ket_thuc.value = event ? event.end : (clock(Math.min(minutes(time || '08:00') + 60, 1439)));
            form.elements.loai.value = event ? event.type : (filters.type || 'Lý thuyết');
            form.elements.noi_dung.value = event ? event.content : '';
            form.elements.san_tap.value = event ? event.location : '';
            form.elements.so_km.value = event ? event.distance : 0;
            form.querySelectorAll('input:not([type="hidden"]),select').forEach(function (n) { n.disabled = !editable; });
            var rep = form.querySelector('[data-repeat]'); if (rep) { rep.hidden = !!event || cfg.student; form.elements.lap_tuan.value = '1'; }
            adjusting = false; form.querySelector('[data-adjust-reason]').hidden = true; form.querySelector('[data-adjust-sync]').hidden = true; form.elements.sync_hours.checked = false;
            var adj = root.querySelector('[data-calendar-adjust]'); adj.hidden = !(cfg.admin && event && event.attendance_locked && event.adjust_revision);
            root.querySelector('[data-calendar-save]').textContent = 'Lưu lịch';
            var mv = root.querySelector('[data-calendar-move]'); if (mv) mv.hidden = !(cfg.student && event && cfg.moves && cfg.moves[event.id]);
            var att = root.querySelector('[data-calendar-attendance]');
            att.hidden = !(event && event.attendance_url); att.href = event && event.attendance_url ? event.attendance_url : '#';
            root.querySelector('[data-calendar-save]').hidden = !editable;
            root.querySelector('[data-calendar-delete]').hidden = !event || !editable;
            document.getElementById('dtlx-calendar-dialog-title').textContent = event ? (editable ? 'Chỉnh sửa buổi học' : 'Chi tiết buổi học') : 'Xếp lịch mới';
            document.getElementById('dtlx-calendar-readonly').textContent = event && event.attendance_locked ? 'Buổi đã điểm danh. Ngày, giờ và phân công được giữ nguyên để bảo toàn tiến độ.' : (!editable ? 'Bạn đang xem lịch; không có quyền thay đổi buổi này.' : 'Thay đổi được lưu sau khi kiểm tra quyền và trùng lịch.');
            if (event && event.changed) { var roEl = document.getElementById('dtlx-calendar-readonly'); roEl.textContent = '✱ LỊCH VỪA ĐỔI (' + event.changed.at + (event.changed.by ? ' · bởi ' + event.changed.by : '') + '): ' + event.changed.parts.join('; ') + '. ' + roEl.textContent; roEl.classList.add('dtlx-changed-note'); } else document.getElementById('dtlx-calendar-readonly').classList.remove('dtlx-changed-note');
            if (!event) updateDefaults();
            form.elements.lop_id.value = form.elements.lop_id.value;
            syncFlowInit();
            reorderTeachers();
            updateFreeTeachers();
            form.elements.xe_id.required = form.elements.loai.value === 'Thực hành';
            thSetup(event);
            showModal(dialog);
        }
        /* Tab "Học viên" của buổi lý thuyết chung: xem danh sách, thêm học viên mới, bỏ học viên */
        var th = { id: 0, bound: false, timer: 0, can: false };
        function thEl(sel) { return form.querySelector(sel); }
        function thCall(action, data) {
            var body = new URLSearchParams(data || {}); body.set('calendar_action', action); body.set('dtlx_qldt_csrf', cfg.csrf);
            return fetch(cfg.endpoint, {method: 'POST', credentials: 'same-origin', body: body, headers: {'Accept': 'application/json'}})
                .then(function (r) { return r.json(); }).catch(function () { return {success: false, data: {message: 'Không nhận được phản hồi. Hãy thử lại.'}}; });
        }
        function thMsg(text, bad) { var m = thEl('[data-th-msg]'); m.textContent = text || ''; m.className = 'dtlx-th-msg' + (bad ? ' is-bad' : ''); }
        function thTab(name) {
            form.setAttribute('data-tab', name);
            form.querySelectorAll('[data-th-tab]').forEach(function (b) { b.classList.toggle('is-on', b.getAttribute('data-th-tab') === name); });
            thEl('[data-th-panel]').hidden = name !== 'students';
            if (name === 'students') thLoad();
        }
        function thRender(d) {
            th.can = !!d.canManage;
            var list = thEl('[data-th-list]'); list.replaceChildren();
            thEl('[data-th-count]').textContent = '(' + d.students.length + ')';
            d.students.forEach(function (s) {
                var li = el('li', 'dtlx-th-row'), name = el('span', 'dtlx-th-name', s.name);
                li.appendChild(name); li.appendChild(el('span', 'dtlx-th-flag' + (s.confirmed ? ' is-ok' : ''), s.confirmed ? 'Đã xác nhận' : 'Chưa xác nhận'));
                if (th.can) { var cb = el('button', 'dtlx-qldt-btn dtlx-qldt-btn-sm ' + window.DTLX_BTN.sm, s.confirmed ? 'Bỏ xác nhận' : 'Xác nhận hộ'); cb.type = 'button'; cb.setAttribute('data-th-confirm', s.id); cb.setAttribute('data-on', s.confirmed ? '0' : '1'); li.appendChild(cb); var b = el('button', 'dtlx-qldt-btn dtlx-qldt-btn-sm', 'Bỏ'); b.type = 'button'; b.setAttribute('data-th-remove', s.id); li.appendChild(b); }
                list.appendChild(li);
            });
            if (!d.students.length) list.appendChild(el('li', 'dtlx-th-empty', 'Chưa có học viên nào trong buổi này.'));
            thEl('[data-th-add]').hidden = !th.can;
        }
        function thLoad() { thMsg('Đang tải…'); thCall('th_roster', {id: th.id}).then(function (r) { if (r.success) { thMsg(''); thRender(r.data); } else thMsg(r.data && r.data.message, true); }); }
        function thSearch() {
            var q = thEl('[data-th-q]').value.trim(), box = thEl('[data-th-results]');
            if (!q) { box.replaceChildren(); return; }
            thCall('th_candidates', {id: th.id, q: q}).then(function (r) {
                box.replaceChildren();
                if (!r.success) { thMsg(r.data && r.data.message, true); return; }
                r.data.forEach(function (s) {
                    var li = el('li', 'dtlx-th-row'); li.appendChild(el('span', 'dtlx-th-name', s.name + ' · ' + s.license + (s.phone ? ' · ' + s.phone : '') + (s.hasPlan ? ' · đã có lịch lý thuyết' : '')));
                    var b = el('button', 'dtlx-qldt-btn dtlx-qldt-btn-sm dtlx-qldt-btn-primary ' + window.DTLX_BTN.primarySm, 'Thêm'); b.type = 'button'; b.setAttribute('data-th-pick', s.id); li.appendChild(b); box.appendChild(li);
                });
                if (!r.data.length) box.appendChild(el('li', 'dtlx-th-empty', 'Không có học viên phù hợp (đúng hạng, đang học, chưa có trong buổi).'));
            });
        }
        function thAct(action, data, ok) {
            thMsg('Đang xử lý…');
            thCall(action, Object.assign({id: th.id}, data)).then(function (r) { if (r.success) { thMsg(ok); thRender(r.data); if (action === 'th_add') thSearch(); } else thMsg(r.data && r.data.message, true); });
        }
        function thSetup(event) {
            var jb = root.querySelector('[data-calendar-confirm-join]'), sj = !!(cfg.student && event && event.theory && event.confirm);
            if (jb) {
                jb.hidden = !(sj && event.confirm.state === 'open' && !event.confirm.done); th.joinId = sj ? event.id : 0;
                if (!jb.dataset.bound) {
                    jb.dataset.bound = '1';
                    jb.addEventListener('click', function () {
                        if (busy || !th.joinId) return; jb.disabled = true; error.textContent = '';
                        thCall('th_confirm', {id: th.joinId}).then(function (r) { if (r.success) window.location.reload(); else { jb.disabled = false; error.textContent = (r.data && r.data.message) || 'Chưa xác nhận được.'; } });
                    });
                }
                jb.disabled = false;
            }
            var show = !!(event && event.theory && !cfg.student);
            thEl('[data-th-tabs]').hidden = !show; th.id = show ? event.id : 0;
            if (!th.bound) {
                th.bound = true;
                form.addEventListener('click', function (e) {
                    var t = e.target.closest ? e.target.closest('[data-th-tab],[data-th-remove],[data-th-pick],[data-th-confirm]') : null; if (!t) return;
                    if (t.hasAttribute('data-th-tab')) thTab(t.getAttribute('data-th-tab'));
                    else if (t.hasAttribute('data-th-confirm')) thAct('th_staff_confirm', {student_id: t.getAttribute('data-th-confirm'), on: t.getAttribute('data-on')}, 'Đã cập nhật xác nhận tham gia.');
                    else if (t.hasAttribute('data-th-remove')) { var rid = t.getAttribute('data-th-remove'); confirmChange('Bỏ học viên này khỏi buổi học?').then(function (ok) { if (ok) thAct('th_remove', {student_id: rid}, 'Đã bỏ học viên khỏi buổi.'); }); }
                    else thAct('th_add', {student_id: t.getAttribute('data-th-pick'), only: thEl('[data-th-only]').checked ? '1' : ''}, 'Đã thêm học viên.');
                });
                var q = thEl('[data-th-q]');
                q.addEventListener('input', function () { clearTimeout(th.timer); th.timer = setTimeout(thSearch, 250); });
                q.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); thSearch(); } });
            }
            thEl('[data-th-q]').value = ''; thEl('[data-th-results]').replaceChildren(); thEl('[data-th-only]').checked = false; thEl('[data-th-q]').disabled = false; thEl('[data-th-only]').disabled = false; thMsg('');
            thEl('[data-th-count]').textContent = '';
            thTab('info');
            var grp = form.querySelector('.dtlx-flow-group'), car = form.elements.xe_id && form.elements.xe_id.closest('label');
            if (grp) grp.style.display = show ? 'none' : ''; if (car) car.style.display = show ? 'none' : '';
            if (sj) document.getElementById('dtlx-calendar-readonly').textContent = event.confirm.done ? 'Bạn đã xác nhận tham gia buổi này.' : event.confirm.state === 'open' ? 'Bấm Xác nhận tham gia để báo bạn sẽ đến học (không ảnh hưởng tiến độ).' : 'Buổi học đã kết thúc.';
            if (show) {
                // Buổi lý thuyết: chỉ liệt kê giáo viên dạy lý thuyết (hoặc cả hai); giữ người đang được gán để không mất dữ liệu cũ.
                var sel = form.elements.giao_vien_id, cur = sel.value, type = {};
                (cfg.teachers || []).forEach(function (t) { type[String(t.id)] = t.type || ''; });
                Array.from(sel.options).forEach(function (o) { if (o.value && String(o.value) !== String(cur) && type[o.value] === 'Thực hành') o.remove(); });
                form.elements.lop_id.required = false; form.elements.lop_id.disabled = true; form.elements.loai.disabled = true; form.elements.xe_id.required = false;
                document.getElementById('dtlx-calendar-readonly').textContent = event.editable
                    ? 'Buổi lý thuyết chung (không thuộc lớp nào): sửa ngày, giờ, giáo viên, link/địa điểm tại đây; học viên trong buổi sẽ được báo. Thêm hoặc bỏ học viên ở tab Học viên. Đổi mặc định cho các buổi sau ở Cài đặt → Lịch lý thuyết.'
                    : 'Buổi lý thuyết chung: chỉ văn phòng được sửa. Bạn có thể điểm danh và xem danh sách học viên.';
            }
        }
        function confirmChange(text) {
            return new Promise(function (resolve) {
                var msg = confirmDialog.querySelector('[data-calendar-confirm-message]'); msg.textContent = '';
                (Array.isArray(text) ? text : [text]).forEach(function (part) { if (part && part.hl) { var m = document.createElement('mark'); m.className = 'dtlx-confirm-hl'; m.textContent = part.hl; msg.appendChild(m); } else msg.appendChild(document.createTextNode(String(part))); });
                var yes = confirmDialog.querySelector('[data-confirm-yes]'), no = confirmDialog.querySelector('[data-confirm-no]');
                function finish(ok) { yes.removeEventListener('click', approve); no.removeEventListener('click', reject); confirmDialog.removeEventListener('cancel', cancel); confirmDialog.close(); resolve(ok); }
                function approve() { finish(true); } function reject() { finish(false); } function cancel(e) { e.preventDefault(); finish(false); }
                yes.addEventListener('click', approve); no.addEventListener('click', reject); confirmDialog.addEventListener('cancel', cancel); showModal(confirmDialog);
            });
        }
        async function request(action, data) {
            if (busy) throw new Error('Lịch đang được lưu.');
            busy = true; root.setAttribute('aria-busy', 'true'); form.querySelectorAll('button').forEach(function (b) { b.disabled = true; });
            try {
                var body = new URLSearchParams(data); body.set('calendar_action', action); body.set('dtlx_qldt_csrf', cfg.csrf); body.set('operation_token', cfg.operation_token);
                var response = await fetch(cfg.endpoint, {method: 'POST', credentials: 'same-origin', body: body, headers: {'Accept': 'application/json'}});
                var result;
                try { result = await response.json(); } catch (_) { throw new Error('Không nhận được xác nhận lưu. Hãy tải lại lịch và đối chiếu trước khi thử lại.'); }
                if (!result.success) { var er = new Error((result.data && result.data.message) || 'Không thể lưu lịch.'); er.suggest = result.data && result.data.suggest; er.req = { action: action, data: data }; throw er; }
                cfg.operation_token = result.data.operation_token;
                events = events.filter(function (e) { return Number(e.id) !== Number(result.data.id); });
                if (result.data.event) events.push(result.data.event);
                render(); message(action === 'delete' ? 'Đã hủy buổi và cập nhật lịch.' : 'Đã lưu lịch và cập nhật phân công.');
                if (result.data.repeat) { var rp = result.data.repeat; if (rp.skipped && rp.skipped.length) notice('Đã tạo ' + (rp.created + 1) + ' buổi. Bỏ qua ' + rp.skipped.length + ' buổi do trùng lịch:\n• ' + rp.skipped.slice(0, 5).join('\n• '), { onClose: function () { window.location.reload(); } }); else setTimeout(function () { window.location.reload(); }, 900); }
                return result.data;
            } catch (e) { message(e.message || 'Mất kết nối. Hãy tải lại lịch và đối chiếu trước khi thử lại.', true, e.suggest ? { suggest: e.suggest, req: e.req } : null); throw e; }
            finally { busy = false; root.removeAttribute('aria-busy'); form.querySelectorAll('button').forEach(function (b) { b.disabled = false; }); }
        }
        function pendingButton(event) {
            var b = button('', 'dtlx-schedule-event is-pending'); b.dataset.eventId = event.id;
            b.appendChild(el('span', 'dtlx-pending-time', (event.start || '') + (event.end ? '–' + event.end : '')));
            b.appendChild(el('strong', 'dtlx-pending-name', event.class_name));
            b.appendChild(el('span', 'dtlx-pending-sub', 'CHỜ BẠN DUYỆT · ' + event.content + (event.teacher_name ? ' · GV ' + event.teacher_name : '')));
            b.title = 'Đề nghị ' + (event.kind === 'move' ? 'đổi giờ' : 'đăng ký giờ') + ' của ' + event.class_name.replace(/^[⇄＋] /, '') + ' đang chờ bạn duyệt — bấm để xem và duyệt';
            b.addEventListener('click', function () { var dlg = document.getElementById('dk-' + event.request_id); if (dlg) { if (dlg.showModal) { if (!dlg.open) dlg.showModal(); } else dlg.setAttribute('open', ''); } else window.location.href = cfg.pending_url + '#dk-' + event.request_id; });
            return b;
        }
        function eventButton(event, timeline) {
            if (event.pending) return pendingButton(event);
            var cls = {'Lý thuyết': 'is-learning', 'Thực hành': 'is-teaching', 'Thi': 'is-exam'}[event.type] || 'is-other';
            var b = button((event.start || 'Chưa có giờ') + (event.end ? '–' + event.end : '') + ' · ' + event.class_name, 'dtlx-schedule-event ' + cls);
            b.dataset.eventId = event.id; b.title = [event.type, event.content, event.teacher_name, event.vehicle_name, event.location].filter(Boolean).join(' · ');
            b.setAttribute('aria-label', display(event.date) + ', ' + b.textContent + ', ' + b.title);
            if (event.attendance_locked) b.appendChild(el('span', 'dtlx-calendar-lock', ' · Đã điểm danh'));
            if (event.changed) { b.classList.add('is-changed'); b.appendChild(el('span', 'dtlx-calendar-changed', ' ✱ Vừa đổi')); b.title += (b.title ? ' · ' : '') + 'LỊCH VỪA ĐỔI ' + event.changed.at + (event.changed.by ? ' bởi ' + event.changed.by : '') + ': ' + event.changed.parts.join('; '); }
            var studentMove = !!(cfg.student && cfg.moves && cfg.moves[event.id]);
            b.draggable = !!event.editable || studentMove;
            if (studentMove) b.title += (b.title ? ' · ' : '') + 'Kéo sang ngày/giờ khác để xin đổi giờ (chờ giáo viên và quản lý duyệt)';
            b.addEventListener('click', function () { if (resizing || busy) return; open(event); });
            b.addEventListener('dragstart', function (e) { if (busy || !(event.editable || studentMove) || resizing) { e.preventDefault(); return; } dragged = event; e.dataTransfer.setData('text/plain', String(event.id)); e.dataTransfer.effectAllowed = 'move'; });
            b.addEventListener('dragend', function () { dragged = null; root.querySelectorAll('.is-drop-target').forEach(function (n) { n.classList.remove('is-drop-target'); }); });
            if (timeline && event.editable) {
                var handle = el('span', 'dtlx-calendar-resize'); handle.setAttribute('aria-hidden', 'true'); handle.title = 'Kéo để đổi giờ kết thúc; hoặc mở danh sách lịch để sửa giờ';
                handle.addEventListener('pointerdown', function (e) {
                    if (busy) return; e.preventDefault(); e.stopPropagation(); resizing = true;
                    var y = e.clientY, end = minutes(event.end), targetEnd = end, h = b.style.height;
                    handle.setPointerCapture(e.pointerId);
                    function move(p) { targetEnd = Math.min(1439, Math.max(minutes(event.start) + 30, end + Math.round((p.clientY - y) / 24) * 30)); b.style.height = Math.max(26, (targetEnd - minutes(event.start)) * 0.8) + 'px'; }
                    function finish(p) {
                        handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', finish); handle.removeEventListener('pointercancel', cancel);
                        b.style.height = h; setTimeout(function () { resizing = false; }, 0);
                        if (targetEnd !== end) change(event, {ngay: event.date, gio_bat_dau: event.start, gio_ket_thuc: clock(targetEnd)});
                    }
                    function cancel() { targetEnd = end; finish(); }
                    handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', finish); handle.addEventListener('pointercancel', cancel);
                });
                b.appendChild(handle);
            }
            return b;
        }
        async function change(event, data) {
            if (busy || !event.editable || !data) { if (!data) message('Không thể chuyển buổi qua nửa đêm hoặc buổi chưa có giờ hợp lệ. Hãy mở chi tiết để nhập giờ.', true); return; }
            if (data.ngay === event.date && data.gio_bat_dau === event.start && data.gio_ket_thuc === event.end) return;
            if (isPastSlot(event.date, event.start)) { notice('Buổi học đã diễn ra, không thể đổi ngày giờ.'); return; }
            if (isPastSlot(data.ngay, data.gio_bat_dau)) { notice('Không thể đổi lịch sang thời điểm đã qua. Hãy chọn ngày giờ từ hiện tại trở đi.'); return; }
            var ns = minutes(data.gio_bat_dau), ne = minutes(data.gio_ket_thuc), clash = events.filter(function (o) { var os = minutes(o.start), oe = minutes(o.end); return !o.pending && Number(o.id) !== Number(event.id) && o.date === data.ngay && os !== null && oe !== null && ns < oe && ne > os && ((event.teacher_id && o.teacher_id === event.teacher_id) || (event.vehicle_id && o.vehicle_id === event.vehicle_id)); })[0];
            if (clash) { notice('Trùng lịch: ' + ((event.teacher_id && clash.teacher_id === event.teacher_id) ? 'giáo viên ' + (clash.teacher_name || '') : 'xe ' + (clash.vehicle_name || '')) + ' đã có buổi ' + clash.start + '–' + clash.end + ' (' + (clash.class_name || '') + ') ngày ' + display(clash.date) + '. Hãy chọn khung giờ không chồng lên giờ đó.'); return; }
            if (!await confirmChange(['Đổi buổi ' + event.class_name + ' từ ', { hl: display(event.date) + ' ' + event.start + '–' + event.end }, ' sang ', { hl: display(data.ngay) + ' ' + data.gio_bat_dau + '–' + data.gio_ket_thuc }, '?'])) return;
            try { await request('move', Object.assign({id: event.id, revision: event.revision}, data)); } catch (_) { /* Keep the original event if the server rejects the change. */ }
        }
        function dropTarget(n, day, time, timeline) {
            n.addEventListener('dragover', function (e) { if (dragged && !busy) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; n.classList.add('is-drop-target'); } });
            n.addEventListener('dragleave', function (e) { if (!n.contains(e.relatedTarget)) n.classList.remove('is-drop-target'); });
            n.addEventListener('drop', function (e) {
                e.preventDefault(); e.stopPropagation(); n.classList.remove('is-drop-target'); var event = dragged; dragged = null;
                if (!event) return;
                var hour = time;
                if (timeline) hour = clock(Math.min(1410, Math.max(0, Math.floor((e.clientY - n.getBoundingClientRect().top) / 24) * 30)));
                if (cfg.student) { if (cfg.moves && cfg.moves[event.id] && window.dtlxSelfBook) window.dtlxSelfBook.move(event.id, day, hour); return; }
                change(event, shift(event, day, hour));
            });
        }
        function month() {
            var d = parseDate(date), first = key(new Date(d.getFullYear(), d.getMonth(), 1, 12)), start = weekStart(first);
            var last = key(new Date(d.getFullYear(), d.getMonth() + 1, 0, 12)), end = addDays(weekStart(last), 6);
            var box = el('div', 'dtlx-schedule-grid');
            ['T2','T3','T4','T5','T6','T7','CN'].forEach(function (name) { box.appendChild(el('div', 'dtlx-schedule-weekday', name)); });
            for (var day = start; day <= end; day = addDays(day, 1)) {
                (function (day) {
                    var cell = el('div', 'dtlx-schedule-day' + (day === cfg.today ? ' is-today' : '') + (parseDate(day).getMonth() !== d.getMonth() ? ' is-muted' : ''));
                    var head = button(String(parseDate(day).getDate()), 'dtlx-calendar-date-button'); head.title = 'Xem ngày ' + display(day); head.addEventListener('click', function () { if (busy) return; view = 'day'; navigate(day); }); cell.appendChild(head);
                    if (!cfg.student || (cfg.selfbook && day >= cfg.today && day <= cfg.selfbook)) { var plus = button('+', 'dtlx-calendar-plus'); plus.setAttribute('aria-label', (cfg.student ? 'Đăng ký giờ học ngày ' : 'Xếp lịch ngày ') + display(day)); plus.addEventListener('click', function () { open(null, day); }); cell.appendChild(plus); }
                    var items = el('div','dtlx-calendar-day-events'); list(day).forEach(function (event) { items.appendChild(eventButton(event, false)); }); cell.appendChild(items);
                    cell.addEventListener('click', function (e) { if (e.target === cell || e.target === items) open(null, day); }); dropTarget(cell, day); box.appendChild(cell);
                }(day));
            }
            grid.appendChild(box);
        }
        // Give overlapping bookings distinct horizontal lanes instead of covering each other.
        function lanes(items) {
            var ends = [], placed = [], group = [], groupEnd = -1, groupLanes = 0;
            function flush() { group.forEach(function (p) { p.columns = groupLanes; }); group = []; ends = []; groupLanes = 0; }
            items.forEach(function (e) {
                var start = minutes(e.start), end = minutes(e.end);
                if (start === null || end === null || end <= start) return;
                if (start >= groupEnd) flush();
                var lane = ends.findIndex(function (v) { return v <= start; }); if (lane < 0) lane = ends.length;
                ends[lane] = end; groupLanes = Math.max(groupLanes, lane + 1); groupEnd = Math.max(groupEnd, end);
                var p = {event: e, lane: lane}; group.push(p); placed.push(p);
            }); flush(); return placed;
        }
        function timeline() {
            var start = view === 'day' ? date : weekStart(date), count = view === 'day' ? 1 : 7;
            var headers = el('div', 'dtlx-calendar-time-head'); headers.style.setProperty('--calendar-days', count); headers.appendChild(el('span', '', 'Giờ'));
            var scroll = el('div', 'dtlx-calendar-time-scroll'), body = el('div', 'dtlx-calendar-time-body'); body.style.setProperty('--calendar-days', count);
            var labels = el('div','dtlx-calendar-time-labels');
            for (var i = 0; i < 48; i++) labels.appendChild(el('div','', i % 2 === 0 ? clock(i * 30) : ''));
            body.appendChild(labels);
            for (var j = 0; j < count; j++) {
                (function (day) {
                    var heading = button(parseDate(day).toLocaleDateString('vi-VN', {weekday:'short',day:'2-digit',month:'2-digit'}),''); heading.addEventListener('click', function () { if (busy) return; view = 'day'; navigate(day); }); headers.appendChild(heading);
                    var column = el('div','dtlx-calendar-time-day' + (day === cfg.today ? ' is-today' : ''));
                    for (var t = 0; t < 48; t++) {
                        (function (time) { var slot = button('', 'dtlx-calendar-time-slot'); slot.setAttribute('aria-label', 'Xếp lịch ' + display(day) + ' ' + time); slot.disabled = cfg.student && (!cfg.selfbook || day < cfg.today || day > cfg.selfbook); slot.addEventListener('click', function () { open(null, day, time); }); column.appendChild(slot); }(clock(t * 30)));
                    }
                    var invalid = list(day).filter(function (e) { return minutes(e.start) === null || minutes(e.end) === null || minutes(e.end) <= minutes(e.start); });
                    if (invalid.length) { var warning = el('div','dtlx-calendar-unscheduled'); invalid.forEach(function (e) { warning.appendChild(eventButton(e,false)); }); column.appendChild(warning); }
                    lanes(list(day)).forEach(function (p) {
                        var e = p.event, b = eventButton(e,true); b.style.top = (minutes(e.start) * 0.8) + 'px'; b.style.height = Math.max(26,(minutes(e.end) - minutes(e.start)) * 0.8) + 'px'; b.style.left = (p.lane * 100 / p.columns) + '%'; b.style.width = (100 / p.columns) + '%'; b.classList.add('dtlx-calendar-time-event'); column.appendChild(b);
                    });
                    dropTarget(column,day,null,true); body.appendChild(column);
                }(addDays(start,j)));
            }
            scroll.appendChild(body); var frame = el('div', 'dtlx-calendar-time-frame'); frame.style.setProperty('--calendar-days',count); frame.appendChild(headers); frame.appendChild(scroll); grid.appendChild(frame); headers.style.paddingRight = (scroll.offsetWidth - scroll.clientWidth) + 'px'; scroll.scrollTop = 7 * 60 * 0.8;
        }
        var mobileQuery = window.matchMedia ? window.matchMedia('(max-width: 768px)') : {matches: false};
        function agendaItem(ev) {
            if (ev.pending) { var pb = pendingButton(ev); pb.classList.add('dtlx-agenda-item'); return pb; }
            var cls = {'Lý thuyết': 'is-learning', 'Thực hành': 'is-teaching', 'Thi': 'is-exam'}[ev.type] || 'is-other';
            var b = button('', 'dtlx-agenda-item ' + cls); b.dataset.eventId = ev.id;
            b.appendChild(el('div', 'dtlx-agenda-time', (ev.start || '--') + (ev.end ? '–' + ev.end : '')));
            var body = el('div', 'dtlx-agenda-body');
            body.appendChild(el('strong', '', ev.class_name));
            body.appendChild(el('span', 'dtlx-agenda-type', [ev.type, ev.content].filter(Boolean).join(' · ')));
            var who = [ev.teacher_name ? 'GV: ' + ev.teacher_name : '', ev.vehicle_name ? 'Xe: ' + ev.vehicle_name : ''].filter(Boolean).join(' · '); if (who) body.appendChild(el('span', 'dtlx-agenda-meta', who));
            var extra = []; if (ev.participants && ev.participants.length) extra.push(ev.participants.length + ' học viên'); else if (ev.student_name) extra.push(ev.student_name);
            if (ev.room) extra.push('Phòng ' + ev.room); if (ev.location) extra.push(ev.location);
            if (extra.length) body.appendChild(el('span', 'dtlx-agenda-meta', extra.join(' · ')));
            if (ev.attendance_locked) body.appendChild(el('span', 'dtlx-agenda-lock', 'Đã điểm danh'));
            if (ev.changed) { b.classList.add('is-changed'); body.appendChild(el('span', 'dtlx-agenda-changed', '✱ Vừa đổi (' + ev.changed.at + '): ' + ev.changed.parts.join('; '))); }
            b.appendChild(body);
            b.addEventListener('click', function () { if (busy) return; open(ev); });
            return b;
        }
        var selDay = null;
        function agenda(first, last, force) {
            var wrap = el('div', 'dtlx-agenda'), shown = 0;
            for (var day = first; day <= last; day = addDays(day, 1)) {
                (function (day) {
                    var items = list(day);
                    if (view === 'month' && !force && !items.length) return;
                    shown++;
                    var sec = el('section', 'dtlx-agenda-day' + (day === cfg.today ? ' is-today' : '')), head = el('div', 'dtlx-agenda-head');
                    head.appendChild(el('strong', '', parseDate(day).toLocaleDateString('vi-VN', {weekday: 'long', day: '2-digit', month: '2-digit'})));
                    if (!cfg.student || (cfg.selfbook && day >= cfg.today && day <= cfg.selfbook)) { var plus = button(cfg.student ? '+ Đăng ký giờ' : '+ Xếp lịch', 'dtlx-agenda-add'); plus.addEventListener('click', function () { open(null, day); }); head.appendChild(plus); }
                    sec.appendChild(head);
                    if (!items.length) sec.appendChild(el('p', 'dtlx-agenda-empty', 'Không có lịch'));
                    items.forEach(function (ev) { sec.appendChild(agendaItem(ev)); });
                    wrap.appendChild(sec);
                }(day));
            }
            if (!shown) wrap.appendChild(el('p', 'dtlx-agenda-empty', 'Không có buổi nào trong kỳ này.'));
            grid.appendChild(wrap);
        }
        // Điện thoại: lưới tháng/tuần thu gọn (số ngày + chấm màu theo loại buổi); bấm ngày để xem danh sách buổi của ngày đó bên dưới.
        function mobileCalendar(first, last) {
            var d = parseDate(date), start = view === 'month' ? weekStart(first) : first, end = view === 'month' ? addDays(weekStart(last), 6) : last;
            if (!selDay || selDay < start || selDay > end || (view === 'month' && parseDate(selDay).getMonth() !== d.getMonth())) selDay = (cfg.today >= first && cfg.today <= last) ? cfg.today : (view === 'month' ? first : date);
            var box = el('div', 'dtlx-mcal'), dayBox = el('div', 'dtlx-mcal-day');
            ['T2','T3','T4','T5','T6','T7','CN'].forEach(function (name) { box.appendChild(el('div', 'dtlx-mcal-wd', name)); });
            function showDay() {
                dayBox.replaceChildren();
                var saved = view; agenda(selDay, selDay, true); var a = grid.lastChild; grid.removeChild(a); dayBox.appendChild(a); view = saved;
                box.querySelectorAll('.dtlx-mcal-cell').forEach(function (c) { c.classList.toggle('is-selected', c.dataset.day === selDay); });
            }
            for (var day = start; day <= end; day = addDays(day, 1)) {
                (function (day) {
                    var items = list(day), cell = button('', 'dtlx-mcal-cell' + (day === cfg.today ? ' is-today' : '') + (view === 'month' && parseDate(day).getMonth() !== d.getMonth() ? ' is-muted' : ''));
                    cell.dataset.day = day; cell.appendChild(el('span', 'dtlx-mcal-num', String(parseDate(day).getDate())));
                    var dots = el('span', 'dtlx-mcal-dots');
                    items.slice(0, 3).forEach(function (ev) { dots.appendChild(el('i', ev.pending ? 'is-pending' : {'Lý thuyết': 'is-learning', 'Thực hành': 'is-teaching', 'Thi': 'is-exam'}[ev.type] || 'is-other')); });
                    if (items.length > 3) dots.appendChild(el('b', '', '+' + (items.length - 3)));
                    cell.appendChild(dots); cell.setAttribute('aria-label', display(day) + ': ' + items.length + ' buổi');
                    cell.addEventListener('click', function () { selDay = day; showDay(); });
                    box.appendChild(cell);
                }(day));
            }
            grid.appendChild(box); grid.appendChild(dayBox); showDay();
        }
        function render() {
            grid.replaceChildren();
            var first = view === 'month' ? date.slice(0,7) + '-01' : (view === 'week' ? weekStart(date) : date);
            var last = view === 'month' ? key(new Date(parseDate(date).getFullYear(),parseDate(date).getMonth()+1,0,12)) : (view === 'week' ? addDays(first,6) : date);
            document.getElementById('dtlx-calendar-title').textContent = view === 'month' ? 'Tháng ' + String(parseDate(date).getMonth() + 1).padStart(2, '0') + '/' + parseDate(date).getFullYear() : (view === 'week' ? display(first) + ' – ' + display(last) : display(date));
            root.querySelectorAll('[data-calendar-view]').forEach(function (b) { b.classList.toggle('is-active',b.dataset.calendarView === view); b.setAttribute('aria-pressed',String(b.dataset.calendarView === view)); });
            root.querySelector('[data-calendar-date]').value = date;
            if (mobileQuery.matches) { if (view === 'day') agenda(first, last); else mobileCalendar(first, last); } else if (view === 'month') month(); else timeline();
            var period = events.filter(function (e) { return !e.pending && e.date >= first && e.date <= last && matches(e); });
            var stats = document.getElementById('dtlx-calendar-stats'); stats.replaceChildren();
            [['Buổi hôm nay (trong kỳ)',period.filter(function(e){return e.date === cfg.today;}).length],['Buổi trong kỳ',period.length],['Giáo viên trong kỳ',new Set(period.map(function(e){return e.teacher_id;}).filter(Boolean)).size],['Xe trong kỳ',new Set(period.map(function(e){return e.vehicle_id;}).filter(Boolean)).size]].forEach(function (pair) { var n = el('div','dtlx-schedule-stat'), info = el('div'); info.appendChild(el('small','',pair[0])); info.appendChild(el('strong','',String(pair[1]))); n.appendChild(info); stats.appendChild(n); });
        }
        window.__dtlxCalendarRender = function () { render(); };
        function navigate(next) {
            if (busy) return;
            var first = view === 'week' ? weekStart(next) : (view === 'month' ? next.slice(0,7) + '-01' : next);
            var last = view === 'week' ? addDays(first,6) : (view === 'month' ? key(new Date(parseDate(next).getFullYear(),parseDate(next).getMonth()+1,0,12)) : next);
            if (first < cfg.from || last > cfg.to) {
                if (cfg.preview) { message('Bản xem trước chỉ có dữ liệu trong vùng đã tải. Website thật sẽ tải kỳ mới từ máy chủ.', true); return; }
                var url = new URL(cfg.endpoint, window.location.origin); url.searchParams.set('ngay',next); url.searchParams.set('che_do',view);
                if (filters.teacher_id) url.searchParams.set('giao_vien',filters.teacher_id); if (filters.vehicle_id) url.searchParams.set('xe',filters.vehicle_id); if (filters.type) url.searchParams.set('loai',filters.type); if (filters.class_id) url.searchParams.set('lop',filters.class_id);
                window.location.assign(url.href); return;
            }
            date = next; render();
        }
        root.querySelectorAll('[data-calendar-view]').forEach(function (b) { b.addEventListener('click',function(){if(busy)return;view=b.dataset.calendarView;navigate(date);}); });
        root.querySelectorAll('[data-calendar-nav]').forEach(function (b) { b.addEventListener('click',function(){var n=Number(b.dataset.calendarNav);navigate(view === 'month'?addMonths(date,n):addDays(date,n*(view === 'week'?7:1)));}); });
        root.querySelector('[data-calendar-today]').addEventListener('click',function(){navigate(cfg.today);});
        root.querySelector('[data-calendar-date]').addEventListener('change',function(e){if(e.target.value)navigate(e.target.value);});
        root.querySelectorAll('[data-calendar-filter]').forEach(function(n){n.value=filters[n.dataset.calendarFilter];n.addEventListener('change',function(){if(busy)return;filters[n.dataset.calendarFilter]=n.value;render();});});
        root.querySelector('[data-calendar-reset]').addEventListener('click',function(){if(busy)return;Object.keys(filters).forEach(function(k){filters[k]='';});root.querySelectorAll('[data-calendar-filter]').forEach(function(n){n.value='';});render();});
        root.querySelectorAll('[data-calendar-close]').forEach(function(b){b.addEventListener('click',function(){if(!busy)close();});});
        dialog.addEventListener('cancel',function(e){e.preventDefault();if(!busy)close();});
        var add=root.querySelector('[data-calendar-new]'); if(add)add.addEventListener('click',function(){open(null,date);});
        form.elements.lop_id.addEventListener('change',function(){updateDefaults();renderPick([]);}); ['ngay','gio_bat_dau','gio_ket_thuc'].forEach(function(n){form.elements[n].addEventListener('change',updateFreeTeachers);}); form.elements.grp_mode.forEach(function(r){r.addEventListener('change',function(){renderPick();});}); form.elements.hang_muc.addEventListener('change',function(){renderPick();}); form.querySelector('[data-flow-pick-all]').addEventListener('click',function(){var boxes=form.querySelectorAll('[data-flow-list] input'),all=Array.from(boxes).every(function(b){return b.checked;});boxes.forEach(function(b){b.checked=!all;});}); form.elements.loai.addEventListener('change',function(){syncFlow();updateDefaults();form.elements.xe_id.required=form.elements.loai.value==='Thực hành';});
        var moveBtn = root.querySelector('[data-calendar-move]'); if (moveBtn) moveBtn.addEventListener('click', function () { if (busy || !active || !window.dtlxSelfBook) return; var id = active.id; close(); window.dtlxSelfBook.move(id); });
        root.querySelector('[data-calendar-adjust]').addEventListener('click',function(){
            if(!active)return; adjusting=true; form.elements.revision.value=active.adjust_revision||'';
            ['ngay','gio_bat_dau','gio_ket_thuc','adjust_reason','sync_hours'].forEach(function(n){form.elements[n].disabled=false;});
            form.querySelector('[data-adjust-reason]').hidden=false; form.querySelector('[data-adjust-sync]').hidden=false; form.elements.adjust_reason.focus();
            var save=root.querySelector('[data-calendar-save]'); save.hidden=false; save.textContent='Lưu điều chỉnh'; this.hidden=true;
            document.getElementById('dtlx-calendar-readonly').textContent='Điều chỉnh ngày/giờ của buổi đã điểm danh: chỉ đổi thời gian, cần ghi lý do. Giáo viên, xe và học viên giữ nguyên.';
        });
        form.addEventListener('submit',async function(e){e.preventDefault();if(busy||cfg.student||(active&&!active.editable&&!adjusting)||!form.reportValidity())return;error.textContent='';if(form.elements.grp_mode.value==='pick'&&!pickedIds().length){error.textContent='Chọn ít nhất một học viên hoặc chọn Cả lớp.';return;}try{updateCsv();var data=Object.fromEntries(new FormData(form).entries());await request(adjusting?'adjust':'save',data);close();}catch(err){error.textContent=err.message;}});
        root.querySelector('[data-calendar-delete]').addEventListener('click',async function(){if(busy||!active||!active.editable)return;if(!await confirmChange(['Hủy buổi '+active.class_name+' ngày ',{hl:display(active.date)+' '+active.start+'–'+active.end},'?']))return;try{await request('delete',{id:active.id,revision:active.revision});close();}catch(err){error.textContent=err.message;}});
        render(); var initial=events.find(function(e){return Number(e.id)===Number(cfg.initial_event);}); if(initial)open(initial);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
}(typeof globalThis !== 'undefined' ? globalThis : window));
// Quay lai tu trang diem danh bang nut Back: tai lai de tien do hoc vien la du lieu moi.
window.addEventListener('pageshow', function (e) { if (e.persisted) window.location.reload(); });
// Doi giua dien thoai va may tinh (xoay man hinh...) thi ve lai lich.
(function(){ if (!window.matchMedia) return; var mq = window.matchMedia('(max-width: 768px)'); var h = function () { var r = document.querySelector('[data-calendar-today]'); if (r && window.__dtlxCalendarRender) window.__dtlxCalendarRender(); }; if (mq.addEventListener) mq.addEventListener('change', h); })();
