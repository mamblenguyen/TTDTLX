/** Khóa học – port của views/noi-dung-website.php + tab Nội dung học (curriculum.php). */
import { esc, numberFormat, url } from '../html';
import { Ctx, api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { View } from '../router';

const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const idOf = (c: Ctx) => Math.max(0, parseInt(c.q.get('id') ?? '0', 10) || 0);
const SLUG = 'noi-dung-website';
/** Nút "Bài viết" dẫn tới trang soạn bài của website WordPress (đặt WP_ADMIN_URL nếu website ở tên miền khác). */
const WP_POSTS = (process.env.WP_ADMIN_URL || '') + '/wp-admin/post-new.php';
const TYPES: [string, string][] = [['ly_thuyet', 'Lý thuyết tại lớp'], ['ly_thuyet_online', 'Lý thuyết online (tự học)'], ['sa_hinh', 'Thực hành sa hình'], ['duong_truong', 'Thực hành đường trường (DAT)'], ['ban_dem', 'Chạy ban đêm'], ['xe_tu_dong', 'Xe số tự động'], ['xe_tai', 'Chạy xe tải'], ['cam_ung', 'Cảm ứng sa hình'], ['cam_ung_duong_truong', 'Cảm ứng đường trường'], ['thi_thu', 'Thực hành thi thử'], ['thi', 'Ngày thi'], ['khac', 'Khác']];
const UNITS: [string, string][] = [['buoi', 'buổi'], ['gio', 'giờ'], ['km', 'km'], ['ngay', 'ngày']];
const csrf = (c: Ctx) => `<input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}">`;
const chk = (b: boolean) => (b ? " checked='checked'" : '');
const optHtml = (list: [string, string][], cur: string) => list.map(([k, v]) => `<option value="${esc(k)}"${k === cur ? " selected='selected'" : ''}>${esc(v)}</option>`).join('');

async function listPage(c: Ctx): Promise<string | Response> {
  const r = await api<any[]>(c, '/course-form');
  if (r.status >= 400) return redirect(url('dashboard', { msg: (r.data as any)?.message || 'Có lỗi xảy ra.', type: 'error' }));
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
                        <td class="dtlx-qldt-row-actions"><a class="dtlx-qldt-btn dtlx-qldt-btn-sm" href="${esc(url(SLUG, { action: 'course-edit', id: k.id }))}">Sửa</a><a class="dtlx-qldt-btn dtlx-qldt-btn-sm" href="${esc(url(SLUG, { action: 'course-edit', id: k.id, tab: 'noi-dung' }))}">Nội dung học</a><a target="_blank" class="dtlx-qldt-btn dtlx-qldt-btn-sm" href="${esc(WP_POSTS)}">Bài viết</a><a class="dtlx-qldt-btn dtlx-qldt-btn-sm dtlx-qldt-btn-danger" data-dtlx-confirm="Chuyển khóa học này vào thùng rác?" data-dtlx-confirm-title="Xác nhận xóa khóa học" data-dtlx-confirm-button="Xóa khóa học" href="${esc(url(SLUG, { action: 'course-delete', id: k.id, _wpnonce: c.me!.csrf }))}">Xóa</a></td>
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
  const inp = (label: string, name: string, extra = '') => `<div class="dtlx-qldt-field"><label>${label}</label><input${extra} name="${name}" value="${esc(v[name] ?? '')}"></div>`;
  const benefit = (bid: string, label: string, on: boolean) => `<div class="dtlx-benefit-row" style="display:grid;grid-template-columns:28px minmax(220px,1fr) auto;gap:8px;align-items:center;">
                            <input type="checkbox" name="benefit_selected[]" value="${esc(bid)}"${chk(on)} aria-label="Chọn ưu đãi">
                            <input type="text" name="benefit_labels[${esc(bid)}]" value="${esc(label)}" placeholder="Nhập nội dung ưu đãi">
                            <button type="button" class="dtlx-qldt-btn dtlx-qldt-btn-sm dtlx-qldt-btn-danger dtlx-benefit-remove">Xóa</button>
                        </div>`;
  h += `
    <div class="dtlx-qldt-card">
        <div class="dtlx-qldt-card-heading">
            <div>
                <h2>${id ? 'Cập nhật' : 'Tạo'} khóa học</h2>
                <p>Phần này chỉ quản lý giá, lịch và hạng. Nội dung SEO được viết bằng Bài viết WordPress rồi gán vào chuyên mục khóa học tương ứng.</p>
            </div>${id ? `<a class="dtlx-qldt-btn" target="_blank" href="${esc(WP_POSTS)}">Thêm bài viết</a>` : ''}
        </div>
        <form method="post" class="dtlx-qldt-form" action="${esc(url(SLUG, { action: 'course-save', id }))}">${csrf(c)}
            <div class="dtlx-qldt-field-row">
                <div class="dtlx-qldt-field"><label>Tên khóa học *</label><input required name="title" value="${esc(v.title)}"></div>
                <div class="dtlx-qldt-field"><label>Hạng đào tạo</label><input name="license" value="${esc(v.license)}" placeholder="A1, A, B, C1..."></div>
            </div>
            <div class="dtlx-qldt-field"><label>Mô tả ngắn trên thẻ khóa học</label><textarea name="short">${esc(v.short)}</textarea></div>
            <div class="dtlx-qldt-field"><label>Video riêng của khóa học</label><input type="url" name="video_url" value="${esc(v.video_url)}" placeholder="Link YouTube hoặc URL video .mp4 trong Media Library"><small>Mỗi khóa học dùng một video riêng. Với file trong Media: tải video lên, sao chép URL và dán vào đây.</small></div>
            <div class="dtlx-qldt-field"><label><input type="checkbox" name="show_video" value="1"${chk(v.show_video)}> Hiển thị video trên thẻ khóa học</label><small>Tắt mục này chỉ ẩn video ngoài giao diện; link đã nhập vẫn được giữ để bật lại sau.</small></div>
            <div class="dtlx-qldt-field-row">
                <div class="dtlx-qldt-field"><label>Học phí niêm yết</label><input type="number" step="1000" name="price" value="${esc(v.price)}"></div>
                <div class="dtlx-qldt-field"><label>Học phí ưu đãi</label><input type="number" step="1000" name="sale_price" value="${esc(v.sale_price)}"></div>
            </div>
            <div class="dtlx-qldt-field-row">
                ${inp('Thời lượng', 'duration')}${inp('Lịch khai giảng', 'schedule')}
            </div>
            <div class="dtlx-qldt-field-row">
                <div class="dtlx-qldt-field"><label>Thông tin chi nhánh trên thẻ</label><input name="branch_text" value="${esc(v.branch_text)}" placeholder="Mặc định: 4 chi nhánh"></div>
                <div class="dtlx-qldt-field"><label>Nhãn nổi bật</label><input name="badge_text" value="${esc(v.badge_text)}" placeholder="Mặc định: PHỔ BIẾN"></div>
            </div>
            <div class="dtlx-qldt-field"><label>Nội dung nút đăng ký</label><input name="button_text" value="${esc(v.button_text)}" placeholder="Mặc định: Đăng ký ngay"></div>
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
                <div class="dtlx-qldt-field"><label>Độ tuổi</label><input name="age" value="${esc(v.age)}" placeholder="VD: Nam/Nữ từ 18 tuổi"></div>
                <div class="dtlx-qldt-field"><label>Sử dụng xe</label><input name="usage" value="${esc(v.usage)}" placeholder="VD: Xe số sàn, tự động dưới 9 chỗ"></div>
            </div>
            <div class="dtlx-qldt-field">
                <label>Ưu đãi hiển thị dạng dấu tick trên thẻ khóa học</label>
                <small>Tick để áp dụng cho khóa học này. Có thể sửa nội dung, thêm ưu đãi mới hoặc xóa ngay tại đây.</small>
                <div id="dtlx-benefit-list" style="display:grid;gap:8px;margin-top:10px;">
                    ${(f.benefits as [string, string][]).map(([bid, label]) => benefit(bid, label, (f.selected as string[]).includes(bid))).join('\n')}
                </div>
                <button type="button" class="dtlx-qldt-btn dtlx-qldt-btn-sm" id="dtlx-benefit-add" style="margin-top:10px;">+ Thêm ưu đãi</button>
            </div>
            <script>
                (function() {
                    var list = document.getElementById('dtlx-benefit-list');
                    var add = document.getElementById('dtlx-benefit-add');
                    if (!list || !add) return;
                    add.addEventListener('click', function() {
                        var id = 'benefit_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
                        var row = document.createElement('div');
                        row.className = 'dtlx-benefit-row';
                        row.style.cssText = 'display:grid;grid-template-columns:28px minmax(220px,1fr) auto;gap:8px;align-items:center;';
                        row.innerHTML = '<input type="checkbox" name="benefit_selected[]" value="' + id + '" checked aria-label="Chọn ưu đãi"><input type="text" name="benefit_labels[' + id + ']" placeholder="Nhập nội dung ưu đãi"><button type="button" class="dtlx-qldt-btn dtlx-qldt-btn-sm dtlx-qldt-btn-danger dtlx-benefit-remove">Xóa</button>';
                        list.appendChild(row);
                        row.querySelector('input[type="text"]').focus();
                    });
                    list.addEventListener('click', function(event) {
                        if (event.target.classList.contains('dtlx-benefit-remove')) {
                            var row = event.target.closest('.dtlx-benefit-row');
                            window.dtlxDialog.confirm('Xóa ưu đãi này khỏi danh sách?', {
                                title: 'Xác nhận xóa',
                                confirmText: 'Xóa'
                            }).then(function(accepted) {
                                if (accepted) row.remove();
                            });
                        }
                    });
                })();
            </script>
            <div class="dtlx-qldt-field-row">
                <div class="dtlx-qldt-field"><label>Giấy tờ cần kiểm tra cho hồ sơ ghi danh mới</label><input type="hidden" name="document_policy_submitted" value="1">${(f.docKinds as string[]).map((k) => `<label><input type="checkbox" name="required_documents[]" value="${esc(k)}"${chk((v.docs as string[]).includes(k))}> ${esc(k)}</label>`).join('')}<p>Áp dụng khi tạo lần ghi danh mới; không đổi hồi tố checklist hồ sơ đã tiếp nhận.</p></div>
                <div class="dtlx-qldt-field"><label>Tuyển sinh</label><select name="status">${(f.enrollStatus as string[]).map((s) => `<option${s === v.enroll ? " selected='selected'" : ''}>${esc(s)}</option>`).join('')}</select></div>
                <div class="dtlx-qldt-field"><label>Trạng thái bài</label><select name="post_status">
                        <option value="publish"${v.post_status === 'publish' ? " selected='selected'" : ''}>Công khai</option>
                        <option value="draft"${v.post_status !== 'publish' ? " selected='selected'" : ''}>Bản nháp</option>
                    </select></div>
            </div>
            <div class="dtlx-qldt-field-row">
                <div class="dtlx-qldt-field"><label>Thứ tự hiển thị</label><input type="number" name="menu_order" value="${esc(v.menu_order)}"><label><input type="checkbox" name="featured" value="1"${chk(v.featured)}> Khóa học nổi bật</label></div>
            </div>
            <div class="dtlx-qldt-field">
                <label>Hiển thị trên thẻ khóa học ở trang chủ</label>
                <small>Chưa tick mục nào = thẻ khóa học chỉ hiện tên, mô tả ngắn và nút "Xem thêm" (gọn, giống các thẻ khác trên site). Tick mục nào thì mục đó mới hiện thêm trên thẻ.</small>
                <div class="dtlx-qldt-checklist" style="grid-template-columns:1fr;">
                    <label><input type="checkbox" name="show_status" value="1"${chk(v.show_status)}> Trạng thái tuyển sinh (VD: Đang tuyển sinh)</label>
                    <label><input type="checkbox" name="show_meta" value="1"${chk(v.show_meta)}> Hạng đào tạo / lịch khai giảng</label>
                    <label><input type="checkbox" name="show_price" value="1"${chk(v.show_price)}> Học phí niêm yết / ưu đãi</label>
                    <label><input type="checkbox" name="show_checklist" value="1"${chk(v.show_checklist)}> Danh sách ưu đãi / tiện ích (độ tuổi, thời gian, sử dụng xe...)</label>
                </div>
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
      return redirect(url(SLUG, r.status < 400 ? { msg: r.data.message } : { msg: r.data?.message || 'Có lỗi xảy ra.', type: 'error' }));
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
      return redirect(url(SLUG, { action: 'course-edit', id, tab: 'noi-dung', ...(r.status < 400 ? { msg: r.data.message } : { msg: r.data?.message || 'Có lỗi xảy ra.', type: 'error' }) }));
    }
    if (action === 'course-save') {
      const r = await api<any>(c, id ? `/course-form/${id}/save` : '/course-form/save', { body: b });
      if (r.status < 400) return redirect(url(SLUG, { msg: r.data.message }));
      return redirect(url(SLUG, { action: id ? 'course-edit' : 'course-add', id, msg: r.data?.message || 'Có lỗi xảy ra.', type: 'error' }));
    }
    return redirect(url(SLUG, { msg: 'Biểu mẫu cũ đã hết hạn. Vui lòng tải lại trang.', type: 'error' }));
  },
};
