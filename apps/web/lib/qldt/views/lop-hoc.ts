/** Lớp học – port của views/lop-hoc.php (+ class_teacher_picker, flow_course_summary_html). */
import { dmy, esc, numberFormat, url } from '../html';
import { Ctx, api, isAdmin } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { View } from '../router';

const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const back = (msg: string, type: 'success' | 'error' = 'error', extra: Record<string, string | number> = {}) => redirect(url('lop-hoc', { ...extra, msg, type }));
const idOf = (c: Ctx) => Math.max(0, parseInt(c.q.get('id') ?? '0', 10) || 0);
const UNITS: Record<string, string> = { buoi: 'buổi', gio: 'giờ', km: 'km', ngay: 'ngày' };
/** number_format($v, 2, ',', '.') bỏ số 0 thừa. */
const n2 = (v: unknown) => { const s = (Math.round((Number(v) || 0) * 100) / 100).toFixed(2).replace('.', ','); const [i, f] = s.split(','); return (i.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + f).replace(/0+$/, '').replace(/,$/, ''); };
const amount = (r: any) => n2(r.so_luong) + (r.toi_da ? '–' + n2(r.toi_da) : '') + ' ' + (UNITS[r.don_vi] ?? r.don_vi) + (r.gio_kem ? ' · ' + n2(r.gio_kem) + ' giờ' : '');

function courseSummary(rows: any[] | null): string {
  if (!rows) return '<p>Chọn khóa học để xem nội dung phải học.</p>';
  if (!rows.length) return '<p>Khóa này chưa cấu hình nội dung học. Hãy vào Khóa học → tab Nội dung học để thêm.</p>';
  return '<div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Nội dung</th><th>Yêu cầu</th><th>Bắt buộc</th></tr></thead><tbody>' + rows.map((r) => `<tr><td>${esc(r.ten)}${(r.ap_dung_tu ?? []).length ? ` <small>(từ hạng ${esc((r.ap_dung_tu as string[]).join(', '))})</small>` : ''}</td><td>${esc(amount(r))}</td><td>${r.bat_buoc ? 'Có' : 'Không'}</td></tr>`).join('') + '</tbody></table></div>';
}

function picker(kind: 'lt' | 'th', label: string, f: any): string {
  const sel: number[] = f.selected[kind], def = Number(f.defaults[kind]) || 0;
  let h = `<div class="dtlx-qldt-field dtlx-teacher-picker" data-teacher-picker><label>${esc(label)}</label><input type="search" class="dtlx-teacher-search" placeholder="Tìm giáo viên…" aria-label="Tìm giáo viên"><div class="dtlx-teacher-list">`;
  for (const t of f.teachers as { id: number; fullName: string }[]) h += `<div class="dtlx-teacher-row" data-name="${esc(t.fullName)}"><label><input type="checkbox" name="gv_${kind}_ids[]" value="${t.id}"${sel.includes(t.id) ? " checked='checked'" : ''}> ${esc(t.fullName)}</label><label class="dtlx-teacher-default"><input type="radio" name="gv_${kind}_id" value="${t.id}"${def === t.id ? " checked='checked'" : ''}> mặc định</label></div>`;
  if (!f.teachers.length) h += '<p>Chưa có giáo viên.</p>';
  return h + '</div><small>Tick các giáo viên cùng dạy lớp này; “mặc định” là người tự điền khi xếp buổi.</small></div>';
}

async function formPage(c: Ctx, action: 'them' | 'sua', id: number): Promise<string | Response> {
  const r = await api<any>(c, action === 'sua' ? `/class-form/${id}` : '/class-form/new');
  if (r.status === 404) return layoutStart(c, 'lop-hoc', 'Lớp học') + flash(c) + '<p>Không tìm thấy lớp học.</p>' + layoutEnd();
  if (r.status >= 400) return back(r.data?.message || 'Có lỗi xảy ra.', 'error');
  const f = r.data, v = f.values;
  const course = (f.courses as any[]).find((k) => k.id === Number(v.courseId));
  const map = Object.fromEntries((f.courses as any[]).map((k) => [k.id, { license: k.license, html: courseSummary(k.curriculum) }]));
  const courseOpts = `<option value="">— Chọn khóa —</option>` + (f.courses as any[]).map((k) => `<option value="${k.id}"${k.id === Number(v.courseId) ? " selected='selected'" : ''}>${esc(k.title)}</option>`).join('');
  const parts = (f.examParts as [string, string][]).map(([k, l]) => `<label><input type="checkbox" name="exam_parts[]" value="${esc(k)}" ${(v.parts as string[]).includes(k) ? "checked='checked'" : ''}> ${esc(l)}</label>`).join('');
  const json = JSON.stringify(map).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/'/g, '\\u0027');
  let h = layoutStart(c, 'lop-hoc', 'Lớp học') + flash(c);
  h += `
    <div class="dtlx-qldt-card">
        <h2>${action === 'them' ? 'Thêm lớp học' : 'Sửa lớp học'}</h2>
        <form method="post" class="dtlx-qldt-form">
            <input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}">
            <div class="dtlx-qldt-field"><label>Khóa học *</label><select name="course_id">${courseOpts}</select><small>Nội dung phải học và hạng đào tạo của lớp lấy theo khóa này.</small></div><div class="dtlx-qldt-field"><label>Các phần sát hạch của chương trình</label>${parts}</div>
            <div class="dtlx-qldt-field">
                <label>Tên lớp *</label>
                <input type="text" name="ten_lop" value="${esc(v.name)}" required placeholder="VD: B2-K65">
            </div>
            <div class="dtlx-qldt-field-row">
                <div class="dtlx-qldt-field">
                    <label>Hạng đào tạo</label>
                    <input type="text" id="dtlx-class-license" readonly value="${esc(v.license)}" placeholder="Tự lấy theo khóa học">
                </div>
                <div class="dtlx-qldt-field"><label>Sân tập / Bãi sát hạch</label><input name="san_tap" value="${esc(v.location)}"></div>
            </div>
            <div class="dtlx-qldt-field-row">
                ${picker('lt', 'Giáo viên lý thuyết (có thể nhiều người)', f)}${picker('th', 'Giáo viên thực hành (có thể nhiều người)', f)}
            </div>
            <div class="dtlx-qldt-card" id="dtlx-class-curriculum">
                <h2>Nội dung phải học (theo khóa học)</h2>
                <div data-curriculum-summary>${courseSummary(course ? course.curriculum : null)}</div>
                ${['gio_lt', 'gio_th', 'gio_mp', 'km_th'].map((k) => `<input type="hidden" name="${k}" value="${esc(String(Number(v.req[k]) || 0))}">`).join('')}
                <p class="description">Muốn thay đổi nội dung, sửa ở Khóa học → tab Nội dung học. Mỗi học viên được chốt danh sách này khi đăng ký.</p>
            </div>
            <script>(function(){var map=${json},sel=document.querySelector('select[name="course_id"]'),box=document.querySelector('[data-curriculum-summary]'),lic=document.getElementById('dtlx-class-license');if(!sel||!box)return;function up(){var m=map[sel.value];box.innerHTML=m?m.html:'<p>Chọn khóa học để xem nội dung phải học.</p>';if(lic)lic.value=m?m.license:'';}sel.addEventListener('change',up);up();})();</script>
            <div class="dtlx-qldt-field-row">
                <div class="dtlx-qldt-field">
                    <label>Ngày khai giảng</label>
                    <input type="date" name="ngay_khai_giang" value="${esc(v.start)}">
                </div>
                <div class="dtlx-qldt-field">
                    <label>Ngày kết thúc (dự kiến)</label>
                    <input type="date" name="ngay_ket_thuc" value="${esc(v.end)}">
                </div>
            </div>
            <div class="dtlx-qldt-field-row">
                <div class="dtlx-qldt-field">
                    <label>Sĩ số tối đa</label>
                    <input type="number" name="si_so_toi_da" value="${esc(String(v.capacity || 30))}">
                </div>
                <div class="dtlx-qldt-field">
                    <label>Trạng thái</label>
                    <select name="trang_thai">
                        ${['Đang mở', 'Đã kết thúc'].map((t) => `<option value="${t}" ${(v.status || 'Đang mở') === t ? "selected='selected'" : ''}>${t}</option>`).join('\n')}
                    </select>
                </div>
            </div>
            <div class="dtlx-qldt-form-actions">
                <button type="submit" class="dtlx-qldt-btn dtlx-qldt-btn-primary">Lưu</button>
                <a href="${esc(url('lop-hoc'))}" class="dtlx-qldt-btn">Huỷ</a>
            </div>
        </form>
    </div>
`;
  return h + layoutEnd();
}

async function listPage(c: Ctx): Promise<string | Response> {
  const search = (c.q.get('s') ?? '').trim();
  const r = await api<any>(c, '/class-form', { query: { s: search, paged: c.q.get('paged') ?? '1' } });
  if (r.status >= 400) return back(r.data?.message || 'Có lỗi xảy ra.', 'error');
  const d = r.data, admin = d.isAdmin;
  let h = layoutStart(c, 'lop-hoc', 'Lớp học') + flash(c);
  h += `
    <div class="dtlx-qldt-toolbar">
        <form method="get" class="dtlx-qldt-inline-filter">
            <input type="hidden" name="dtlx_qldt" value="lop-hoc">
            <input type="text" name="s" value="${esc(search)}" placeholder="Tìm theo tên lớp...">
            <button class="dtlx-qldt-btn">Tìm</button>
            ${search ? `<a class="dtlx-qldt-btn" href="${esc(url('lop-hoc'))}">Xoá lọc</a>` : ''}
        </form>
        <span>${numberFormat(d.total)} lớp</span>
        ${admin ? `<a href="${esc(url('lop-hoc', { action: 'them' }))}" class="dtlx-qldt-btn dtlx-qldt-btn-primary">+ Thêm lớp học</a>` : ''}
    </div>
    <div class="dtlx-qldt-table-wrap">
        <table class="dtlx-qldt-table">
            <thead>
                <tr>
                    <th>Tên lớp</th>
                    <th>Hạng</th>
                    <th>Giáo viên</th>
                    <th>Sĩ số</th>
                    <th>Khai giảng</th>
                    <th>Trạng thái</th>
                    <th></th>
                </tr>
            </thead>
            <tbody>
`;
  for (const k of d.rows as any[]) {
    h += `<tr>
                            <td>${esc(k.name)}</td>
                            <td>${esc(k.license)}</td>
                            <td>${esc(k.teachers)}</td>
                            <td>${k.students} / ${k.capacity}</td>
                            <td>${esc(k.start ? dmy(k.start) : '—')}</td>
                            <td><span class="dtlx-qldt-badge ${k.status === 'Đang mở' ? 'dtlx-qldt-badge-blue' : 'dtlx-qldt-badge-gray'}">${esc(k.status)}</span></td>
                            <td class="dtlx-qldt-row-actions">${k.canEdit ? `<a href="${esc(url('lop-hoc', { action: 'sua', id: k.id }))}" class="dtlx-qldt-btn dtlx-qldt-btn-sm">Sửa</a>` : ''}${admin ? `<a href="${esc(url('lop-hoc', { action: 'xoa', id: k.id, confirm: c.me!.csrf }))}" class="dtlx-qldt-btn dtlx-qldt-btn-sm dtlx-qldt-btn-danger" data-dtlx-confirm="Xoá lớp học này?" data-dtlx-confirm-title="Xác nhận xóa lớp học" data-dtlx-confirm-button="Xóa lớp học">Xoá</a>` : ''}</td>
                        </tr>`;
  }
  if (!d.rows.length) h += `<tr><td colspan="7" class="dtlx-qldt-table-empty">${search ? 'Không tìm thấy lớp phù hợp.' : 'Chưa có lớp học nào.'}</td></tr>`;
  h += '</tbody></table></div>';
  if (d.total > d.perPage) h += '<div class="dtlx-qldt-pagination">' + Array.from({ length: Math.ceil(d.total / d.perPage) }, (_, i) => `<a class="${i + 1 === d.page ? 'is-active' : ''}" href="${esc(url('lop-hoc', { s: search, paged: i + 1 }))}">${i + 1}</a>`).join('') + '</div>';
  return h + layoutEnd();
}

export const view: View = {
  async get(c) {
    const action = (c.q.get('action') ?? 'danh-sach').toLowerCase().replace(/[^a-z0-9_-]/g, '');
    const id = idOf(c);
    if (['them', 'xoa'].includes(action) && !isAdmin(c.me)) return redirect(url('dashboard', { msg: 'Chỉ quản trị viên được thực hiện thao tác này.', type: 'error' }));
    if (action === 'xoa' && id) {
      if (c.q.get('confirm') !== c.me!.csrf) return listPage(c);
      const r = await api<any>(c, `/class-form/${id}/delete`, { body: {} });
      return r.status < 400 ? back(r.data.message, 'success') : back(r.data?.message || 'Có lỗi xảy ra.');
    }
    if (action === 'them' || action === 'sua') return formPage(c, action, id);
    return listPage(c);
  },

  async post(c, form) {
    const action = (c.q.get('action') ?? '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
    const id = idOf(c);
    if (!['them', 'sua'].includes(action)) return back('Biểu mẫu cũ đã hết hạn. Vui lòng tải lại trang.');
    const b: Record<string, any> = {};
    for (const [k, v] of form.entries()) {
      if (k === 'dtlx_qldt_csrf') continue;
      if (k.endsWith('[]')) (b[k.slice(0, -2)] ??= []).push(String(v)); else b[k] = String(v);
    }
    const r = await api<any>(c, action === 'sua' ? `/class-form/${id}/save` : '/class-form/save', { body: b });
    if (r.status < 400) return back(r.data.message, 'success');
    const msg = r.data?.message || 'Có lỗi xảy ra.';
    // Lỗi tên lớp quay lại form (như bản gốc); các lỗi khác về danh sách.
    return msg === 'Vui lòng nhập Tên lớp.' ? back(msg, 'error', { action, id }) : back(msg, 'error');
  },
};
