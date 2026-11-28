/** Khóa học – port của views/noi-dung-website.php + tab Nội dung học (curriculum.php). */
import { esc, numberFormat, url } from '../html';
import { Ctx, api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { View } from '../router';

const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const idOf = (c: Ctx) => Math.max(0, parseInt(c.q.get('id') ?? '0', 10) || 0);
const SLUG = 'noi-dung-website';
const TYPES: [string, string][] = [['ly_thuyet', 'Lý thuyết tại lớp'], ['ly_thuyet_online', 'Lý thuyết online (tự học)'], ['san_tho', 'Thực hành sân thô (tự chọn)'], ['sa_hinh', 'Thực hành sa hình'], ['duong_truong', 'Thực hành đường trường (DAT)'], ['ban_dem', 'Chạy ban đêm'], ['xe_tu_dong', 'Xe số tự động'], ['xe_tai', 'Chạy xe tải'], ['cam_ung', 'Cảm ứng sa hình'], ['cam_ung_duong_truong', 'Cảm ứng đường trường'], ['thi_thu', 'Thực hành thi thử'], ['thi', 'Ngày thi'], ['khac', 'Khác']];
const UNITS: [string, string][] = [['buoi', 'buổi'], ['gio', 'giờ'], ['km', 'km'], ['ngay', 'ngày']];
const csrf = (c: Ctx) => `<input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}">`;
const chk = (b: boolean) => (b ? " checked='checked'" : '');
const optHtml = (list: [string, string][], cur: string) => list.map(([k, v]) => `<option value="${esc(k)}"${k === cur ? " selected='selected'" : ''}>${esc(v)}</option>`).join('');

async function listPage(c: Ctx): Promise<string | Response> {
  const r = await api<any[]>(c, '/course-form');
  if (r.status >= 400) return redirect(url('dashboard', { msg: (r.data as any)?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
  let h = layoutStart(c, SLUG, 'Khóa học') + flash(c);
  h += `<div class="dtlx-qldt-toolbar"><span>Chỉ quản lý các bài thuộc loại <strong>Khóa học</strong>.</span><a class="dtlx-qldt-btn dtlx-qldt-btn-primary" href="${esc(url(SLUG, { action: 'course-add' }))}">+ Tạo khóa học</a></div>
    <div class="dtlx-qldt-table-wrap">
        <table class="dtlx-qldt-table">
            <thead>
                <tr>
                    <th>Khóa học</th>
                    <th>Hạng</th>
                    <th>Học phí</th>
                    <th>Khai giảng</th>
                    <th>Tuyển sinh</th>
                    <th>Hiển thị</th>
                    <th></th>
                </tr>
            </thead>
            <tbody>`;
  for (const k of r.data) h += `<tr>
                        <td>
                            <div class="dtlx-qldt-person"><span class="dtlx-qldt-avatar-placeholder">K</span><strong>${esc(k.title)}</strong></div>
                        </td>
                        <td>${esc(k.license)}</td>
                        <td>${numberFormat(k.price)}</td>
                        <td>${esc(k.schedule)}</td>
                        <td>${esc(k.enroll)}</td>
                        <td>${k.published ? 'Công khai' : 'Bản nháp'}</td>
                        <td class="dtlx-qldt-row-actions"><a class="dtlx-qldt-btn dtlx-qldt-btn-sm" href="${esc(url(SLUG, { action: 'course-edit', id: k.id }))}">Sửa</a><a class="dtlx-qldt-btn dtlx-qldt-btn-sm" href="${esc(url(SLUG, { action: 'course-edit', id: k.id, tab: 'noi-dung' }))}">Nội dung học</a><a class="dtlx-qldt-btn dtlx-qldt-btn-sm dtlx-qldt-btn-danger" data-dtlx-confirm="Chuyển khóa học này vào thùng rác?" data-dtlx-confirm-title="Xác nhận xóa khóa học" data-dtlx-confirm-button="Xóa khóa học" href="${esc(url(SLUG, { action: 'course-delete', id: k.id, _wpnonce: c.me!.csrf }))}">Xóa</a></td>
                    </tr>`;
  if (!r.data.length) h += '<tr><td colspan="7" class="dtlx-qldt-table-empty">Chưa có khóa học.</td></tr>';
  return h + '</tbody></table></div>' + layoutEnd();
}

function tabs(c: Ctx, id: number, count: number, tab: string): string {
  return `<nav class="dtlx-qldt-tabs" aria-label="Khóa học"><a href="${esc(url(SLUG, { action: 'course-edit', id }))}"${tab !== 'noi-dung' ? ' class="is-active" aria-current="page"' : ''}>Thông tin khóa học</a><a href="${esc(url(SLUG, { action: 'course-edit', id, tab: 'noi-dung' }))}"${tab === 'noi-dung' ? ' class="is-active" aria-current="page"' : ''}>Nội dung học${count ? ' (' + count + ')' : ''}</a></nav>`;
}

function curriculumEditor(c: Ctx, cu: any): string {
  const rowHtml = (i: string | number, r: any) => {
    r = r ?? { id: '', ten: '', loai: 'ly_thuyet', so_luong: '', toi_da: '', don_vi: 'buoi', gio_kem: '', ap_dung_tu: [], bat_buoc: true, ghi_chu: '' };
    const f = `nd[${i}]`;
    return `<tr class="dtlx-nd-row"><td class="dtlx-nd-req"><input type="hidden" name="${f}[id]" value="${esc(r.id)}"><input type="checkbox" name="${f}[bat_buoc]" value="1"${chk(!!r.bat_buoc)} aria-label="Bắt buộc"></td><td><input name="${f}[ten]" value="${esc(r.ten)}" placeholder="VD: Thực hành sa hình" required></td><td><select name="${f}[loai]">${optHtml(TYPES, r.loai)}</select></td><td><input type="number" min="0" step="0.5" name="${f}[so_luong]" value="${esc(r.so_luong)}"></td><td><input type="number" min="0" step="0.5" name="${f}[toi_da]" value="${esc(r.toi_da || '')}" placeholder="—"></td><td><select name="${f}[don_vi]">${optHtml(UNITS, r.don_vi)}</select></td><td><input type="number" min="0" step="0.5" name="${f}[gio_kem]" value="${esc(r.gio_kem || '')}" placeholder="—"></td><td><input name="${f}[ap_dung_tu]" value="${esc((r.ap_dung_tu ?? []).join(','))}" placeholder="Tất cả"></td><td><input name="${f}[ghi_chu]" value="${esc(r.ghi_chu)}"></td><td><button type="button" class="dtlx-qldt-btn dtlx-qldt-btn-sm dtlx-qldt-btn-danger dtlx-nd-remove">Xóa</button></td></tr>`;
  };
  const rows = cu.rows as any[];
  let h = `<div class="dtlx-qldt-card"><h2>Nội dung học</h2><p>Danh sách các mục học viên phải học trong khóa <strong>${esc(cu.title)}</strong> (hạng ${esc(cu.license || '—')}). Tick <strong>Bắt buộc</strong> cho mục buộc phải học đủ. Khi xếp lịch, ô “Nội dung” gợi ý đúng tên các mục này; tiến độ từng học viên được đối chiếu từ các buổi đã điểm danh có mặt.</p>`;
  h += `<form method="post" class="dtlx-qldt-form dtlx-nd-form" action="${esc(url(SLUG, { action: 'course-curriculum-save', id: cu.id }))}">${csrf(c)}`;
  h += `<div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table dtlx-nd-table"><thead><tr><th>Bắt buộc</th><th>Tên nội dung</th><th>Loại</th><th>Số lượng</th><th>Tối đa</th><th>Đơn vị</th><th>Kèm số giờ</th><th>Áp dụng khi có GPLX hạng</th><th>Ghi chú</th><th></th></tr></thead><tbody id="dtlx-nd-body">${rows.map((r, i) => rowHtml(i, r)).join('')}</tbody></table></div><template id="dtlx-nd-template">${rowHtml('__I__', null)}</template>`;
  if (!rows.length) h += '<p class="description" id="dtlx-nd-empty">Chưa có nội dung học. Bấm “Nạp mẫu theo hạng” để tạo nhanh theo quy định của trung tâm, hoặc “+ Thêm nội dung”.</p>';
  h += '<p class="description"><b>Số lượng / Tối đa</b>: VD sa hình 4–6 buổi. <b>Kèm số giờ</b>: tổng giờ yêu cầu cho mục tính bằng km (VD DAT 810 km · 20 giờ). <b>Áp dụng khi có GPLX hạng</b>: để trống = mọi học viên; VD “B” = chỉ học viên nâng từ hạng B.</p>';
  h += '<div class="dtlx-qldt-form-actions"><button type="button" class="dtlx-qldt-btn" id="dtlx-nd-add">+ Thêm nội dung</button><button class="dtlx-qldt-btn dtlx-qldt-btn-primary" name="save" value="1">Lưu nội dung học</button><button class="dtlx-qldt-btn" name="load_preset" value="1" id="dtlx-nd-preset">Nạp mẫu theo hạng</button></div></form></div>';
  h += `
    <script>
    (function () {
        var body = document.getElementById('dtlx-nd-body'), tpl = document.getElementById('dtlx-nd-template'), add = document.getElementById('dtlx-nd-add'), preset = document.getElementById('dtlx-nd-preset');
        var next = body.querySelectorAll('tr').length;
        add.addEventListener('click', function () {
            body.insertAdjacentHTML('beforeend', tpl.innerHTML.replace(/__I__/g, String(next++)));
            var empty = document.getElementById('dtlx-nd-empty'); if (empty) empty.remove();
            body.lastElementChild.querySelector('input[name$="[ten]"]').focus();
        });
        body.addEventListener('click', function (e) { if (e.target.classList.contains('dtlx-nd-remove')) e.target.closest('tr').remove(); });
        preset.addEventListener('click', function (e) {
            if (!body.querySelector('tr')) return;
            e.preventDefault();
            var go = function (ok) { if (ok) { var h = document.createElement('input'); h.type = 'hidden'; h.name = 'load_preset'; h.value = '1'; preset.form.appendChild(h); preset.form.submit(); } };
            if (window.dtlxDialog) window.dtlxDialog.confirm('Thay toàn bộ nội dung hiện tại bằng mẫu theo hạng?', { title: 'Nạp mẫu', confirmText: 'Nạp mẫu' }).then(go); else go(false);
        });
    })();
    </script>
`;
  return h;
}

async function editPage(c: Ctx, id: number): Promise<string | Response> {
  const r = await api<any>(c, id ? `/course-form/${id}` : '/course-form/new');
  if (r.status === 403) return redirect(url('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
  if (r.status >= 400) return redirect(url(SLUG, { msg: r.data?.message || 'Không tìm thấy khóa học.', type: 'error' }));
  const f = r.data, v = f.v, tab = (c.q.get('tab') ?? '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
  let h = layoutStart(c, SLUG, 'Khóa học') + flash(c);
  if (id) {
    const cu = await api<any>(c, `/course-form/${id}/curriculum`);
    h += tabs(c, id, cu.status < 400 ? cu.data.rows.length : 0, tab);
    if (tab === 'noi-dung' && cu.status < 400) return h + curriculumEditor(c, cu.data) + layoutEnd();
  }
  h += `
    <div class="dtlx-qldt-card">
        <div class="dtlx-qldt-card-heading">
            <div>
                <h2>${id ? 'Cập nhật' : 'Tạo'} khóa học</h2>
                <p>Phần này quản lý giá, lịch và hạng của khóa học.</p>
            </div>
        </div>
        <form method="post" class="dtlx-qldt-form" action="${esc(url(SLUG, { action: 'course-save', id }))}">${csrf(c)}
            <div class="dtlx-qldt-field-row">
                <div class="dtlx-qldt-field"><label>Tên khóa học *</label><input required name="title" value="${esc(v.title)}"></div>
                <div class="dtlx-qldt-field"><label>Hạng đào tạo</label><input name="license" value="${esc(v.license)}" placeholder="A1, A, B, C1..."></div>
            </div>
            <div class="dtlx-qldt-field"><label>Học phí niêm yết</label><input type="number" step="1000" name="price" value="${esc(v.price)}"></div>
            <div class="dtlx-qldt-field">
                <label>Chương trình đào tạo (dùng để tự điền hạng đăng ký và hợp đồng cho học viên)</label>
                <div class="dtlx-qldt-field-row">
                    <div class="dtlx-qldt-field"><label>Số giờ học lý thuyết</label><input type="number" min="0" step="0.5" name="gio_lt" value="${esc(v.gio_lt)}"></div>
                    <div class="dtlx-qldt-field"><label>Số giờ học thực hành</label><input type="number" min="0" step="0.5" name="gio_th" value="${esc(v.gio_th)}"></div>
                </div>
                <div class="dtlx-qldt-field-row">
                    <div class="dtlx-qldt-field"><label>Số giờ học mô phỏng</label><input type="number" min="0" step="0.5" name="gio_mp" value="${esc(v.gio_mp)}"></div>
                    <div class="dtlx-qldt-field"><label>Quãng đường thực hành (km)</label><input type="number" min="0" step="1" name="km_th" value="${esc(v.km_th)}"></div>
                </div>
            </div>
            <div class="dtlx-qldt-field-row">
                <div class="dtlx-qldt-field"><label>Giấy tờ cần kiểm tra cho hồ sơ ghi danh mới</label><input type="hidden" name="document_policy_submitted" value="1">${(f.docKinds as string[]).map((k) => `<label><input type="checkbox" name="required_documents[]" value="${esc(k)}"${chk((v.docs as string[]).includes(k))}> ${esc(k)}</label>`).join('')}<p>Áp dụng khi tạo lần ghi danh mới; không đổi hồi tố checklist hồ sơ đã tiếp nhận.</p></div>
                <div class="dtlx-qldt-field"><label>Tuyển sinh</label><select name="status">${(f.enrollStatus as string[]).map((s) => `<option${s === v.enroll ? " selected='selected'" : ''}>${esc(s)}</option>`).join('')}</select></div>
                <div class="dtlx-qldt-field"><label>Trạng thái khóa học</label><select name="post_status">
                        <option value="publish"${v.post_status === 'publish' ? " selected='selected'" : ''}>Đang mở lớp</option>
                        <option value="draft"${v.post_status !== 'publish' ? " selected='selected'" : ''}>Tạm đóng (chưa mở lớp)</option>
                    </select></div>
            </div>
            <button class="dtlx-qldt-btn dtlx-qldt-btn-primary">Lưu khóa học</button>
        </form>
    </div>`;
  return h + layoutEnd();
}

export const view: View = {
  async get(c) {
    const action = (c.q.get('action') ?? 'list').toLowerCase().replace(/[^a-z0-9_-]/g, ''), id = idOf(c);
    if (action === 'course-delete' && id) {
      if (c.q.get('_wpnonce') !== c.me!.csrf) return listPage(c);
      const r = await api<any>(c, `/course-form/${id}/delete`, { body: {} });
      return redirect(url(SLUG, r.status < 400 ? { msg: r.data.message } : { msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
    }
    if (action === 'course-add' || action === 'course-edit') return editPage(c, action === 'course-edit' ? id : 0);
    return listPage(c);
  },

  async post(c, form) {
    const action = (c.q.get('action') ?? '').toLowerCase().replace(/[^a-z0-9_-]/g, ''), id = idOf(c);
    const b: Record<string, any> = {};
    for (const [k, v] of form.entries()) {
      if (k === 'dtlx_qldt_csrf' || typeof v !== 'string') continue;
      const m = /^([^\[]+)((?:\[[^\]]*\])+)$/.exec(k);
      if (k.endsWith('[]')) { (b[k.slice(0, -2)] ??= []).push(v); continue; }
      if (!m) { b[k] = v; continue; }
      const parts = [m[1], ...[...m[2].matchAll(/\[([^\]]*)\]/g)].map((x) => x[1])];
      let cur: any = b; parts.forEach((p, i) => { if (i === parts.length - 1) cur[p] = v; else cur = cur[p] ??= {}; });
    }
    if (action === 'course-curriculum-save' && id) {
      const r = await api<any>(c, `/course-form/${id}/curriculum`, { body: b });
      return redirect(url(SLUG, { action: 'course-edit', id, tab: 'noi-dung', ...(r.status < 400 ? { msg: r.data.message } : { msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }) }));
    }
    if (action === 'course-save') {
      const r = await api<any>(c, id ? `/course-form/${id}/save` : '/course-form/save', { body: b });
      if (r.status < 400) return redirect(url(SLUG, { msg: r.data.message }));
      return redirect(url(SLUG, { action: id ? 'course-edit' : 'course-add', id, msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
    }
    return redirect(url(SLUG, { msg: 'Biểu mẫu cũ đã hết hạn. Vui lòng tải lại trang.', type: 'error' }));
  },
};
