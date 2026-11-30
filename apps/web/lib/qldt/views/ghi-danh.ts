/** Ghi danh / hồ sơ cá nhân – port của views/business-screen.php (mục ghi-danh) + biz_enroll / biz_person_update. */
import { esc, numberFormat, url } from '../html';
import { Ctx, api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import { bizField, bizForm, bizTable, Options } from './biz';
import type { View } from '../router';

const SLUG = 'ghi-danh';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const LABELS: [string, string][] = [['cccd', 'CCCD'], ['gioi_tinh', 'Giới tính'], ['ngay_sinh', 'Ngày sinh'], ['cccd_ngay_cap', 'Ngày cấp CCCD'], ['cccd_noi_cap', 'Nơi cấp CCCD'], ['sdt', 'Điện thoại'], ['email', 'Thư điện tử'], ['dia_chi', 'Địa chỉ'], ['emergency_name', 'Người liên hệ khẩn cấp'], ['emergency_phone', 'Điện thoại khẩn cấp']];
const opts = (rows: { id: number; name: string }[]): Options => [['', '— Chọn —'], ...rows.map((r): [string, string] => [String(r.id), r.name])];

export const view: View = {
  async get(c) {
    const selected = Math.max(0, parseInt(c.q.get('student_id') ?? '0', 10) || 0);
    const r = await api<any>(c, '/enrollment', { query: { student_id: selected ? String(selected) : undefined } });
    if (r.status >= 400) return redirect(url('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
    const d = r.data, csrf = c.me!.csrf;
    let h = layoutStart(c, SLUG, 'Hồ sơ cá nhân / lần ghi danh') + flash(c);
    h += bizForm(csrf, d.token, 'Ghi danh thêm khóa cho người đã có hồ sơ', 'enroll', {
      student_id: { label: 'Học viên / lần ghi danh', type: 'select', required: true, options: opts(d.students) },
      course_id: { label: 'Khóa học', type: 'select', required: true, options: opts(d.courses) },
      class_id: { label: 'Lớp (có thể xếp sau)', type: 'select', options: opts(d.classes) },
      tuition: { label: 'Học phí riêng của lần ghi danh', type: 'number', required: true },
      profile_code: { label: 'Mã ghi danh (để trống tự sinh)', type: 'text' },
      source: { label: 'Nguồn tuyển sinh', type: 'text' },
    }, 'Mỗi lần ghi danh có công nợ, hợp đồng, tiến độ và kết quả riêng. Không chuyển số tiền/lịch sử từ khóa cũ.');
    h += `<div class="dtlx-qldt-card"><h2>Lịch sử ghi danh</h2><form method="get" class="dtlx-qldt-form">${bizField('student_id', { label: 'Chọn hồ sơ', type: 'select', required: true, options: opts(d.students), value: selected || '' })}<button class="dtlx-qldt-btn inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Xem</button></form></div>`;
    if (!selected) {
      h += '<div class="dtlx-qldt-card"><h2>Danh sách hồ sơ ghi danh</h2><div class="dtlx-qldt-table-wrap [background:#fff] [border-radius:10px] overflow-x-auto [box-shadow:0_2px_10px_rgba(13,43,107,.06)] [.dtlx-qldt-body_&]:max-w-[100%] [.dtlx-qldt-body_&]:mb-[20px] max-[768px]:[overflow:visible] max-[768px]:[background:transparent] max-[768px]:[box-shadow:none] max-[768px]:[border-radius:0] [&:has(>_.dtlx-qldt-doc-table)]:[overflow:visible] [&:has(>_.dtlx-qldt-doc-table)]:[border:0] [&:has(>_.dtlx-qldt-doc-table)]:[background:transparent]"><table class="dtlx-qldt-table"><thead><tr><th>Mã hồ sơ</th><th>Học viên</th><th>Hạng</th><th>Trạng thái</th><th>Thao tác</th></tr></thead><tbody>';
      for (const p of d.profiles as any[]) h += `<tr><td>${esc(p.code)}</td><td>${esc(p.name)}</td><td>${esc(p.license)}</td><td>${esc(p.status)}</td><td><a class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url(SLUG, { student_id: p.id }))}">Xem hồ sơ</a></td></tr>`;
      if (!d.profiles.length) h += '<tr><td colspan="5">Chưa có hồ sơ ghi danh.</td></tr>';
      h += '</tbody></table></div><p>Hiển thị tối đa 200 hồ sơ mới nhất. Dùng nút Lịch sử ghi danh để chọn hồ sơ khác.</p></div>';
    } else {
      h += bizTable(['ID', 'Mã', 'Hạng', 'Lớp', 'Trạng thái', 'Học phí', 'Đã thu ròng'], (d.enrollments as any[]).map((e) => [e.id, e.code, e.license, e.className, e.status, numberFormat(e.tuition), numberFormat(e.paid)]));
      const fields: Record<string, any> = { full_name: { label: 'Họ tên', type: 'text', required: true, value: d.person.name } };
      for (const [k, label] of LABELS) fields[k] = { label, type: k.includes('ngay') ? 'date' : 'text', required: ['cccd', 'ngay_sinh', 'sdt', 'dia_chi'].includes(k), value: d.person.values[k] ?? '' };
      h += bizForm(csrf, d.token, 'Cập nhật thông tin cá nhân chung', 'person_update', fields, 'Thông tin cá nhân được đồng bộ giữa các lần ghi danh. Bản chốt hợp đồng đã ký được giữ nguyên.', { student_id: String(selected) });
    }
    return h + layoutEnd();
  },

  async post(c, form) {
    const act = String(form.get('business_action') ?? '');
    if (!['enroll', 'person_update'].includes(act)) return redirect(url(SLUG, { msg: 'Thao tác không thuộc màn hình này.', type: 'error' }));
    const body: Record<string, string> = {};
    for (const [k, v] of form.entries()) if (typeof v === 'string' && !['dtlx_qldt_csrf', 'business_action'].includes(k)) body[k] = v;
    const r = await api<any>(c, act === 'enroll' ? '/enrollment/enroll' : '/enrollment/person-update', { body });
    return redirect(url(SLUG, r.status < 400 ? { msg: r.data.message, type: 'success' } : { msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
  },
};
