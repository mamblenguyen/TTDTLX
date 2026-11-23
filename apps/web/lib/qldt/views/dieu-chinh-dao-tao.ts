/** Phụ lục / điều chỉnh đào tạo – port của views/business-screen.php (mục dieu-chinh-dao-tao) + biz_training_propose / biz_training_review. */
import { esc, url } from '../html';
import { Ctx, api, apiForm } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import { bizForm, bizLabel, bizTable, Options } from './biz';
import type { View } from '../router';

const SLUG = 'dieu-chinh-dao-tao';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const opts = (rows: { id: number; name: string }[]): Options => [['', '— Chọn —'], ...rows.map((r): [string, string] => [String(r.id), r.name])];

export const view: View = {
  async get(c) {
    const r = await api<any>(c, '/training-ops');
    if (r.status >= 400) return redirect(url('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
    const d = r.data, csrf = c.me!.csrf;
    let h = layoutStart(c, SLUG, 'Phụ lục / điều chỉnh đào tạo') + flash(c);
    h += bizForm(csrf, d.token, 'Lập đề nghị nghiệp vụ', 'training_propose', {
      student_id: { label: 'Học viên / lần ghi danh', type: 'select', required: true, options: opts(d.students) },
      kind: { label: 'Nghiệp vụ', type: 'select', required: true, options: [['transfer', 'Chuyển lớp cùng hạng'], ['reserve', 'Bảo lưu'], ['resume', 'Học lại sau bảo lưu'], ['withdraw', 'Nghỉ / chấm dứt'], ['fee', 'Điều chỉnh học phí / lịch đóng'], ['refund', 'Ghi nhận hoàn tiền thực tế'], ['license_handover', 'Bàn giao GPLX']] },
      effective_date: { label: 'Ngày hiệu lực / giao dịch', type: 'date', required: true, value: d.today },
      class_id: { label: 'Lớp mới (chuyển lớp)', type: 'select', options: opts(d.classes) },
      tuition: { label: 'Học phí mới (điều chỉnh phí)', type: 'number' },
      schedule_lines: { label: 'Toàn bộ lịch đóng mới: mỗi dòng YYYY-MM-DD=số tiền', type: 'textarea' },
      amount: { label: 'Số tiền thực hoàn', type: 'number' },
      method: { label: 'Hình thức hoàn', type: 'select', options: [['Tiền mặt', 'Tiền mặt'], ['Chuyển khoản', 'Chuyển khoản'], ['Thẻ/POS', 'Thẻ/POS']] },
      reference: { label: 'Mã đối soát hoàn tiền', type: 'text' },
      addendum_no: { label: 'Số phụ lục / biên bản đã ký', type: 'text' },
      recipient: { label: 'Người nhận GPLX', type: 'text' },
      identity: { label: 'Giấy tờ / quan hệ người nhận', type: 'text' },
      evidence: { label: 'Phụ lục / bằng chứng', type: 'file' },
      reason: { label: 'Lý do / thỏa thuận', type: 'textarea', required: true },
    }, 'Chỉ nhập các trường của nghiệp vụ đang chọn. Thay lớp/phí/chấm dứt sau ký phải có phụ lục hoặc biên bản đã ký. Giảm phí tạo số dư cần hoàn; hoàn tiền không tự thay giá hợp đồng.');
    h += bizTable(['Mã', 'Học viên', 'Nghiệp vụ', 'Trạng thái', 'Nội dung đề nghị', 'Lý do'], (d.rows as any[]).map((o) => [o.id, o.student, o.kind, o.status, o.brief, o.reason]));
    for (const o of d.rows as any[]) if (o.fileId) h += `<p>Đề nghị #${o.id}: <a href="${esc(url('tep-ho-so', { id: o.fileId }))}">Tải phụ lục / bằng chứng</a></p>`;
    h += bizForm(csrf, d.token, 'Duyệt đề nghị', 'training_review', {
      operation_id: { label: 'Mã đề nghị', type: 'select', required: true, options: [['', '— Chọn —'], ...(d.pending as any[]).map((p): [string, string] => [String(p.id), ['#' + p.id, p.student, bizLabel(p.kind), bizLabel(p.status)].filter((x) => x !== '').join(' · ')])] },
      decision: { label: 'Quyết định', type: 'select', required: true, options: [['approve', 'Duyệt'], ['reject', 'Từ chối']] },
      review_note: { label: 'Ý kiến duyệt / đối soát', type: 'textarea', required: true },
    }, 'Hệ thống kiểm tra lại hồ sơ và số dư khi duyệt. Hồ sơ đã thay đổi phải lập lại đề nghị.');
    return h + layoutEnd();
  },

  async post(c, form) {
    const act = String(form.get('business_action') ?? '');
    if (!['training_propose', 'training_review'].includes(act)) return redirect(url(SLUG, { msg: 'Thao tác không thuộc màn hình này.', type: 'error' }));
    const fwd = new FormData();
    for (const [k, v] of form.entries()) if (!['dtlx_qldt_csrf', 'business_action'].includes(k)) fwd.append(k, v as any);
    const r = act === 'training_propose' ? await apiForm<any>(c, '/training-ops/propose', fwd) : await api<any>(c, '/training-ops/review', { body: Object.fromEntries([...fwd.entries()].map(([k, v]) => [k, String(v)])) });
    return redirect(url(SLUG, r.status < 400 ? { msg: 'Đã lưu nghiệp vụ.', type: 'success' } : { msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
  },
};
