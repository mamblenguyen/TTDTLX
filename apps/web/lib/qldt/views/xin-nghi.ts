/** Xin nghỉ dạy – port của views/xin-nghi.php + leave_resolve_card (leave-resolve.php). */
import { esc, url } from '../html';
import { api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { View } from '../router';
import { teacherBar } from './today-banner';

const SLUG = 'xin-nghi';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const LABELS: Record<string, string> = { pending: 'Chờ xử lý', approved: 'Đã duyệt', rejected: 'Từ chối', cancelled: 'Đã hủy' };
const WD = ['', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const wdLabel = (csv: string) => csv.split(',').map((n) => WD[+n]).filter(Boolean).join(', ');
const csrf = (c: any) => `<input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me.csrf)}">`;
const SCRIPT_ALLDAY = `<script>(function(){var b=document.getElementById('xn-allday');if(!b)return;b.addEventListener('click',function(){document.getElementById('xn-tf').value='00:00';document.getElementById('xn-tt').value='23:59';});var f=document.getElementById('xn-from'),t=document.getElementById('xn-to');f.addEventListener('change',function(){if(t.value<f.value)t.value=f.value;});})();</script>`;
const SCRIPT_LEAVE = '<script>(function(){document.querySelectorAll("[data-leave-row]").forEach(function(r){var a=r.querySelector("[data-leave-act]"),s=r.querySelector("[data-leave-sub]"),m=r.querySelector("[data-leave-move]");function u(){s.hidden=a.value!=="sub";m.hidden=a.value!=="move";}a.addEventListener("change",u);u();});})();</script>';

export const view: View = {
  async get(c) {
    const me = c.me!, sched = me.role === 'sap_lich', admin = me.role === 'admin' || sched;
    if (me.role === 'hoc_vien') return redirect(url('dashboard'));
    const [list, cfg] = await Promise.all([api<any>(c, '/teacher-slots', { query: { type: 'unavailable' } }), admin ? api<any>(c, '/calendar/config') : Promise.resolve({ data: { teachers: [] } } as any)]);
    const rows: any[] = (list.data ?? []).slice(0, 50), today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
    let h = layoutStart(c, SLUG, 'Xin nghỉ dạy') + flash(c);
    h += c.me!.role === 'giao_vien' ? teacherBar('nghi', (x) => url(x)) : '';
    h += `<div class="dtlx-qldt-card"><h2>${sched ? 'Ghi lịch nghỉ cho giáo viên' : 'Gửi đề nghị nghỉ dạy'}</h2><p>Chọn ngày và giờ nghỉ. Nếu trùng buổi đã xếp, quản lý sẽ thay giáo viên dạy hoặc dời lịch rồi mới duyệt nghỉ; học viên bị ảnh hưởng được thông báo.</p><form method="post" class="dtlx-revenue-filter dtlx-leave-request">${csrf(c)}<input type="hidden" name="business_action" value="slot_create"><input type="hidden" name="slot_type" value="unavailable">`;
    h += admin ? `<div class="dtlx-qldt-field"><label>Giáo viên *</label><select name="teacher_id" required><option value="">— Chọn —</option>${(cfg.data.teachers as any[]).map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}</select></div>` : `<input type="hidden" name="teacher_id" value="${me.id}">`;
    h += `<div class="dtlx-qldt-field"><label for="xn-from">Từ ngày</label><input type="date" id="xn-from" name="date_from" min="${today}" value="${today}" required></div><div class="dtlx-qldt-field"><label for="xn-to">Đến ngày</label><input type="date" id="xn-to" name="date_to" min="${today}" value="${today}" required></div><div class="dtlx-qldt-field"><label for="xn-tf">Từ giờ</label><input type="time" id="xn-tf" name="time_from" value="07:00" required></div><div class="dtlx-qldt-field"><label for="xn-tt">Đến giờ</label><input type="time" id="xn-tt" name="time_to" value="09:00" required></div><div class="dtlx-qldt-field"><label>&nbsp;</label><button type="button" class="dtlx-qldt-btn" id="xn-allday">Nghỉ cả ngày</button></div><div class="dtlx-qldt-field" style="flex:1 1 100%"><label for="xn-reason">Lý do</label><input type="text" id="xn-reason" name="reason" maxlength="300" required placeholder="VD: Việc gia đình"></div><button class="dtlx-qldt-btn dtlx-qldt-btn-primary">${sched ? 'Ghi lịch nghỉ' : 'Gửi đề nghị nghỉ'}</button></form>${SCRIPT_ALLDAY}</div>`;
    if (sched) {
      const pend = rows.filter((s) => s.status === 'pending' && s.dateTo >= today).slice(0, 30);
      h += `<div class="dtlx-qldt-card" id="xu-ly-nghi"><h2>Xử lý giáo viên xin nghỉ${pend.length ? ` <span class="dtlx-qldt-badge dtlx-qldt-badge-red">${pend.length}</span>` : ''}</h2>`;
      if (!pend.length) h += '<p>Không có khung nghỉ nào đang chờ xử lý.</p></div>';
      else {
        h += '<p>Duyệt nghỉ cho giáo viên. Nếu trùng buổi đã xếp, chọn <strong>thay người dạy</strong> (giáo viên rảnh của lớp) hoặc <strong>dời lịch</strong> (chọn ngày giờ mới). Học viên bị ảnh hưởng sẽ được thông báo.</p>';
        for (const s of pend) {
          const dr = await api<any>(c, `/teacher-slots/${s.id}`), d = dr.data, conf: any[] = d.conflicts ?? [];
          h += `<section class="dtlx-qldt-card"><h3>#${s.id} · ${esc(s.teacherName)} nghỉ ${esc(dmy(s.dateFrom) + (s.dateTo !== s.dateFrom ? ' – ' + dmy(s.dateTo) : ''))}${s.weekdays ? ' (' + esc(wdLabel(s.weekdays)) + ')' : ''}, ${esc(s.timeFrom + '–' + s.timeTo)}</h3>${s.reason ? `<p>Lý do: ${esc(s.reason)}</p>` : ''}<form method="post" class="dtlx-leave-form">${csrf(c)}<input type="hidden" name="business_action" value="slot_resolve"><input type="hidden" name="slot_id" value="${s.id}">`;
          if (!conf.length) h += '<p>Không có buổi nào bị ảnh hưởng.</p>';
          else {
            h += `<p><strong>${conf.length} buổi bị ảnh hưởng</strong></p><div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Buổi</th><th>Lớp · loại</th><th>Cách xử lý</th></tr></thead><tbody>`;
            for (const x of conf) {
              const subs: any[] = x.substitutes ?? [];
              h += `<tr data-leave-row><td><strong>${esc(dmy(x.date))}</strong><br>${esc(x.start + '–' + x.end)}</td><td>${esc(x.className + ' · ' + x.type)}<br><small>${x.students} học viên</small></td><td><select name="act[${x.id}]" data-leave-act><option value="">— Chọn —</option><option value="sub"${subs.length ? ' selected' : ' disabled'}>Thay người dạy${subs.length ? '' : ' (không có giáo viên rảnh)'}</option><option value="move"${subs.length ? '' : ' selected'}>Dời lịch</option></select><div data-leave-sub${subs.length ? '' : ' hidden'}><select name="sub[${x.id}]">${subs.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}</select></div><div data-leave-move${subs.length ? ' hidden' : ''} class="dtlx-leave-move"><input type="date" name="date[${x.id}]" min="${today}" value="${esc(x.date)}"> <input type="time" name="from[${x.id}]" value="${esc(x.start)}"> – <input type="time" name="to[${x.id}]" value="${esc(x.end)}"></div></td></tr>`;
            }
            h += '</tbody></table></div>';
          }
          h += `<div class="dtlx-qldt-form-actions"><button class="dtlx-qldt-btn dtlx-qldt-btn-primary">${conf.length ? 'Xử lý các buổi và duyệt nghỉ' : 'Duyệt nghỉ'}</button></div></form></section>`;
        }
        h += SCRIPT_LEAVE + '</div>';
      }
    }
    h += `<div class="dtlx-qldt-card"><h2>${admin ? 'Các đề nghị nghỉ gần đây' : 'Đề nghị của tôi'}</h2><div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr>${admin ? '<th>Giáo viên</th>' : ''}<th>Ngày nghỉ</th><th>Giờ</th><th>Lý do</th><th>Trạng thái</th>${sched ? '<th></th>' : ''}</tr></thead><tbody>`;
    for (const r of rows) {
      const badge = r.status === 'approved' ? 'green' : r.status === 'pending' ? 'gray' : 'red';
      h += `<tr>${admin ? `<td>${esc(r.teacherName)}</td>` : ''}<td>${esc(dmy(r.dateFrom) + (r.dateTo !== r.dateFrom ? ' – ' + dmy(r.dateTo) : '') + (r.weekdays ? ' (' + wdLabel(r.weekdays) + ')' : ''))}</td><td>${esc(r.timeFrom + '–' + r.timeTo)}</td><td>${esc(r.reason)}</td><td><span class="dtlx-qldt-badge dtlx-qldt-badge-${badge}">${esc(LABELS[r.status] ?? r.status)}</span></td>`;
      if (sched) h += `<td>${['pending', 'approved'].includes(r.status) && r.dateTo >= today ? `<form method="post" class="dtlx-qldt-inline-action">${csrf(c)}<input type="hidden" name="business_action" value="slot_review"><input type="hidden" name="slot_id" value="${r.id}"><input type="hidden" name="decision" value="cancelled"><button class="dtlx-qldt-btn dtlx-qldt-btn-sm dtlx-qldt-btn-danger" data-dtlx-confirm="Hủy lịch nghỉ này?">Hủy nghỉ</button></form>` : ''}</td>`;
      h += '</tr>';
    }
    if (!rows.length) h += `<tr><td colspan="${admin ? 6 : 4}" class="dtlx-qldt-table-empty">Chưa có đề nghị nào.</td></tr>`;
    return h + '</tbody></table></div></div>' + layoutEnd();
  },

  async post(c, form) {
    const act = String(form.get('business_action') ?? ''), f = (k: string) => String(form.get(k) ?? '');
    const done = (r: any, ok: string) => redirect(url(SLUG, r.status < 400 ? { msg: ok, type: 'success' } : { msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
    if (act === 'slot_create') {
      const r = await api<any>(c, '/teacher-slots', { body: { teacherId: Number(f('teacher_id')), slotType: f('slot_type'), dateFrom: f('date_from'), dateTo: f('date_to'), timeFrom: f('time_from'), timeTo: f('time_to'), reason: f('reason') } });
      return done(r, 'Đã lưu nghiệp vụ.');
    }
    if (act === 'slot_review') return done(await api<any>(c, `/teacher-slots/${Number(f('slot_id'))}/cancel`, { method: 'POST', body: {} }), 'Đã lưu nghiệp vụ.');
    if (act === 'slot_resolve') {
      const acts: Record<string, any> = {};
      for (const [k, v] of form.entries()) {
        const m = /^(act|sub|date|from|to)\[(\d+)\]$/.exec(k); if (!m || typeof v !== 'string') continue;
        const a = (acts[m[2]] ??= {}); if (m[1] === 'act') a.act = v; else if (m[1] === 'sub') a.teacherId = Number(v); else a[m[1]] = v;
      }
      return done(await api<any>(c, `/teacher-slots/${Number(f('slot_id'))}/resolve`, { body: { acts } }), 'Đã lưu nghiệp vụ.');
    }
    return redirect(url(SLUG, { msg: 'Thao tác không thuộc màn hình này.', type: 'error' }));
  },
};
