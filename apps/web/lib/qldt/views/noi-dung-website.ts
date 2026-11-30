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
  h += `<div class="max-[640px]:[.dtlx-qldt-body_&]:gap-[10px] max-[640px]:[.dtlx-qldt-body_&_>_span]:[flex:1_1_auto] flex justify-between items-center mb-[18px] gap-[12px] flex-wrap max-[560px]:items-stretch max-[560px]:[&_.dtlx-qldt-btn]:justify-center [.dtlx-qldt-body_&]:justify-end [.dtlx-qldt-body_&]:items-center [.dtlx-qldt-body_&]:gap-[12px] [.dtlx-qldt-body_&_>_span]:[margin-right:auto] [.dtlx-qldt-body_&_>_span]:[font-size:13px] [.dtlx-qldt-body_&_>_span]:[color:#64748b] [&_.dtlx-ss]:inline-block [&_.dtlx-ss]:[width:auto] [&_.dtlx-ss]:min-w-[170px] [&_form]:items-center"><span>Chỉ quản lý các bài thuộc loại <strong>Khóa học</strong>.</span><a class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url(SLUG, { action: 'course-add' }))}">+ Tạo khóa học</a></div>
    <div class="dtlx-qldt-table-wrap [background:#fff] [border-radius:10px] overflow-x-auto [box-shadow:0_2px_10px_rgba(13,43,107,.06)] [.dtlx-qldt-body_&]:max-w-[100%] [.dtlx-qldt-body_&]:mb-[20px] max-[768px]:[overflow:visible] max-[768px]:[background:transparent] max-[768px]:[box-shadow:none] max-[768px]:[border-radius:0] [&:has(>_.dtlx-qldt-doc-table)]:[overflow:visible] [&:has(>_.dtlx-qldt-doc-table)]:[border:0] [&:has(>_.dtlx-qldt-doc-table)]:[background:transparent]">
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
                            <div class="flex items-center gap-[10px] min-w-[170px] [&_img]:w-[42px] [&_img]:h-[42px] [&_img]:[border-radius:50%] [&_img]:[object-fit:cover] [&_img]:[flex:0_0_42px] max-[768px]:[table.dtlx-qldt-table.dtlx-cards_td_&]:justify-end"><span class="w-[42px] h-[42px] [border-radius:50%] [object-fit:cover] [flex:0_0_42px] grid [place-items:center] [background:#e2e7f5] [color:#0d2b6b] font-semibold">K</span><strong>${esc(k.title)}</strong></div>
                        </td>
                        <td>${esc(k.license)}</td>
                        <td>${numberFormat(k.price)}</td>
                        <td>${esc(k.schedule)}</td>
                        <td>${esc(k.enroll)}</td>
                        <td>${k.published ? 'Công khai' : 'Bản nháp'}</td>
                        <td class="dtlx-qldt-row-actions"><a class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url(SLUG, { action: 'course-edit', id: k.id }))}">Sửa</a><a class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url(SLUG, { action: 'course-edit', id: k.id, tab: 'noi-dung' }))}">Nội dung học</a><a class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#e0a09d] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#b32d2e] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#b32d2e] hover:bg-[#b32d2e] hover:text-[#fff] active:border-[#8f2223] active:bg-[#8f2223] active:text-[#fff] focus-visible:border-[#b32d2e] focus-visible:[border-radius:4px] focus-visible:bg-[#b32d2e] focus-visible:text-[#fff] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" data-dtlx-confirm="Chuyển khóa học này vào thùng rác?" data-dtlx-confirm-title="Xác nhận xóa khóa học" data-dtlx-confirm-button="Xóa khóa học" href="${esc(url(SLUG, { action: 'course-delete', id: k.id, _wpnonce: c.me!.csrf }))}">Xóa</a></td>
                    </tr>`;
  if (!r.data.length) h += '<tr><td colspan="7" class="[.dtlx-qldt-body_&]:[color:#4b5565] max-[640px]:[.dtlx-qldt-body_table.dtlx-qldt-table[data-cards]_tbody_td&]:block max-[640px]:[.dtlx-qldt-body_table.dtlx-qldt-table[data-cards]_tbody_td&]:text-center max-[640px]:[.dtlx-qldt-body_table.dtlx-qldt-table[data-cards]_tbody_td&::before]:hidden [padding:30px] text-center [color:#999] max-[768px]:[table.dtlx-qldt-table.dtlx-cards_td&]:block max-[768px]:[table.dtlx-qldt-table.dtlx-cards_td&]:text-center max-[768px]:[table.dtlx-qldt-table.dtlx-cards_td&::before]:hidden">Chưa có khóa học.</td></tr>';
  return h + '</tbody></table></div>' + layoutEnd();
}

function tabs(c: Ctx, id: number, count: number, tab: string): string {
  return `<nav class="dtlx-qldt-tabs" aria-label="Khóa học"><a href="${esc(url(SLUG, { action: 'course-edit', id }))}"${tab !== 'noi-dung' ? ' class="is-active" aria-current="page"' : ''}>Thông tin khóa học</a><a href="${esc(url(SLUG, { action: 'course-edit', id, tab: 'noi-dung' }))}"${tab === 'noi-dung' ? ' class="is-active" aria-current="page"' : ''}>Nội dung học${count ? ' (' + count + ')' : ''}</a></nav>`;
}

function curriculumEditor(c: Ctx, cu: any): string {
  const rowHtml = (i: string | number, r: any) => {
    r = r ?? { id: '', ten: '', loai: 'ly_thuyet', so_luong: '', toi_da: '', don_vi: 'buoi', gio_kem: '', ap_dung_tu: [], bat_buoc: true, ghi_chu: '' };
    const f = `nd[${i}]`;
    return `<tr class=""><td class="[.dtlx-nd-table_&]:w-[60px] [.dtlx-nd-table_&]:text-center [.dtlx-nd-table_&_input]:w-[18px] [.dtlx-nd-table_&_input]:h-[18px] max-[768px]:[.dtlx-nd-table_&]:text-left max-[768px]:[.dtlx-nd-table_&_input]:w-[22px] max-[768px]:[.dtlx-nd-table_&_input]:h-[22px]"><input type="hidden" name="${f}[id]" value="${esc(r.id)}"><input type="checkbox" name="${f}[bat_buoc]" value="1"${chk(!!r.bat_buoc)} aria-label="Bắt buộc"></td><td><input name="${f}[ten]" value="${esc(r.ten)}" placeholder="VD: Thực hành sa hình" required></td><td><select name="${f}[loai]">${optHtml(TYPES, r.loai)}</select></td><td><input type="number" min="0" step="0.5" name="${f}[so_luong]" value="${esc(r.so_luong)}"></td><td><input type="number" min="0" step="0.5" name="${f}[toi_da]" value="${esc(r.toi_da || '')}" placeholder="—"></td><td><select name="${f}[don_vi]">${optHtml(UNITS, r.don_vi)}</select></td><td><input type="number" min="0" step="0.5" name="${f}[gio_kem]" value="${esc(r.gio_kem || '')}" placeholder="—"></td><td><input name="${f}[ap_dung_tu]" value="${esc((r.ap_dung_tu ?? []).join(','))}" placeholder="Tất cả"></td><td><input name="${f}[ghi_chu]" value="${esc(r.ghi_chu)}"></td><td><button type="button" class="dtlx-qldt-btn dtlx-qldt-btn-sm dtlx-nd-remove inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#e0a09d] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#b32d2e] [min-height:34px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#b32d2e] hover:bg-[#b32d2e] hover:text-[#fff] active:border-[#8f2223] active:bg-[#8f2223] active:text-[#fff] focus-visible:border-[#b32d2e] focus-visible:[border-radius:4px] focus-visible:bg-[#b32d2e] focus-visible:text-[#fff] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Xóa</button></td></tr>`;
  };
  const rows = cu.rows as any[];
  let h = `<div class="dtlx-qldt-card"><h2>Nội dung học</h2><p>Danh sách các mục học viên phải học trong khóa <strong>${esc(cu.title)}</strong> (hạng ${esc(cu.license || '—')}). Tick <strong>Bắt buộc</strong> cho mục buộc phải học đủ. Khi xếp lịch, ô “Nội dung” gợi ý đúng tên các mục này; tiến độ từng học viên được đối chiếu từ các buổi đã điểm danh có mặt.</p>`;
  h += `<form method="post" class="dtlx-qldt-form dtlx-nd-form" action="${esc(url(SLUG, { action: 'course-curriculum-save', id: cu.id }))}">${csrf(c)}`;
  h += `<div class="dtlx-qldt-table-wrap [background:#fff] [border-radius:10px] overflow-x-auto [box-shadow:0_2px_10px_rgba(13,43,107,.06)] [.dtlx-qldt-body_&]:max-w-[100%] [.dtlx-qldt-body_&]:mb-[20px] max-[768px]:[overflow:visible] max-[768px]:[background:transparent] max-[768px]:[box-shadow:none] max-[768px]:[border-radius:0] [&:has(>_.dtlx-qldt-doc-table)]:[overflow:visible] [&:has(>_.dtlx-qldt-doc-table)]:[border:0] [&:has(>_.dtlx-qldt-doc-table)]:[background:transparent]"><table class="dtlx-qldt-table dtlx-nd-table min-w-[1100px] [&_td]:[vertical-align:middle] [&_td]:[padding:8px_6px] [&_input]:w-[100%] [&_input]:[min-width:0] [&_input]:[padding:8px_9px] [&_select]:w-[100%] [&_select]:[min-width:0] [&_select]:[padding:8px_9px] [&_td:nth-child(2)]:min-w-[220px] [&_td:nth-child(3)]:min-w-[190px] [&_td:nth-child(4)]:w-[90px] [&_td:nth-child(5)]:w-[90px] [&_td:nth-child(7)]:w-[90px] [&_td:nth-child(6)]:w-[90px] [&_td:nth-child(9)]:min-w-[200px] max-[768px]:![min-width:0] max-[768px]:[&_td_.dtlx-ss]:w-[100%]"><thead><tr><th>Bắt buộc</th><th>Tên nội dung</th><th>Loại</th><th>Số lượng</th><th>Tối đa</th><th>Đơn vị</th><th>Kèm số giờ</th><th>Áp dụng khi có GPLX hạng</th><th>Ghi chú</th><th></th></tr></thead><tbody id="dtlx-nd-body">${rows.map((r, i) => rowHtml(i, r)).join('')}</tbody></table></div><template id="dtlx-nd-template">${rowHtml('__I__', null)}</template>`;
  if (!rows.length) h += '<p class="description" id="dtlx-nd-empty">Chưa có nội dung học. Bấm “Nạp mẫu theo hạng” để tạo nhanh theo quy định của trung tâm, hoặc “+ Thêm nội dung”.</p>';
  h += '<p class="description"><b>Số lượng / Tối đa</b>: VD sa hình 4–6 buổi. <b>Kèm số giờ</b>: tổng giờ yêu cầu cho mục tính bằng km (VD DAT 810 km · 20 giờ). <b>Áp dụng khi có GPLX hạng</b>: để trống = mọi học viên; VD “B” = chỉ học viên nâng từ hạng B.</p>';
  h += '<div class="dtlx-qldt-form-actions"><button type="button" class="dtlx-qldt-btn inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" id="dtlx-nd-add">+ Thêm nội dung</button><button class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" name="save" value="1">Lưu nội dung học</button><button class="dtlx-qldt-btn inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" name="load_preset" value="1" id="dtlx-nd-preset">Nạp mẫu theo hạng</button></div></form></div>';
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
        <div class="[.dtlx-qldt-body_&_p]:[font-size:var(--fs-small)] [.dtlx-qldt-body_&_p]:[color:#4b5565] flex justify-between items-start gap-[12px] [&_h2]:mb-[3px] [&_p]:[margin:0] [&_p]:[color:#7a8190] [&_p]:[font-size:12px] [&_a]:[font-size:12px] [&_a]:[color:#0d2b6b] [&_a]:[background-color:white] [&_a]:[text-decoration:none] [&_a]:whitespace-nowrap max-[560px]:flex-col">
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
            <button class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Lưu khóa học</button>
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
