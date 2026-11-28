/** Chờ xếp thực hành: học viên đã xong lý thuyết, còn thiếu thực hành; gợi ý giờ rảnh (thầy + xe) và xếp buổi một chạm. */
import { dmy, esc, url } from '../html';
import { api, isAdmin, isOffice } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { Ctx } from '../session';
import type { View } from '../router';

const SLUG = 'xep-thuc-hanh';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const csrf = (c: Ctx) => `<input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}">`;
const fail = (r: any) => r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.';
const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const wd = (d: string) => WD[new Date(d + 'T12:00:00Z').getUTCDay()];
const when = (s: string) => (s ? `${wd(s.slice(0, 10))} ${dmy(s.slice(0, 10))} ${s.slice(11)}` : '');
const CATS: [string, string][] = [['sa_hinh', 'Sa hình'], ['duong_truong', 'Đường trường (DAT)']];
const ALL_CATS: [string, string][] = [['san_tho', 'Sân thô (tự chọn)'], ...CATS];
/** Nút thao tác xếp chồng / xuống dòng thay vì tràn khỏi ô (cả bảng desktop lẫn dạng thẻ trên mobile). */
const ACT_CSS = '<style>.dtlx-xth-acts{display:flex;flex-wrap:wrap;gap:6px;max-width:220px}.dtlx-xth-acts form{margin:0}.dtlx-xth-acts .dtlx-qldt-btn{white-space:nowrap}@media (max-width:782px){.dtlx-xth-acts{max-width:none;justify-content:flex-end}}</style>';
const WANT: [string, string][] = [['', 'Chưa hỏi'], ['yes', 'Có học'], ['no', 'Không học']];
const chips = (needs: any[]) => needs.map((n) => `<span class="dtlx-qldt-badge dtlx-qldt-badge-red" style="margin:2px 4px 2px 0;display:inline-block">${esc(n.text)}</span>`).join('');

/** Ô "Sân thô (tự chọn)" trên danh sách: tiến độ, lựa chọn của học viên (đổi ngay), nút gợi ý. */
function sanThoCell(c: Ctx, s: any): string {
  const st = s.sanTho;
  if (!st) return '<small>—</small>';
  const sel = `<form method="post" style="display:inline">${csrf(c)}<input type="hidden" name="do" value="want"><input type="hidden" name="studentId" value="${s.id}"><select name="want" onchange="this.form.submit()" aria-label="Học sân thô">${WANT.map(([k, l]) => `<option value="${k}"${k === st.want ? ' selected' : ''}>${l}</option>`).join('')}</select></form>`;
  const tone = st.complete ? 'green' : st.want === 'no' ? 'gray' : 'blue';
  return `<span class="dtlx-qldt-badge dtlx-qldt-badge-${tone}">${esc(st.done)}/${st.min}${st.max > st.min ? '–' + st.max : ''} buổi</span>${st.upcoming ? ` <small>đã xếp ${st.upcoming}</small>` : ''}<br>${sel}${st.open && st.want === 'yes' && s.classId ? ` <a class="dtlx-qldt-btn dtlx-qldt-btn-sm" href="${esc(url(SLUG, { id: s.id, loai: 'san_tho' }))}">Gợi ý sân thô</a>` : ''}`;
}

async function suggestView(c: Ctx, id: number): Promise<string | Response> {
  const loai = c.q.get('loai') || 'sa_hinh', dur = c.q.get('dur') || '';
  const r = await api<any>(c, `/practice/suggest/${id}`, { query: { loai, dur: dur || undefined } });
  if (r.status >= 400) return redirect(url(SLUG, { msg: fail(r), type: 'error' }));
  const d = r.data;
  let h = layoutStart(c, SLUG, 'Gợi ý lịch thực hành') + flash(c);
  h += `<div class="dtlx-qldt-card"><h2>${esc(d.student.name)} — gợi ý ${esc(d.label.toLowerCase())}</h2><p><a href="${esc(url(SLUG))}">← Danh sách chờ xếp thực hành</a> · <a href="${esc(url('hoc-vien', { action: 'xem', id }))}">Hồ sơ học viên</a></p>`;
  h += `<p><strong>Còn thiếu:</strong> ${chips(d.needs) || '<span class="dtlx-qldt-badge dtlx-qldt-badge-green">Đã đủ thực hành bắt buộc</span>'}</p><p>${d.upcoming ? `Đã xếp <strong>${d.upcoming}</strong> buổi sắp tới${d.next ? ` (gần nhất ${esc(when(d.next))})` : ''}.` : 'Chưa có buổi thực hành nào sắp tới.'}</p>`;
  h += `<form method="get" class="dtlx-qldt-inline-filter" action="${esc(url(SLUG))}"><input type="hidden" name="id" value="${id}"><label>Hạng mục <select name="loai">${ALL_CATS.map(([k, l]) => `<option value="${k}"${k === d.category ? ' selected' : ''}>${l}</option>`).join('')}</select></label> <label>Thời lượng <select name="dur">${[60, 75, 90, 120, 150, 180, 240].map((m) => `<option value="${m}"${m === d.durationMin ? ' selected' : ''}>${m / 60 % 1 ? (m / 60).toString().replace('.', ',') : m / 60} giờ</option>`).join('')}</select></label> <button class="dtlx-qldt-btn">Xem gợi ý</button></form></div>`;
  if (d.warning) h += `<div class="dtlx-qldt-card"><p class="description"><strong>${esc(d.warning)}</strong></p></div>`;
  if (d.category === 'san_tho') {
    h += `<div class="dtlx-qldt-card"><h2>Ghép vào buổi sân thô đã có (còn chỗ)</h2><p class="description">Mỗi buổi sân thô tối đa ${d.maxPerSession} học viên. ${d.sanTho ? esc(d.sanTho.text) + '.' : ''}</p><div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Ngày</th><th>Giờ</th><th>Giáo viên</th><th>Xe</th><th>Đã có</th><th></th></tr></thead><tbody>${
      (d.joins as any[]).map((j) => `<tr><td>${esc(wd(j.date))} ${esc(dmy(j.date))}</td><td>${esc(j.start)}–${esc(j.end)}</td><td>${esc(j.teacherName)}</td><td>${esc(j.plate)}</td><td>${j.members}/${d.maxPerSession} học viên</td>`
        + `<td><form method="post" style="display:inline">${csrf(c)}<input type="hidden" name="do" value="schedule"><input type="hidden" name="studentId" value="${id}"><input type="hidden" name="category" value="san_tho"><input type="hidden" name="joinSessionId" value="${j.sessionId}"><input type="hidden" name="back" value="${esc(`${loai}|${dur}`)}"><button class="dtlx-qldt-btn dtlx-qldt-btn-primary dtlx-qldt-btn-sm">Ghép vào buổi này</button></form></td></tr>`).join('')
      || '<tr><td colspan="6" class="dtlx-qldt-table-empty">Chưa có buổi sân thô nào còn chỗ trong thời gian này — mở buổi mới ở bảng dưới.</td></tr>'}</tbody></table></div></div>`;
  }
  h += `<div class="dtlx-qldt-card"><h2>${d.category === 'san_tho' ? 'Mở buổi sân thô mới' : 'Giờ còn trống'} trong ${d.days} ngày tới</h2><p class="description">Đã loại giờ thầy nghỉ / ngoài khung nhận dạy, giờ thầy, xe hoặc học viên đã có buổi, thầy hết giấy phép hoặc không dạy hạng này, xe hết hạn kiểm định / bảo hiểm / giấy phép. Ưu tiên thầy thực hành của lớp${d.needs.some((n: any) => n.loai === 'ban_dem') && d.category === 'duong_truong' ? ', giờ tối (còn thiếu giờ ban đêm)' : ''}${d.needs.some((n: any) => n.loai === 'xe_tu_dong') ? ', xe số tự động (còn thiếu giờ xe tự động)' : ''}. Khi bấm Xếp, hệ thống kiểm tra lại đầy đủ rồi mới lưu và báo học viên.</p>`;
  h += `<div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Ngày</th><th>Giờ</th><th>Giáo viên</th><th>Xe</th><th></th></tr></thead><tbody>${
    (d.suggestions as any[]).map((s) => `<tr><td>${esc(wd(s.date))} ${esc(dmy(s.date))}</td><td>${esc(s.start)}–${esc(s.end)}${s.night ? ' <span class="dtlx-qldt-badge dtlx-qldt-badge-blue">buổi tối</span>' : ''}</td><td>${esc(s.teacherName)}</td><td>${esc(s.plate)}${s.auto ? ' <small>(số tự động)</small>' : ''}</td>`
      + `<td><form method="post" style="display:inline">${csrf(c)}<input type="hidden" name="do" value="schedule"><input type="hidden" name="studentId" value="${id}"><input type="hidden" name="category" value="${esc(d.category)}"><input type="hidden" name="date" value="${esc(s.date)}"><input type="hidden" name="start" value="${esc(s.start)}"><input type="hidden" name="end" value="${esc(s.end)}"><input type="hidden" name="teacherId" value="${s.teacherId}"><input type="hidden" name="vehicleId" value="${s.vehicleId}"><input type="hidden" name="back" value="${esc(`${loai}|${dur}`)}"><button class="dtlx-qldt-btn dtlx-qldt-btn-primary dtlx-qldt-btn-sm">Xếp buổi này</button></form></td></tr>`).join('')
    || '<tr><td colspan="5" class="dtlx-qldt-table-empty">Không tìm thấy giờ trống phù hợp. Thử đổi thời lượng, hạng mục, hoặc xếp tay trên lịch.</td></tr>'}</tbody></table></div></div>`;
  return h + layoutEnd();
}

export const view: View = {
  async get(c) {
    if (!isOffice(c.me)) return redirect(url('dashboard', { msg: 'Bạn không có quyền truy cập mục này.', type: 'error' }));
    const id = Number(c.q.get('id')) || 0;
    if (id) return suggestView(c, id);
    const mine = c.q.get('mine') === '1';
    const r = await api<any>(c, '/practice/queue', { query: { mine: mine ? '1' : undefined } });
    if (r.status >= 400) return redirect(url('dashboard', { msg: fail(r), type: 'error' }));
    const items = r.data.items as any[];
    let h = layoutStart(c, SLUG, 'Chờ xếp thực hành') + flash(c) + ACT_CSS;
    h += `<div class="dtlx-qldt-card"><h2>Học viên chờ xếp thực hành (${items.length})</h2><p class="description">Học viên đã xong chuỗi lý thuyết và còn thiếu nội dung thực hành bắt buộc. Người chưa có buổi sắp tới nằm trên cùng. Bấm "Gợi ý" để xem giờ còn trống của thầy và xe rồi xếp một chạm.</p>
<form method="get" action="${esc(url(SLUG))}" style="margin:0 0 12px"><label style="display:inline-flex;align-items:center;gap:8px;cursor:pointer"><input type="checkbox" name="mine" value="1"${mine ? ' checked' : ''} onchange="this.form.submit()" style="width:18px;height:18px;margin:0"> Chỉ học viên tôi phụ trách</label></form>`;
    h += `<div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Học viên</th><th>Lớp</th><th>Còn thiếu (bắt buộc)</th><th>Sân thô (tự chọn)</th><th>Đã xếp sắp tới</th><th>Thao tác</th></tr></thead><tbody>${
      items.map((s) => `<tr><td><a href="${esc(url('hoc-vien', { action: 'xem', id: s.id }))}">${esc(s.name)}</a><br><small>${esc([s.code, 'Hạng ' + s.license, s.owner].filter(Boolean).join(' · '))}</small><br><small>Xong lý thuyết ${s.theoryEnd ? esc(dmy(s.theoryEnd)) : ''}</small></td>`
        + `<td>${s.classId ? esc(s.className) : '<span class="dtlx-qldt-badge dtlx-qldt-badge-gray">Chưa xếp lớp</span>'}</td><td>${chips(s.needs) || '<span class="dtlx-qldt-badge dtlx-qldt-badge-green">Đủ</span>'}</td><td>${sanThoCell(c, s)}</td>`
        + `<td>${s.upcoming ? `<strong>${s.upcoming}</strong> buổi<br><small>${esc(when(s.next))}</small>` : '<span class="dtlx-qldt-badge dtlx-qldt-badge-gray">Chưa có</span>'}</td>`
        + `<td><div class="dtlx-xth-acts">${s.classId ? CATS.map(([k, l]) => `<a class="dtlx-qldt-btn dtlx-qldt-btn-sm" href="${esc(url(SLUG, { id: s.id, loai: k }))}">Gợi ý ${esc(l.split(' (')[0].toLowerCase())}</a>`).join(' ') : `<a class="dtlx-qldt-btn dtlx-qldt-btn-sm" href="${esc(url('hoc-vien', { action: 'sua', id: s.id }))}">Xếp lớp</a>`}
<form method="post" style="display:inline">${csrf(c)}<input type="hidden" name="do" value="remind"><input type="hidden" name="studentId" value="${s.id}"><button class="dtlx-qldt-btn dtlx-qldt-btn-sm" data-dtlx-confirm="Gửi nhắc phần thực hành còn thiếu cho ${esc(s.name)}?" data-dtlx-confirm-title="Nhắc học viên" data-dtlx-confirm-button="Gửi nhắc" data-dtlx-confirm-danger="0">Nhắc học viên</button></form></div></td></tr>`).join('')
      || '<tr><td colspan="6" class="dtlx-qldt-table-empty">Không có học viên nào đang chờ xếp thực hành.</td></tr>'}</tbody></table></div></div>`;
    const cfg = (await api<any>(c, '/practice/config')).data ?? { sanThoMax: 3, sanThoDuration: 90 };
    h += `<div class="dtlx-qldt-card"><h2>Cấu hình sân thô</h2><form method="post" class="dtlx-qldt-inline-filter">${csrf(c)}<input type="hidden" name="do" value="config"><label>Tối đa học viên mỗi buổi <select name="sanThoMax"${isAdmin(c.me) ? '' : ' disabled'}>${[1, 2, 3, 4, 5].map((n) => `<option value="${n}"${n === cfg.sanThoMax ? ' selected' : ''}>${n}</option>`).join('')}</select></label> <label>Thời lượng gợi ý <select name="sanThoDuration"${isAdmin(c.me) ? '' : ' disabled'}>${[60, 75, 90, 120].map((m) => `<option value="${m}"${m === cfg.sanThoDuration ? ' selected' : ''}>${m} phút</option>`).join('')}</select></label>${isAdmin(c.me) ? ' <button class="dtlx-qldt-btn">Lưu</button>' : ''}</form><p class="description">Sân thô là nội dung tự chọn (không tính vào điều kiện thi). Học viên có thể tự đặt giờ trên ứng dụng (ghép vào buổi còn chỗ) hoặc văn phòng xếp ở đây.</p></div>`;
    return h + layoutEnd();
  },

  async post(c, form) {
    if (!isOffice(c.me)) return redirect(url('dashboard', { msg: 'Bạn không có quyền truy cập mục này.', type: 'error' }));
    const f = (k: string) => String(form.get(k) ?? ''), id = Number(f('studentId')) || 0;
    if (f('do') === 'want') {
      const r = await api<any>(c, `/practice/san-tho/${id}`, { body: { want: f('want') } });
      return redirect(url(SLUG, r.status < 400 ? { msg: r.data.message } : { msg: fail(r), type: 'error' }));
    }
    if (f('do') === 'config') {
      const r = await api<any>(c, '/practice/config', { method: 'PUT', body: { sanThoMax: Number(f('sanThoMax')), sanThoDuration: Number(f('sanThoDuration')) } });
      return redirect(url(SLUG, r.status < 400 ? { msg: r.data.message } : { msg: fail(r), type: 'error' }));
    }
    if (f('do') === 'remind') {
      const r = await api<any>(c, `/practice/remind/${id}`, { body: {} });
      return redirect(url(SLUG, r.status < 400 ? { msg: r.data.message } : { msg: fail(r), type: 'error' }));
    }
    const r = await api<any>(c, '/practice/schedule', { body: { studentId: id, category: f('category'), date: f('date'), start: f('start'), end: f('end'), teacherId: f('teacherId'), vehicleId: f('vehicleId'), joinSessionId: f('joinSessionId') } });
    const [loai, dur] = f('back').split('|');
    return redirect(url(SLUG, { id, loai: loai || undefined, dur: dur || undefined, ...(r.status < 400 ? { msg: r.data.message } : { msg: fail(r), type: 'error' }) }));
  },
};
