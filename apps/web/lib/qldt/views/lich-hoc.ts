/** Điểm danh (danh sách buổi học) + Thêm/Sửa buổi – port của views/lich-hoc.php. */
import { esc, numberFormat, url, dmy } from '../html';
import { Ctx, api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { View } from '../router';

const SLUG = 'lich-hoc';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const TYPES = ['Lý thuyết', 'Thực hành', 'Mô phỏng', 'Thi'];
const CATS: [string, string][] = [['sa_hinh', 'Thực hành sa hình'], ['duong_truong', 'Thực hành đường trường (DAT)'], ['thi_thu', 'Thực hành thi thử']];
const sel = (a: unknown, b: unknown) => (String(a) === String(b) ? ' selected' : '');

async function table(c: Ctx): Promise<string | Response> {
  const r = await api<any>(c, '/attendance/table', { query: { lop: c.q.get('lop') ?? undefined, an_da_qua: c.q.get('an_da_qua') ?? undefined, paged: c.q.get('paged') ?? undefined } });
  if (r.status >= 400) return redirect(url('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
  const d = r.data;
  let h = layoutStart(c, SLUG, 'Lịch học / Lịch thi') + flash(c);
  h += `<div class="dtlx-qldt-toolbar"><form method="get" class="dtlx-qldt-inline-filter"><input type="hidden" name="dtlx_qldt" value="lich-hoc"><input type="hidden" name="bang" value="1">${d.hide ? '<input type="hidden" name="an_da_qua" value="1">' : ''}<select name="lop" onchange="this.form.submit()"><option value="0">Tất cả lớp</option>${(d.classes as any[]).map((k) => `<option value="${k.id}"${sel(d.lop, k.id)}>${esc(k.name)}</option>`).join('')}</select><noscript><button class="dtlx-qldt-btn">Lọc</button></noscript></form>`;
  h += `<a class="dtlx-qldt-btn" aria-pressed="${d.hide ? 'true' : 'false'}" href="${esc(url(SLUG, { bang: 1, lop: d.lop, an_da_qua: d.hide ? 0 : 1 }))}">${d.hide ? 'Hiện khung giờ đã qua' : 'Ẩn khung giờ đã qua'}</a><span>${numberFormat(d.total)} buổi học</span><a href="${esc(url(SLUG, { action: 'them' }))}" class="dtlx-qldt-btn dtlx-qldt-btn-primary">+ Thêm buổi học</a></div>`;
  h += '<div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Ngày</th><th>Giờ</th><th>Lớp</th><th>Loại</th><th>Nội dung</th><th></th></tr></thead><tbody>';
  for (const s of d.rows as any[]) {
    const badge = s.type === 'Thi' ? 'red' : s.type === 'Thực hành' ? 'green' : 'blue';
    h += `<tr><td>${esc(s.date ? dmy(s.date) : '—')}</td><td>${esc(s.start)}–${esc(s.end)}</td><td>${s.className ? esc(s.className) : '—'}</td><td><span class="dtlx-qldt-badge dtlx-qldt-badge-${badge}">${esc(s.type)}</span></td><td>${esc(s.content)}</td><td class="dtlx-qldt-row-actions">${d.canSendZalo && s.noPush ? `<form method="post" style="display:inline" action="${esc(url(SLUG, { action: 'zalo-oa', id: s.id }))}"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}"><button class="dtlx-qldt-btn dtlx-qldt-btn-sm" title="${s.noPush} người chưa bật thông báo đẩy" data-dtlx-confirm="Gửi lịch buổi này qua Zalo OA cho ${s.noPush} người chưa bật thông báo đẩy?" data-dtlx-confirm-title="Gửi Zalo OA" data-dtlx-confirm-button="Gửi Zalo" data-dtlx-confirm-danger="0">Gửi Zalo (${s.noPush})</button></form>` : ''}<a href="${esc(url('lich-nghiep-vu', { session_id: s.id }))}" class="dtlx-qldt-btn dtlx-qldt-btn-sm">Điểm danh</a><a href="${esc(url(SLUG, { action: 'sua', id: s.id }))}" class="dtlx-qldt-btn dtlx-qldt-btn-sm">Sửa</a><a href="${esc(url(SLUG, { action: 'xoa', id: s.id, confirm: c.me!.csrf }))}" class="dtlx-qldt-btn dtlx-qldt-btn-sm dtlx-qldt-btn-danger" data-dtlx-confirm="Xoá buổi học này?" data-dtlx-confirm-title="Xác nhận xóa buổi học" data-dtlx-confirm-button="Xóa buổi học">Xoá</a></td></tr>`;
  }
  if (!d.rows.length) h += '<tr><td colspan="6" class="dtlx-qldt-table-empty">Chưa có buổi học nào.</td></tr>';
  h += '</tbody></table></div>';
  if (d.total > d.limit) { h += '<div class="dtlx-qldt-pagination">'; for (let i = 1; i <= Math.ceil(d.total / d.limit); i++) h += `<a class="${i === d.page ? 'is-active' : ''}" href="${esc(url(SLUG, { bang: 1, lop: d.lop, an_da_qua: d.hide ? 1 : 0, paged: i }))}">${i}</a>`; h += '</div>'; }
  return h + layoutEnd();
}

async function formPage(c: Ctx, action: string, id: number): Promise<string | Response> {
  const [cfg, one] = await Promise.all([api<any>(c, '/calendar/config'), api<any>(c, '/calendar/event', { query: { id: id ? String(id) : undefined } })]);
  if (cfg.status >= 400 || one.status >= 400) return redirect(url('dashboard', { msg: (cfg.data?.message || one.data?.message) ?? 'Bạn không có quyền.', type: 'error' }));
  const e = one.data.event, d = cfg.data;
  let h = layoutStart(c, SLUG, 'Lịch học / Lịch thi') + flash(c);
  if (action === 'sua' && !e) return h + '<p>Không tìm thấy buổi học.</p>' + layoutEnd();
  if (e && e.attendance_locked) return h + `<p>Buổi đã điểm danh, không đổi lịch trực tiếp. <a href="${esc(url('lich-ca-nhan', { event: id }))}">Xem trên lịch</a></p>` + layoutEnd();
  const v = e ?? {};
  const classMap = new Map<number, string>((d.classes as any[]).map((k) => [k.id, k.name]));
  const opts = (rows: { id: number; name: string }[], cur: unknown, ph: string) => `<option value="">${esc(ph)}</option>` + rows.map((x) => `<option value="${x.id}"${sel(cur, x.id)}>${esc(x.name)}</option>`).join('');
  h += `<div class="dtlx-qldt-card"><h2>${action === 'them' ? 'Thêm buổi học' : 'Sửa buổi học'}</h2><form method="post" class="dtlx-qldt-form" action="${esc(url(SLUG, { action, id: id || undefined }))}"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}">${e ? `<input type="hidden" name="calendar_revision" value="${esc(e.revision ?? '')}">` : `<input type="hidden" name="operation_token" value="${esc(one.data.token)}">`}`;
  h += `<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Lớp *</label><select name="lop_id" required>${opts(d.classes, v.class_id, '— Chọn lớp —')}</select></div><div class="dtlx-qldt-field"><label>Loại buổi học</label><select name="loai">${TYPES.map((t) => `<option value="${t}"${sel(v.type || 'Lý thuyết', t)}>${t}</option>`).join('')}</select></div></div>`;
  h += `<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Ngày *</label><input type="date" name="ngay" value="${esc(v.date ?? '')}" required></div><div class="dtlx-qldt-field-row" style="display:contents;"><div class="dtlx-qldt-field"><label>Giờ bắt đầu</label><input type="time" name="gio_bat_dau" required value="${esc(v.start ?? '')}"></div><div class="dtlx-qldt-field"><label>Giờ kết thúc</label><input type="time" name="gio_ket_thuc" required value="${esc(v.end ?? '')}"></div></div></div>`;
  h += `<div class="dtlx-qldt-field"><label>Nội dung</label><input type="text" name="noi_dung" value="${esc(v.content ?? '')}" placeholder="VD: Luật giao thông đường bộ - Chương 1"></div>`;
  h += `<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Học viên (buổi thực hành: 1 học viên)</label><select name="hoc_vien_id"><option value="">— Không áp dụng —</option>${(d.students as any[]).map((s) => `<option value="${s.id}"${sel(v.student_id, s.id)}>${esc(s.name + ' · ' + (classMap.get(s.class_id) ?? ''))}</option>`).join('')}</select></div><div class="dtlx-qldt-field"><label>Hạng mục thực hành</label><select name="hang_muc"><option value="">— Không áp dụng —</option>${CATS.map(([k, l]) => `<option value="${k}"${sel(v.category, k)}>${l}</option>`).join('')}</select></div><div class="dtlx-qldt-field"><label>Phòng học (lý thuyết)</label><input name="phong" maxlength="100" value="${esc(v.room ?? '')}"></div></div>`;
  h += `<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Giáo viên phụ trách buổi</label><select name="giao_vien_id">${opts(d.teachers, v.teacher_id, '— Theo phân công lớp —')}</select></div><div class="dtlx-qldt-field"><label>Xe tập lái</label><select name="xe_id">${opts(d.vehicles, v.vehicle_id, '— Không áp dụng —')}</select></div></div>`;
  h += `<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Sân tập / Bãi sát hạch</label><input name="san_tap" value="${esc(v.location ?? '')}"></div><div class="dtlx-qldt-field"><label>Số km thực hành</label><input type="number" min="0" step=".1" name="so_km" value="${esc(v.distance ?? '')}"></div></div>`;
  h += `<div class="dtlx-qldt-form-actions"><button type="submit" class="dtlx-qldt-btn dtlx-qldt-btn-primary">Lưu</button><a href="${esc(url(SLUG))}" class="dtlx-qldt-btn">Huỷ</a></div></form></div>`;
  return h + layoutEnd();
}

export const view: View = {
  async get(c) {
    const action = c.q.get('action') ?? 'danh-sach', id = parseInt(c.q.get('id') ?? '0', 10) || 0;
    if (action === 'danh-sach' && !c.q.get('bang')) return redirect(url('lich-ca-nhan'));
    if (action === 'xoa' && id) return redirect(url('lich-ca-nhan', { event: id }));
    if (action === 'diem-danh') return redirect(url('lich-nghiep-vu', { session_id: id }));
    if (action === 'them' || action === 'sua') return formPage(c, action, id);
    return table(c);
  },
  async post(c, form) {
    const action = c.q.get('action') ?? '', id = parseInt(c.q.get('id') ?? '0', 10) || 0;
    if (action === 'zalo-oa') {   // gửi lịch buổi học qua Zalo OA cho người chưa bật thông báo đẩy
      const z = await api<any>(c, `/attendance/session/${id}/zalo-oa`, { body: {} });
      return redirect(url(SLUG, { bang: 1, msg: z.data?.message || 'Không gửi được Zalo OA.', ...(z.status >= 400 || z.data?.failed ? { type: 'error' } : {}) }));
    }
    if (action !== 'them' && action !== 'sua') return redirect(url(SLUG));
    const body: Record<string, string> = { calendar_action: 'save' };
    for (const [k, v] of form.entries()) if (k !== 'dtlx_qldt_csrf' && typeof v === 'string') body[k] = v;
    if (action === 'sua') { body.id = String(id); body.revision = body.calendar_revision ?? ''; } else delete body.id;
    const r = await api<any>(c, '/calendar/write', { body });
    if (r.status >= 400) return redirect(url('lich-ca-nhan', { msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
    return redirect(url('lich-ca-nhan', { ngay: body.ngay, event: r.data.id, msg: 'Đã lưu lịch.' }));
  },
};
